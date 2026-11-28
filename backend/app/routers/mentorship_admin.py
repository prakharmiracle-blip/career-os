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


# ---------------------------------------------------------------- students & leads
LEAD_SEGMENTS = ("all", "with_phone", "contact_ok", "no_mentoring", "started", "diagnosed", "requested", "unlocked")
STAGE = {"draft": "Intake started", "diagnosed": "Diagnostic done", "matched": "Mentor chosen", "active": "90-day plan running", "completed": "Move completed", "abandoned": "Move closed"}


def _leads(db: Session, q: str, segment: str, role: str, days: int) -> list[dict]:
    from datetime import timedelta

    if segment not in LEAD_SEGMENTS:
        raise HTTPException(422, "Unknown filter")
    query = select(User).order_by(User.created_at.desc()).limit(5000)
    if q.strip():
        like = f"%{q.strip().lower()}%"
        query = query.where(func.lower(User.name).like(like) | func.lower(User.email).like(like) | func.coalesce(User.phone, "").like(f"%{q.strip()}%"))
    if role in ("student", "fresher", "experienced"):
        query = query.where(User.role_type == role)
    if days > 0:
        query = query.where(User.created_at >= ms.now() - timedelta(days=days))
    users = db.scalars(query).all()
    ids = [u.id for u in users]
    if not ids:
        return []
    latest: dict = {}
    for m in db.scalars(select(CareerMove).where(CareerMove.user_id.in_(ids)).order_by(CareerMove.created_at)):
        latest[m.user_id] = m  # later rows overwrite earlier ones → newest move per user
    reqs: dict = {}
    for r in db.scalars(select(AccessRequest).where(AccessRequest.user_id.in_(ids)).order_by(AccessRequest.created_at)):
        reqs[r.user_id] = r
    ents: dict = {}
    for e in db.scalars(select(MentorshipEntitlement).where(MentorshipEntitlement.user_id.in_(ids), MentorshipEntitlement.expires_at > ms.now())):
        ents[e.user_id] = e
    mentors = set(db.scalars(select(MentorProfile.user_id).where(MentorProfile.user_id.in_(ids))))
    rows = []
    for u in users:
        m, r, e = latest.get(u.id), reqs.get(u.id), ents.get(u.id)
        row = {
            "id": str(u.id), "name": u.name, "email": u.email, "phone": u.phone or "", "contact_ok": u.contact_ok,
            "role_type": u.role_type.value, "signed_up": u.created_at.isoformat(), "sign_in": "Google" if u.google_sub else "Email",
            "headline": u.headline or "", "target_role": u.target_role or "", "location": u.location or "",
            "is_mentor": u.id in mentors,
            "track": ms.TIER_NAMES.get(m.tier, "") if m else "", "stage": STAGE.get(m.status, "") if m else "Not started",
            "target_move": ms.move_title(m.answers) if m else "",
            "designation": (m.answers.get("designation", "") if m else "") or u.headline or "",
            "experience_years": m.answers.get("experience_years", "") if m else "",
            "current_ctc": m.answers.get("current_ctc", "") if m else "",
            "expected_ctc": m.answers.get("expected_ctc", "") if m else "",
            "notice_period": m.answers.get("notice_period", "") if m else "",
            "answers": m.answers if m else {}, "mentor_notes": (m.mentor_notes or {}) if m else {},
            "readiness": (m.diagnostic or {}).get("readiness_score") if m else None,
            "request": f"{r.plan.name} ({r.status})" if r else "", "unlocked_plan": e.plan_key if e else "",
        }
        keep = {
            "all": True, "with_phone": bool(u.phone), "contact_ok": u.contact_ok and bool(u.phone), "no_mentoring": m is None,
            "started": m is not None, "diagnosed": row["readiness"] is not None, "requested": r is not None, "unlocked": e is not None,
        }[segment]
        if keep:
            rows.append(row)
    return rows


@router.get("/leads")
def leads(q: str = "", segment: str = "all", role: str = "", days: int = 0, db: Session = Depends(get_db), _: User = Depends(admin)):
    rows = _leads(db, q, segment, role, days)
    for r in rows:  # the list stays light; full answers come from /leads/{id}
        r.pop("answers")
        r.pop("mentor_notes")
    return {"total": len(rows), "rows": rows[:500]}


