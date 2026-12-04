"""Setting up an account from the app, and running the autopilot for everyone."""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from careeros.apply.guardrails import AutopilotPolicy
from careeros.autopilot import run_for_everyone, save_policy
from careeros.db.models import CareerTrack, EvidenceItem, User
from careeros.enums import VerificationState
from careeros.onboarding import OnboardingError, set_work_authorization, status, take_resume

from tests.test_resume_intake import RESUME


@pytest.fixture
def client(db, user):
    from careeros.api import deps
    from careeros.api.app import app

    def _session_override():
        yield db

    app.dependency_overrides[deps.get_db] = _session_override
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


@pytest.fixture
def fresh(db):
    """An account exactly as an emailed-code sign-in leaves it: empty."""
    user = User(email="new@example.com", full_name="new", links={}, preferred_locations=[], industries=[])
    db.add(user)
    db.flush()
    return user


def test_a_new_account_starts_with_nothing_done(db, fresh):
    state = status(db, fresh)
    assert state["complete"] is False
    assert [s["key"] for s in state["steps"]] == ["resume", "work_authorization", "track", "verify"]
    assert not any(s["done"] for s in state["steps"])


def test_pasted_resume_adds_unverified_evidence_and_a_starter_track(db, fresh):
    report = take_resume(db, fresh, text=RESUME, use_ai=False)
    assert report["committed"] is True
    assert report["track"]["created"] is True

    items = db.query(EvidenceItem).filter(EvidenceItem.user_id == fresh.id).all()
    assert items
    assert all(i.verification == VerificationState.UNVERIFIED.value for i in items)

    track = db.query(CareerTrack).filter(CareerTrack.user_id == fresh.id).one()
    assert track.preferred_titles
    steps = {s["key"]: s["done"] for s in report["status"]["steps"]}
    assert steps == {"resume": True, "work_authorization": False, "track": True, "verify": False}


def test_a_second_resume_does_not_add_a_second_track(db, fresh):
    take_resume(db, fresh, text=RESUME, use_ai=False)
    again = take_resume(db, fresh, text=RESUME, use_ai=False)
    assert again["track"]["created"] is False
    assert db.query(CareerTrack).filter(CareerTrack.user_id == fresh.id).count() == 1


def test_uploaded_text_file_is_read(db, fresh):
    payload = base64.b64encode(RESUME.encode()).decode()
    report = take_resume(db, fresh, filename="cv.txt", content_base64=payload, use_ai=False)
    assert report["committed"] is True


@pytest.mark.parametrize(
    "kwargs, message",
    [
        ({}, "Send a résumé"),
        ({"filename": "cv.exe", "content_base64": "AAAA"}, "Cannot read .exe"),
        ({"filename": "cv.txt", "content_base64": "not base64!"}, "not valid base64"),
    ],
)
def test_bad_uploads_say_why(db, fresh, kwargs, message):
    with pytest.raises(OnboardingError, match=message):
        take_resume(db, fresh, **kwargs)


def test_work_authorization_must_be_a_status_from_the_pack(db, fresh):
    with pytest.raises(OnboardingError):
        set_work_authorization(db, fresh, country="US", status_id="made_up")
    saved = set_work_authorization(db, fresh, country="US", status_id="us_citizen")
    assert saved["needs_sponsorship"] is False
    assert {s["key"]: s["done"] for s in status(db, fresh)["steps"]}["work_authorization"]


def test_the_api_walks_the_whole_setup(client):
    state = client.get("/api/onboarding").json()
    assert "steps" in state

    packs = client.get("/api/onboarding/countries").json()["countries"]
    assert {p["country"] for p in packs} >= {"US", "IN"}

    bad = client.post("/api/onboarding/resume", json={})
    assert bad.status_code == 422

    done = client.post("/api/onboarding/resume", json={"text": RESUME, "use_ai": False})
    assert done.status_code == 200

    facts = client.get("/api/onboarding/evidence").json()
    assert facts["count"] > 0
    first = facts["items"][0]
    verified = client.post("/api/onboarding/verify", json={"ids": [first["id"]]}).json()
    assert verified["changed"] == 1


def test_every_account_with_the_autopilot_on_gets_a_pass(db, user, fresh):
    save_policy(db, user, AutopilotPolicy(enabled=True))
    save_policy(db, fresh, AutopilotPolicy(enabled=False))
    results = run_for_everyone(db, discover_jobs=False, use_ai=False, track_email=False)
    assert [u.id for u, _ in results] == [user.id]
    assert results[0][1].finished_at is not None


