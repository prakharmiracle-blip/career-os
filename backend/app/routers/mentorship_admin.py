"""Admin console for Mentorship: unlock requests, prices and plans, free/paid steps, mentor approvals.

Admins are listed in ADMIN_EMAILS. There are no payments in the app: the team confirms payment
outside CareerOS, then approves the request here, which unlocks the plan for the user.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import AccessRequest, CareerMove, MentorProfile, MentorSession, MentorshipEntitlement, MentorshipFeature, MentorshipPlan, User
from app.routers.mentor_portal import profile_out
from app.routers.mentorship import plan_card
from app.services import mentorship as ms

router = APIRouter(prefix="/api/admin/mentorship", tags=["admin"])


def admin(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin:
        raise HTTPException(403, "Admins only")
    return user


@router.get("/stats")
def stats(db: Session = Depends(get_db), _: User = Depends(admin)):
    count = lambda q: db.scalar(q) or 0  # noqa: E731
    by_status = dict(db.execute(select(CareerMove.status, func.count()).group_by(CareerMove.status)).all())
    return {
        "moves": by_status,
        "diagnosed": count(select(func.count()).select_from(CareerMove).where(CareerMove.diagnosed_at.is_not(None))),
        "pending_requests": count(select(func.count()).select_from(AccessRequest).where(AccessRequest.status == "pending")),
        "active_unlocks": count(select(func.count()).select_from(MentorshipEntitlement).where(MentorshipEntitlement.expires_at > ms.now())),
        "mentors": dict(db.execute(select(MentorProfile.status, func.count()).group_by(MentorProfile.status)).all()),
        "sessions": dict(db.execute(select(MentorSession.status, func.count()).group_by(MentorSession.status)).all()),
        "avg_rating": round(float(db.scalar(select(func.avg(MentorSession.rating))) or 0), 2) or None,
    }


# ---------------------------------------------------------------- unlock requests
def request_out(r: AccessRequest) -> dict:
    return {"id": r.id, "status": r.status, "name": r.user.name, "email": r.user.email, "phone": r.phone, "note": r.note,
            "plan_key": r.plan_key, "plan_name": r.plan.name, "price_inr": r.plan.price_inr, "created_at": r.created_at.isoformat(),
            "decided_by": r.decided_by, "decided_at": r.decided_at.isoformat() if r.decided_at else None}


@router.get("/requests")
def requests(status: str = "pending", db: Session = Depends(get_db), _: User = Depends(admin)):
    q = select(AccessRequest).order_by(AccessRequest.created_at.desc()).limit(200)
    if status != "all":
        q = q.where(AccessRequest.status == status)
    return [request_out(r) for r in db.scalars(q)]


class DecisionIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=300)


@router.post("/requests/{rid}")
def decide(rid: int, body: DecisionIn, db: Session = Depends(get_db), me: User = Depends(admin)):
    r = db.get(AccessRequest, rid)
    if not r:
        raise HTTPException(404, "Request not found")
    if r.status != "pending":
        raise HTTPException(409, "Already decided")
    r.status, r.decided_by, r.decided_at = ("approved" if body.approve else "declined"), me.email, ms.now()
    if body.approve:
        ms.grant(db, r.user, r.plan, me.email, body.note or f"request #{r.id}")
    else:
        ms.notify(db, r.user, "declined", "About your mentorship request", body.note or "Our team will get in touch with you about your request.", "/mentoring", f"declined-{r.id}")
    db.commit()
    return request_out(r)


class GrantIn(BaseModel):
    email: str
    plan_key: str
    note: str = Field("", max_length=300)


@router.post("/grant", status_code=201)
def grant(body: GrantIn, db: Session = Depends(get_db), me: User = Depends(admin)):
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.strip().lower()))
    plan = db.get(MentorshipPlan, body.plan_key)
    if not user:
        raise HTTPException(404, "No CareerOS account with that email")
    if not plan:
        raise HTTPException(404, "Plan not found")
    e = ms.grant(db, user, plan, me.email, body.note)
    db.commit()
    return {"user": user.email, "plan": plan.name, "expires_at": e.expires_at.isoformat(), "sessions_left": e.sessions_left}


# ---------------------------------------------------------------- prices and free/paid
@router.get("/plans")
def plans(db: Session = Depends(get_db), _: User = Depends(admin)):
    return [plan_card(p) for p in db.scalars(select(MentorshipPlan).order_by(MentorshipPlan.sort))]


class PlanIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = Field("", max_length=500)
    price_inr: int = Field(ge=0, le=10_000_000)
    duration_days: int = Field(ge=1, le=730)
    session_credits: int = Field(ge=0, le=50)
    includes: list[str] = Field(default_factory=list, max_length=10)
    badge: str = Field("", max_length=40)
    active: bool = True
    sort: int = 0


@router.put("/plans/{key}")
def save_plan(key: str, body: PlanIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    """Changes apply to new unlocks only; existing unlocks keep what the user was given."""
    if not key.replace("_", "").isalnum() or len(key) > 40:
        raise HTTPException(422, "Plan key: letters, numbers and _ only")
    p = db.get(MentorshipPlan, key) or MentorshipPlan(key=key)
    data = body.model_dump()
    data["includes"] = [x.strip()[:120] for x in data["includes"] if x.strip()]
    for k, v in data.items():
        setattr(p, k, v)
    db.add(p)
    db.commit()
    return plan_card(p)


@router.get("/features")
def features(db: Session = Depends(get_db), _: User = Depends(admin)):
    return [{"key": f.key, "name": f.name, "paid": f.paid} for f in db.scalars(select(MentorshipFeature).order_by(MentorshipFeature.sort))]


class FeatureIn(BaseModel):
    paid: bool


@router.put("/features/{key}")
def set_feature(key: str, body: FeatureIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    f = db.get(MentorshipFeature, key)
    if not f:
        raise HTTPException(404, "Unknown step")
    f.paid = body.paid
    db.commit()
    return {"key": f.key, "name": f.name, "paid": f.paid}


# ---------------------------------------------------------------- mentors
@router.get("/mentors")
def mentors(status: str = "all", db: Session = Depends(get_db), _: User = Depends(admin)):
    q = select(MentorProfile).order_by(MentorProfile.created_at.desc())
    if status != "all":
        q = q.where(MentorProfile.status == status)
    return [profile_out(p) for p in db.scalars(q)]


class MentorStatusIn(BaseModel):
    status: str = Field(pattern="^(active|paused|rejected|applied)$")


@router.post("/mentors/{mid}/status")
def mentor_status(mid: int, body: MentorStatusIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    p = db.get(MentorProfile, mid)
    if not p:
        raise HTTPException(404, "Mentor not found")
    if body.status == "active" and p.status != "active":
        ms.notify(db, p.user, "mentor_approved", "You're approved as a CareerOS mentor", "Add your available times so mentees can book you.", "/mentor-portal", f"mentor-approved-{p.id}")
    p.status = body.status
    db.commit()
    return profile_out(p)


@router.post("/nudges/run")
def run_nudges(db: Session = Depends(get_db), _: User = Depends(admin)):
    return {"sent": ms.run_nudges(db, force=True)}