@router.get("/leads/{user_id}")
def lead_detail(user_id: str, db: Session = Depends(get_db), _: User = Depends(admin)):
    import uuid as _uuid

    from app.models import Resume

    try:
        uid = _uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(404, "Not found") from None
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Not found")
    resume = db.scalar(select(Resume).where(Resume.user_id == u.id))
    moves = db.scalars(select(CareerMove).where(CareerMove.user_id == u.id).order_by(CareerMove.created_at.desc())).all()
    reqs = db.scalars(select(AccessRequest).where(AccessRequest.user_id == u.id).order_by(AccessRequest.created_at.desc())).all()
    e = ms.active_entitlement(db, u.id)
    return {
        "id": str(u.id), "name": u.name, "email": u.email, "phone": u.phone or "", "contact_ok": u.contact_ok, "role_type": u.role_type.value,
        "signed_up": u.created_at.isoformat(), "sign_in": "Google" if u.google_sub else "Email", "skills": u.skills,
        "resume": {"filename": resume.filename, "uploaded_at": resume.uploaded_at.isoformat(), "skills": resume.detected_skills} if resume else None,
        "access": {"plan_key": e.plan_key, "sessions_left": e.sessions_left, "expires_at": e.expires_at.isoformat()} if e else None,
        "requests": [{"plan_name": r.plan.name, "status": r.status, "created_at": r.created_at.isoformat(), "phone": r.phone, "note": r.note} for r in reqs],
        "sections": ms.SECTIONS,
        "moves": [{
            "id": str(m.id), "status": m.status, "stage": STAGE.get(m.status, m.status), "track": ms.TIER_NAMES.get(m.tier, m.tier),
            "title": ms.move_title(m.answers), "created_at": m.created_at.isoformat(), "answers": ms.labelled_answers(m.answers),
            "diagnostic": {k: (m.diagnostic or {}).get(k) for k in ("readiness_score", "summary", "gaps", "strengths")} | {
                "paths": [p_.get("title") for p_ in (m.diagnostic or {}).get("paths", [])]} if m.diagnostic else None,
            "chosen_path": m.chosen_path, "mentor": m.mentor.user.name if m.mentor else None, "mentor_notes": m.mentor_notes or {},
        } for m in moves],
    }


@router.get("/leads.csv")
def leads_csv(q: str = "", segment: str = "all", role: str = "", days: int = 0, db: Session = Depends(get_db), _: User = Depends(admin)):
    import csv
    import io

    from fastapi.responses import Response

    rows = _leads(db, q, segment, role, days)
    base = [("name", "Name"), ("email", "Email"), ("phone", "Mobile"), ("contact_ok", "OK to contact"), ("role_type", "Signed up as"),
            ("signed_up", "Signed up"), ("sign_in", "Sign-in"), ("track", "Track"), ("stage", "Mentoring stage"), ("readiness", "AI readiness"),
            ("request", "Plan request"), ("unlocked_plan", "Unlocked plan"), ("is_mentor", "Is mentor")]
    notes = [("assessment", "Mentor: assessment"), ("concerns", "Mentor: main concerns"), ("challenges", "Mentor: major challenges"),
             ("insights", "Mentor: additional insights"), ("direction", "Mentor: recommended direction")]

    def safe(v, key=""):
        v = ", ".join(v) if isinstance(v, list) else v
        # Neutralise spreadsheet formulas in user-entered text (CSV injection); mobiles start with + legitimately.
        return "'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") and key != "phone" else v

    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([h for _, h in base] + [q["label"] for q in ms.QUESTIONS] + [h for _, h in notes])
    for r in rows:
        w.writerow([safe(r[k], k) for k, _ in base] + [safe(r["answers"].get(q["key"], "")) for q in ms.QUESTIONS]
                   + [safe(r["mentor_notes"].get(k, "")) for k, _ in notes])
    name = f"careeros-leads-{ms.now().strftime('%Y%m%d')}.csv"
    return Response("﻿" + buf.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{name}"'})
