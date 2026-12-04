"""Setting up a new account from a phone: résumé, work authorization, track.

Someone who installs the app and signs in with an emailed code has an empty
profile. The YAML loader is a laptop tool, so this module is the phone path:

1. **Résumé** -- uploaded as bytes or pasted as text, parsed by the same
   intake the CLI uses. Everything it reads lands unverified.
2. **Work authorization** -- one status per country, chosen from that
   country's pack. Never inferred from the résumé.
3. **Career track** -- derived once from the résumé (its titles, skills and
   the classifier's domain) so matching has something to rank against. The
   user can rename or replace it later; it is a starting point, not a verdict.
4. **Verification** -- the user confirms which parsed facts are true. Only
   verified evidence can be sent to an employer.

`status()` reports which of these are done, so the app can show one checklist
and the autopilot can explain why it has nothing to do yet.
"""

from __future__ import annotations

import base64
import tempfile
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from careeros.config import countries
from careeros.db.models import CareerDomain, CareerTrack, EvidenceItem, User, WorkAuthorization
from careeros.enums import VerificationState
from careeros.resume_intake import intake_file, intake_text
from careeros.resume_intake.extract import ExtractionError

#: Upload ceiling. A résumé is a few hundred KB; anything larger is a mistake.
MAX_UPLOAD_BYTES = 5 * 1024 * 1024
ALLOWED_SUFFIXES = (".pdf", ".docx", ".txt", ".md")


class OnboardingError(ValueError):
    pass


# ---------------------------------------------------------------------------
# 1. résumé
# ---------------------------------------------------------------------------
def take_resume(
    session: Session,
    user: User,
    *,
    filename: str | None = None,
    content_base64: str | None = None,
    text: str | None = None,
    use_ai: bool = True,
) -> dict[str, Any]:
    """Parse and store a résumé, then make sure a career track exists."""
    if text and text.strip():
        report = intake_text(session, user, text, source="résumé: pasted text")
    elif content_base64:
        name = Path(filename or "resume.pdf").name
        suffix = Path(name).suffix.lower()
        if suffix not in ALLOWED_SUFFIXES:
            raise OnboardingError(
                f"Cannot read {suffix or 'a file with no extension'}. "
                f"Upload one of: {', '.join(ALLOWED_SUFFIXES)}."
            )
        try:
            data = base64.b64decode(content_base64, validate=True)
        except (ValueError, TypeError) as exc:
            raise OnboardingError("The upload was not valid base64.") from exc
        if len(data) > MAX_UPLOAD_BYTES:
            raise OnboardingError("That file is over 5 MB. A résumé should be far smaller.")
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / name
            path.write_bytes(data)
            try:
                report = intake_file(session, user, path)
            except ExtractionError as exc:
                raise OnboardingError(str(exc)) from exc
    else:
        raise OnboardingError("Send a résumé file or paste its text.")

    track = ensure_track(session, user, report, use_ai=use_ai)
    report["track"] = track
    report["status"] = status(session, user)
    return report


def ensure_track(
    session: Session, user: User, report: dict[str, Any], *, use_ai: bool = True
) -> dict[str, Any] | None:
    """Create one starter track from the résumé, unless the user has any."""
    existing = session.scalars(select(CareerTrack).where(CareerTrack.user_id == user.id)).first()
    if existing is not None:
        return {"id": existing.id, "name": existing.name, "created": False}

    parsed = report.get("parsed") or {}
    titles = [t for t in (report.get("search_terms") or parsed.get("titles") or []) if t]
    if not titles:
        return None

    from careeros.engines.classifier import JobClassifier

    body = " ".join(
        [parsed.get("summary") or ""]
        + [e.get("text", "") for e in parsed.get("evidence", [])[:40]]
    )
    result = JobClassifier().classify(titles[0], body, use_ai=use_ai)
    domain_id = result.domain_id or "other"
    if session.get(CareerDomain, domain_id) is None:
        session.add(CareerDomain(id=domain_id, label=result.domain_label or domain_id, origin="user"))
        session.flush()

    auth_countries = session.scalars(
        select(WorkAuthorization.country_code).where(WorkAuthorization.user_id == user.id)
    ).all()
    track = CareerTrack(
        user_id=user.id,
        name=titles[0][:120],
        domain_id=domain_id,
        priority=1,
        preferred_titles=titles[:8],
        core_skills=sorted(parsed.get("skills", {}), key=lambda k: -parsed["skills"][k])[:20],
        countries=[c.upper() for c in auth_countries] or [(user.home_country or "US").upper()],
    )
    session.add(track)
    session.flush()
    return {"id": track.id, "name": track.name, "domain": domain_id, "created": True}