def test_deleting_an_account_removes_everything_it_owns(db, client, tmp_path, monkeypatch):
    from careeros.auth import sign_in_with_code, start_email_code

    monkeypatch.setenv("CAREEROS_HOME", str(tmp_path))
    sent: list = []
    start_email_code(db, "leaver@example.com", sender=lambda a, c: sent.append(c))
    signed = sign_in_with_code(db, "leaver@example.com", sent[-1])
    headers = {"Authorization": f"Bearer {signed.token}"}

    assert client.post("/api/onboarding/resume", json={"text": RESUME, "use_ai": False}, headers=headers).status_code == 200
    uid = signed.user.id
    assert db.query(EvidenceItem).filter(EvidenceItem.user_id == uid).count() > 0

    wrong = client.post("/api/auth/account/delete", json={"confirm_email": "x@y.z"}, headers=headers)
    assert wrong.status_code == 422
    anonymous = client.post("/api/auth/account/delete", json={"confirm_email": "leaver@example.com"})
    assert anonymous.status_code == 403

    gone = client.post("/api/auth/account/delete", json={"confirm_email": "Leaver@example.com"}, headers=headers)
    assert gone.json() == {"deleted": True, "email": "leaver@example.com"}
    db.expire_all()
    assert db.get(User, uid) is None
    assert db.query(EvidenceItem).filter(EvidenceItem.user_id == uid).count() == 0
    assert db.query(CareerTrack).filter(CareerTrack.user_id == uid).count() == 0


def test_a_hosted_server_never_falls_back_to_the_first_profile(client, monkeypatch):
    monkeypatch.setenv("CAREEROS_HOSTED", "1")
    assert client.get("/api/onboarding").status_code == 401
    assert client.get("/api/autopilot").status_code == 401
    assert client.post("/api/profile/load", json={"path": "/etc/passwd"}).status_code in (401, 403)


def test_a_hosted_server_has_no_shared_mailbox(monkeypatch, tmp_path):
    from careeros.autopilot import _default_mailbox

    monkeypatch.setenv("CAREEROS_LOCAL_MAILBOX", str(tmp_path / "m.json"))
    monkeypatch.setenv("CAREEROS_HOSTED", "1")
    assert _default_mailbox() is None


@pytest.mark.parametrize(
    "given, expected",
    [
        ("postgres://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("postgresql://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("postgresql+psycopg://u:p@h/db", "postgresql+psycopg://u:p@h/db"),
        ("sqlite:///x.db", "sqlite:///x.db"),
    ],
)
def test_provider_database_urls_get_a_driver(given, expected):
    from careeros.hosting import normalise_database_url

    assert normalise_database_url(given) == expected


def test_two_accounts_get_their_own_rankings(db, loaded, pipeline, fresh):
    """The job pool is shared; the ranking of it is not."""
    from careeros.db.models import Job, PriorityScore, set_viewer

    first = db.query(User).order_by(User.id).first()
    take_resume(db, fresh, text=RESUME, use_ai=False)
    set_work_authorization(db, fresh, country="US", status_id="us_citizen")
    pipeline.assess_for_user(fresh)
    db.flush()

    rows = db.query(PriorityScore).all()
    assert {r.user_id for r in rows} == {first.id, fresh.id}

    mine = {j.id: j.priority.overall for j in pipeline.ranked_jobs(user_id=fresh.id)}
    theirs = {j.id: j.priority.overall for j in pipeline.ranked_jobs(user_id=first.id)}
    assert mine and theirs
    assert mine != theirs  # different résumés rank the same postings differently

    # Re-scoring one account leaves the other's numbers alone.
    pipeline.assess_for_user(fresh)
    set_viewer(db, first.id)
    assert {j.id: j.priority.overall for j in db.query(Job).all() if j.priority and not j.archived} == theirs


def test_privacy_policy_is_public_and_names_the_contact(client, monkeypatch):
    monkeypatch.setenv("CAREEROS_CONTACT_EMAIL", "help@careeros.test")
    for path in ("/privacy", "/delete-account"):
        response = client.get(path)
        assert response.status_code == 200
        assert "help@careeros.test" in response.text
        assert "Delete account" in response.text
        assert "{{" not in response.text
