"""First-run setup from the app: résumé, work authorization, verification."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from careeros.api.deps import current_user, get_db
from careeros.config import countries
from careeros.db.models import EvidenceItem, User
from careeros.onboarding import (
    OnboardingError,
    set_work_authorization,
    status,
    statuses_for,
    take_resume,
)
from careeros.resume_intake.commit import verify

router = APIRouter(prefix="/api/onboarding", tags=["onboarding"])


class ResumeIn(BaseModel):
    filename: str | None = None
    content_base64: str | None = None
    text: str | None = None
    use_ai: bool = True


class WorkAuthIn(BaseModel):
    country: str
    status_id: str
    needs_sponsorship: bool | None = None


class VerifyIn(BaseModel):
    ids: list[int] = Field(default_factory=list)
    verified: bool = True


@router.get("")
def get_status(
    session: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict[str, Any]:
    return status(session, user)


@router.get("/countries")
def list_countries() -> dict[str, Any]:
    return {"countries": [statuses_for(code) for code in countries().codes]}


@router.post("/resume")
def upload_resume(
    body: ResumeIn,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    try:
        return take_resume(
            session,
            user,
            filename=body.filename,
            content_base64=body.content_base64,
            text=body.text,
            use_ai=body.use_ai,
        )
    except OnboardingError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/work-authorization")
def work_authorization(
    body: WorkAuthIn,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    try:
        saved = set_work_authorization(
            session,
            user,
            country=body.country,
            status_id=body.status_id,
            needs_sponsorship=body.needs_sponsorship,
        )
    except OnboardingError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {**saved, "status": status(session, user)}


@router.get("/evidence")
def evidence(
    session: Session = Depends(get_db), user: User = Depends(current_user)
) -> dict[str, Any]:
    """The parsed facts, unverified first, for the confirm step."""
    rows = session.scalars(
        select(EvidenceItem).where(EvidenceItem.user_id == user.id).order_by(EvidenceItem.id)
    ).all()
    items = [
        {
            "id": r.id,
            "kind": r.kind,
            "text": r.text,
            "role_title": r.role_title,
            "verified": r.verification == "verified",
        }
        for r in rows
    ]
    items.sort(key=lambda i: i["verified"])
    return {"count": len(items), "items": items}


@router.post("/verify")
def verify_many(
    body: VerifyIn,
    session: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    """Only the signed-in person's own items change; others are ignored."""
    changed = verify(session, user, body.ids, verified=body.verified)
    return {"changed": changed, "status": status(session, user)}