# ---------------------------------------------------------------------------
# 2. work authorization
# ---------------------------------------------------------------------------
def statuses_for(country: str) -> dict[str, Any]:
    pack = countries().get(country)
    if pack is None:
        raise OnboardingError(f"No country pack for {country!r}.")
    return {
        "country": pack.code,
        "name": pack.name,
        "statuses": [
            {
                "id": s.id,
                "label": s.label,
                "needs_sponsorship_now": s.needs_sponsorship_now,
            }
            for s in pack.statuses.values()
        ],
    }


def set_work_authorization(
    session: Session,
    user: User,
    *,
    country: str,
    status_id: str,
    needs_sponsorship: bool | None = None,
) -> dict[str, Any]:
    pack = countries().get(country)
    if pack is None:
        raise OnboardingError(f"No country pack for {country!r}.")
    if status_id not in pack.statuses:
        raise OnboardingError(f"{status_id!r} is not a status in the {pack.name} pack.")
    chosen = pack.statuses[status_id]

    row = session.scalars(
        select(WorkAuthorization).where(
            WorkAuthorization.user_id == user.id, WorkAuthorization.country_code == pack.code
        )
    ).first()
    if row is None:
        row = WorkAuthorization(user_id=user.id, country_code=pack.code, employment_preferences=[])
        session.add(row)
    row.status_id = status_id
    row.needs_sponsorship = (
        chosen.needs_sponsorship_now if needs_sponsorship is None else bool(needs_sponsorship)
    )
    if not user.home_country:
        user.home_country = pack.code

    # Keep the starter track searching where the user can actually work.
    for track in session.scalars(select(CareerTrack).where(CareerTrack.user_id == user.id)).all():
        if pack.code not in (track.countries or []):
            track.countries = list(track.countries or []) + [pack.code]
    session.flush()
    return {"country": pack.code, "status_id": status_id, "needs_sponsorship": row.needs_sponsorship}


# ---------------------------------------------------------------------------
# the checklist
# ---------------------------------------------------------------------------
def status(session: Session, user: User) -> dict[str, Any]:
    def count(*conditions: Any) -> int:
        return int(
            session.scalar(
                select(func.count(EvidenceItem.id)).where(EvidenceItem.user_id == user.id, *conditions)
            )
            or 0
        )

    evidence = count()
    verified = count(EvidenceItem.verification == VerificationState.VERIFIED.value)
    auth = session.scalars(
        select(WorkAuthorization).where(WorkAuthorization.user_id == user.id)
    ).all()
    tracks = session.scalars(select(CareerTrack).where(CareerTrack.user_id == user.id)).all()

    steps = [
        {"key": "resume", "label": "Add your résumé", "done": evidence > 0},
        {
            "key": "work_authorization",
            "label": "Say where you can work",
            "done": any(a.status_id and a.status_id != "unknown" for a in auth),
        },
        {"key": "track", "label": "Pick what you're looking for", "done": bool(tracks)},
        {"key": "verify", "label": "Confirm the facts it found", "done": verified > 0},
    ]
    return {
        "complete": all(s["done"] for s in steps),
        "steps": steps,
        "evidence": evidence,
        "verified": verified,
        "tracks": [{"id": t.id, "name": t.name, "domain": t.domain_id} for t in tracks],
        "work_authorization": [
            {"country": a.country_code, "status_id": a.status_id, "needs_sponsorship": a.needs_sponsorship}
            for a in auth
        ],
    }
