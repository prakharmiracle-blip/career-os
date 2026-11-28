"""Mentor portal: apply, profile, availability, session briefs and notes, 90-day plan drafting and approval."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import ActionPlan, CareerMove, CheckIn, MentorProfile, MentorSession, MentorSlot, Milestone, User
from app.ratelimit import limiter
from app.routers.mentorship import checkin_out, plan_out, session_out
from app.services import llm
from app.services import mentorship as ms

router = APIRouter(prefix="/api/mentor-portal", tags=["mentor-portal"])


def _clean_list(v: list[str], n: int = 12, m: int = 80) -> list[str]:
    out = []
    for x in v:
        x = x.strip()[:m]
        if x and x.lower() not in {y.lower() for y in out}:
            out.append(x)
    return out[:n]


class ProfileIn(BaseModel):
    headline: str = Field(min_length=5, max_length=160)
    bio: str = Field("", max_length=2000)
    current_role: str = Field("", max_length=120)
    company: str = Field("", max_length=120)
    years_exp: int = Field(ge=1, le=50)
    domains: list[str] = []
    skills: list[str] = []
    transitions: list[str] = []
    tiers: list[str] = []
    languages: list[str] = []
    linkedin: str = Field("", max_length=255)
    meeting_url: str = Field("", max_length=255)

    @field_validator("domains", "skills", "transitions", "languages")
    @classmethod
    def lists(cls, v: list[str]) -> list[str]:
        return _clean_list(v)

    @field_validator("tiers")
    @classmethod
    def tiers_ok(cls, v: list[str]) -> list[str]:
        if any(t not in ms.TIERS for t in v):
            raise ValueError("Unknown tier")
        return list(dict.fromkeys(v))

    @field_validator("linkedin", "meeting_url")
    @classmethod
    def https(cls, v: str) -> str:
        v = v.strip()
        if v and not v.startswith("https://"):
            raise ValueError("Links must start with https://")
        return v


def profile_out(p: MentorProfile) -> dict:
    return {
        "id": p.id, "status": p.status, "name": p.user.name, "email": p.user.email, "headline": p.headline, "bio": p.bio,
        "current_role": p.current_role, "company": p.company, "years_exp": p.years_exp, "domains": p.domains, "skills": p.skills,
        "transitions": p.transitions, "tiers": p.tiers, "languages": p.languages, "linkedin": p.linkedin, "meeting_url": p.meeting_url,
        "created_at": p.created_at.isoformat(),
    }


def _mine(db: Session, user: User) -> MentorProfile | None:
    return db.scalar(select(MentorProfile).where(MentorProfile.user_id == user.id))


def _active(db: Session, user: User) -> MentorProfile:
    p = _mine(db, user)
    if not p or p.status != "active":
        raise HTTPException(403, "Your mentor profile isn't active yet.")
    return p


def _mentee_move(db: Session, p: MentorProfile, move_id: uuid.UUID) -> CareerMove:
    m = db.get(CareerMove, move_id)
    if not m or m.mentor_id != p.id:
        raise HTTPException(404, "Mentee not found")
    return m


@router.get("/me")
def me(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _mine(db, user)
    return {"profile": profile_out(p) if p else None, "ai_enabled": llm.enabled()}


@router.post("/apply", status_code=201)
@limiter.limit("5/hour")
def apply(request: Request, body: ProfileIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if _mine(db, user):
        raise HTTPException(409, "You've already applied.")
    p = MentorProfile(user_id=user.id, status="applied", **body.model_dump())
    db.add(p)
    db.commit()
    return profile_out(p)


@router.put("/profile")
def update_profile(body: ProfileIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _mine(db, user)
    if not p:
        raise HTTPException(404, "Apply first")
    for k, v in body.model_dump().items():
        setattr(p, k, v)
    db.commit()
    return profile_out(p)


# ---------------------------------------------------------------- availability
class SlotsIn(BaseModel):
    starts_at: list[datetime] = Field(min_length=1, max_length=40)
    duration_min: int = Field(45, ge=20, le=120)


@router.get("/slots")
def slots(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    rows = db.scalars(select(MentorSlot).where(MentorSlot.mentor_id == p.id, MentorSlot.starts_at > ms.now()).order_by(MentorSlot.starts_at)).all()
    return [{"id": s.id, "starts_at": s.starts_at.isoformat(), "duration_min": s.duration_min, "booked": s.booked} for s in rows]


@router.post("/slots", status_code=201)
def add_slots(body: SlotsIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    t = ms.now()
    added = 0
    for st in sorted(set(body.starts_at)):
        if st.tzinfo is None:
            raise HTTPException(422, "Times must include a time zone")
        if not (t + timedelta(hours=2) < st < t + timedelta(days=60)):
            raise HTTPException(422, "Slots must be between 2 hours and 60 days from now")
        if not db.scalar(select(MentorSlot.id).where(MentorSlot.mentor_id == p.id, MentorSlot.starts_at == st)):
            db.add(MentorSlot(mentor_id=p.id, starts_at=st, duration_min=body.duration_min))
            added += 1
    db.commit()
    return {"added": added}


@router.delete("/slots/{sid}")
def delete_slot(sid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    s = db.get(MentorSlot, sid)
    if not s or s.mentor_id != p.id:
        raise HTTPException(404, "Slot not found")
    if s.booked:
        raise HTTPException(409, "This slot is booked. Ask the mentee to cancel or reschedule.")
    db.delete(s)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- sessions & briefs
def _brief(db: Session, move: CareerMove) -> dict:
    mentee = db.get(User, move.user_id)
    d = move.diagnostic or {}
    path = d["paths"][move.chosen_path] if d.get("paths") and move.chosen_path is not None and move.chosen_path < len(d["paths"]) else None
    return {
        "move_id": str(move.id), "mentee_name": mentee.name, "tier": move.tier, "status": move.status, "day": ms.move_day(move),
        "title": ms.move_title(move.answers), "answers": ms.labelled_answers(move.answers), "sections": ms.SECTIONS,
        "mentor_notes": move.mentor_notes or {},
        "readiness_score": d.get("readiness_score"), "summary": d.get("summary"), "gaps": d.get("gaps", []),
        "strengths": d.get("strengths", []), "chosen_path": path,
    }


@router.get("/sessions")
def sessions(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    rows = db.scalars(select(MentorSession).where(MentorSession.mentor_id == p.id).order_by(MentorSession.starts_at.desc()).limit(60)).all()
    return [{**session_out(s, for_mentor=True), "brief": _brief(db, s.move)} for s in rows]


class NotesIn(BaseModel):
    outcome: str = Field(pattern="^(completed|no_show)$")
    decisions: str = Field("", max_length=2000)
    next_steps: str = Field("", max_length=2000)
    private_note: str = Field("", max_length=2000)


@router.post("/sessions/{sid}/complete")
def complete_session(sid: int, body: NotesIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    s = db.get(MentorSession, sid)
    if not s or s.mentor_id != p.id:
        raise HTTPException(404, "Session not found")
    if s.status != "booked":
        raise HTTPException(409, "This session is already closed.")
    if s.starts_at > ms.now():
        raise HTTPException(409, "You can close a session once it has started.")
    if body.outcome == "completed" and not (body.decisions.strip() and body.next_steps.strip()):
        raise HTTPException(422, "Write down the decisions and next steps before closing the session.")
    s.status = body.outcome
    s.notes = {"decisions": body.decisions.strip(), "next_steps": body.next_steps.strip(), "private_note": body.private_note.strip()}
    mentee = db.get(User, s.move.user_id)
    if body.outcome == "completed":
        ms.notify(db, mentee, "session_done", "Your session notes are ready", f"{p.user.name} shared the decisions and next steps. Please rate the session.", f"/mentoring/{s.move_id}", f"notes-{s.id}")
    db.commit()
    return session_out(s, for_mentor=True)


# ---------------------------------------------------------------- mentees & 90-day plans
@router.get("/mentees")
def mentees(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    moves = db.scalars(select(CareerMove).where(CareerMove.mentor_id == p.id).order_by(CareerMove.created_at.desc())).all()
    out = []
    for m in moves:
        plan = db.scalar(select(ActionPlan).where(ActionPlan.move_id == m.id))
        checks = db.scalars(select(CheckIn).where(CheckIn.move_id == m.id).order_by(CheckIn.week.desc()).limit(4)).all()
        done_sessions = db.scalar(select(MentorSession.id).where(MentorSession.move_id == m.id, MentorSession.status == "completed"))
        out.append({**_brief(db, m), "week": ms.current_week(m), "plan": plan_out(plan, m), "has_completed_session": bool(done_sessions),
                    "checkins": [checkin_out(c) for c in checks]})
    return out


class MilestoneDraft(BaseModel):
    id: int | None = None
    bucket: int
    title: str = Field(min_length=3, max_length=160)
    deliverable: str = Field("", max_length=300)
    due_day: int = Field(ge=1, le=90)

    @field_validator("bucket")
    @classmethod
    def bucket_ok(cls, v: int) -> int:
        if v not in (30, 60, 90):
            raise ValueError("bucket must be 30, 60 or 90")
        return v


class PlanIn(BaseModel):
    milestones: list[MilestoneDraft] = Field(min_length=1, max_length=20)


def _plan_for(db: Session, move: CareerMove) -> ActionPlan:
    plan = db.scalar(select(ActionPlan).where(ActionPlan.move_id == move.id))
    if not plan:
        plan = ActionPlan(move_id=move.id)
        db.add(plan)
        db.flush()
    return plan


def _needs_session(db: Session, move: CareerMove) -> None:
    if not db.scalar(select(MentorSession.id).where(MentorSession.move_id == move.id, MentorSession.status == "completed")):
        raise HTTPException(409, "Hold your first session with this mentee before writing their plan.")


@router.post("/moves/{move_id}/plan/draft")
@limiter.limit("10/hour")
def ai_draft(request: Request, move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    move = _mentee_move(db, p, move_id)
    _needs_session(db, move)
    plan = _plan_for(db, move)
    if plan.status == "approved":
        raise HTTPException(409, "This plan is already approved.")
    try:
        drafts = ms.draft_plan(db, user, move)
    except llm.AIUnavailable:
        raise HTTPException(503, "AI drafting isn't switched on. Add the milestones yourself.")
    except llm.AIQuotaExceeded as e:
        raise HTTPException(429, str(e))
    except llm.AIError as e:
        raise HTTPException(502, str(e))
    plan.milestones.clear()
    for i, d in enumerate(drafts):
        plan.milestones.append(Milestone(bucket=d.bucket, title=d.title, deliverable=d.deliverable, due_day=d.due_day, sort=i))
    plan.ai_drafted, plan.updated_at = True, ms.now()
    db.commit()
    return plan_out(plan, move)


@router.get("/moves/{move_id}/plan")
def get_plan(move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    move = _mentee_move(db, p, move_id)
    return plan_out(db.scalar(select(ActionPlan).where(ActionPlan.move_id == move.id)), move)


@router.put("/moves/{move_id}/plan")
def save_plan(move_id: uuid.UUID, body: PlanIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    move = _mentee_move(db, p, move_id)
    _needs_session(db, move)
    plan = _plan_for(db, move)
    old = {m.id: m for m in plan.milestones}
    keep: list[Milestone] = []
    for i, d in enumerate(sorted(body.milestones, key=lambda x: x.due_day)):
        if d.due_day > d.bucket or d.due_day <= d.bucket - 30:
            raise HTTPException(422, f"“{d.title}” is due on day {d.due_day}, outside days {d.bucket - 29}–{d.bucket}.")
        m = old.get(d.id) if d.id else None
        if m is None:
            m = Milestone()
        m.bucket, m.title, m.deliverable, m.due_day, m.sort = d.bucket, d.title.strip(), d.deliverable.strip(), d.due_day, i
        keep.append(m)
    plan.milestones[:] = keep
    plan.updated_at = ms.now()
    db.commit()
    return plan_out(plan, move)


@router.post("/moves/{move_id}/plan/approve")
def approve_plan(move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    move = _mentee_move(db, p, move_id)
    plan = db.scalar(select(ActionPlan).where(ActionPlan.move_id == move.id))
    if not plan or not plan.milestones:
        raise HTTPException(409, "Add milestones before approving.")
    if plan.status != "approved":
        plan.status, plan.approved_at = "approved", ms.now()
        move.status = "active"
        move.started_at = move.started_at or ms.now()
        mentee = db.get(User, move.user_id)
        ms.notify(db, mentee, "plan_ready", "Your 90-day plan is ready", f"{p.user.name} approved your plan. Day 1 starts today.", f"/mentoring/{move.id}", f"plan-approved-{plan.id}")
    db.commit()
    return plan_out(plan, move)


class MentorNotesIn(BaseModel):
    assessment: str = Field("", max_length=3000)
    concerns: str = Field("", max_length=3000)
    challenges: str = Field("", max_length=3000)
    insights: str = Field("", max_length=3000)
    direction: str = Field("", max_length=3000)


@router.put("/moves/{move_id}/notes")
def save_mentor_notes(move_id: uuid.UUID, body: MentorNotesIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Section F: the mentor's own assessment. Visible to the mentor and admins, never to the mentee."""
    p = _active(db, user)
    move = _mentee_move(db, p, move_id)
    move.mentor_notes = {k: v.strip() for k, v in body.model_dump().items()}
    db.commit()
    return move.mentor_notes


@router.post("/milestones/{mid}/verify")
def verify(mid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = _active(db, user)
    mi = db.get(Milestone, mid)
    plan = db.get(ActionPlan, mi.plan_id) if mi else None
    move = db.get(CareerMove, plan.move_id) if plan else None
    if not move or move.mentor_id != p.id:
        raise HTTPException(404, "Milestone not found")
    if not mi.done:
        raise HTTPException(409, "The mentee hasn't marked this done yet.")
    mi.verified = True
    db.commit()
    return plan_out(plan, move)
