"""Mentee side of Mentorship: intake → diagnostic (free) → unlock → match → session → 90-day plan → follow-up."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import (
    AccessRequest,
    ActionPlan,
    CareerMove,
    CheckIn,
    MentorProfile,
    MentorSession,
    MentorshipFeature,
    MentorshipPlan,
    MentorSlot,
    Milestone,
    MoveMatch,
    Notification,
    User,
)
from app.ratelimit import limiter
from app.services import llm
from app.services import mentorship as ms

router = APIRouter(prefix="/api/mentorship", tags=["mentorship"])

OPEN_STATUSES = ("draft", "diagnosed", "matched", "active")


# ---------------------------------------------------------------- serializers (shared with mentor portal)
def mentor_card(db: Session, m: MentorProfile, *, slots: bool = False) -> dict:
    out = {
        "id": m.id, "name": m.user.name, "headline": m.headline, "bio": m.bio, "current_role": m.current_role,
        "company": m.company, "years_exp": m.years_exp, "domains": m.domains, "skills": m.skills,
        "transitions": m.transitions, "languages": m.languages, "linkedin": m.linkedin,
    }
    if slots:
        out["next_slots"] = [slot_out(s) for s in ms._open_slots(db, m.id)[:6]]
    return out


def slot_out(s: MentorSlot) -> dict:
    return {"id": s.id, "starts_at": s.starts_at.isoformat(), "duration_min": s.duration_min}


def session_out(s: MentorSession, *, for_mentor: bool = False) -> dict:
    notes = dict(s.notes or {})
    if not for_mentor:
        notes.pop("private_note", None)
    return {
        "id": s.id, "move_id": str(s.move_id), "starts_at": s.starts_at.isoformat(), "duration_min": s.duration_min,
        "meeting_url": s.meeting_url, "goals": s.goals, "status": s.status, "notes": notes or None,
        "rating": s.rating, "review": s.review, "mentor_name": s.mentor.user.name,
    }


def plan_out(plan: ActionPlan | None, move: CareerMove) -> dict | None:
    if not plan:
        return None
    ms_ = plan.milestones
    return {
        "id": plan.id, "status": plan.status, "ai_drafted": plan.ai_drafted,
        "approved_at": plan.approved_at.isoformat() if plan.approved_at else None,
        "progress": round(100 * sum(m.done for m in ms_) / len(ms_)) if ms_ else 0,
        "milestones": [
            {"id": m.id, "bucket": m.bucket, "title": m.title, "deliverable": m.deliverable, "due_day": m.due_day,
             "due_date": (move.started_at + timedelta(days=m.due_day - 1)).date().isoformat() if move.started_at else None,
             "done": m.done, "done_at": m.done_at.isoformat() if m.done_at else None,
             "proof_url": m.proof_url, "proof_note": m.proof_note, "verified": m.verified}
            for m in ms_
        ],
    }


def checkin_out(c: CheckIn) -> dict:
    return {"id": c.id, "week": c.week, "mood": c.mood, "progress": c.progress, "blockers": c.blockers, "created_at": c.created_at.isoformat()}


def move_summary(m: CareerMove) -> dict:
    return {
        "id": str(m.id), "tier": m.tier, "status": m.status, "target_move": ms.move_title(m.answers),
        "readiness_score": (m.diagnostic or {}).get("readiness_score"), "mentor_name": m.mentor.user.name if m.mentor else None,
        "day": ms.move_day(m), "created_at": m.created_at.isoformat(),
    }


# ---------------------------------------------------------------- helpers
def _move(db: Session, user: User, move_id: uuid.UUID) -> CareerMove:
    m = db.get(CareerMove, move_id)
    if not m or m.user_id != user.id:
        raise HTTPException(404, "Career move not found")
    return m


def _require(db: Session, user: User, key: str) -> None:
    if not ms.can_use(db, user.id, key):
        raise HTTPException(402, "Unlock a mentorship plan to use this step.")


def _access(db: Session, user: User) -> dict | None:
    e = ms.active_entitlement(db, user.id)
    if not e:
        return None
    plan = db.get(MentorshipPlan, e.plan_key)
    return {"plan_key": e.plan_key, "plan_name": plan.name if plan else e.plan_key, "sessions_left": e.sessions_left, "expires_at": e.expires_at.isoformat()}


def _last_diagnostic_at(db: Session, user: User) -> datetime | None:
    return db.scalar(select(func.max(CareerMove.diagnosed_at)).where(CareerMove.user_id == user.id))


def _next_free_diagnostic(db: Session, user: User) -> datetime | None:
    """When the next free run is allowed (None = now). Unlocked users aren't limited here (the daily AI cap still applies)."""
    if not ms.feature_paid(db, "diagnostic") and ms.active_entitlement(db, user.id):
        return None
    last = _last_diagnostic_at(db, user)
    if last and last > ms.now() - timedelta(days=ms.DIAGNOSTIC_COOLDOWN_DAYS):
        return last + timedelta(days=ms.DIAGNOSTIC_COOLDOWN_DAYS)
    return None


# ---------------------------------------------------------------- overview, questions, plans
@router.get("/questions")
def questions(tier: str = "accelerate", user: User = Depends(get_current_user)):
    if tier not in ms.TIERS:
        raise HTTPException(422, "Unknown tier")
    return {"questions": ms.questions_for(tier), "sections": ms.SECTIONS, "tiers": [{"key": t, "name": ms.TIER_NAMES[t]} for t in ms.TIERS]}


@router.get("/overview")
def overview(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    moves = db.scalars(select(CareerMove).where(CareerMove.user_id == user.id).order_by(CareerMove.created_at.desc())).all()
    pending = db.scalar(select(AccessRequest).where(AccessRequest.user_id == user.id, AccessRequest.status == "pending"))
    unread = db.scalar(select(func.count(Notification.id)).where(Notification.user_id == user.id, Notification.read.is_(False)))
    feats = db.scalars(select(MentorshipFeature).order_by(MentorshipFeature.sort)).all()
    return {
        "features": [{"key": f.key, "name": f.name, "paid": f.paid} for f in feats],
        "access": _access(db, user),
        "pending_request": {"plan_key": pending.plan_key, "plan_name": pending.plan.name, "created_at": pending.created_at.isoformat()} if pending else None,
        "moves": [move_summary(m) for m in moves],
        "unread": unread or 0,
        "ai_enabled": llm.enabled(),
    }


@router.get("/plans")
def plans(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.scalars(select(MentorshipPlan).where(MentorshipPlan.active.is_(True)).order_by(MentorshipPlan.sort)).all()
    return [plan_card(p) for p in rows]


def plan_card(p: MentorshipPlan) -> dict:
    return {"key": p.key, "name": p.name, "description": p.description, "price_inr": p.price_inr, "duration_days": p.duration_days,
            "session_credits": p.session_credits, "includes": p.includes, "badge": p.badge, "active": p.active, "sort": p.sort}


class AccessRequestIn(BaseModel):
    plan_key: str
    move_id: uuid.UUID | None = None
    phone: str = Field("", max_length=20)
    note: str = Field("", max_length=500)

    @field_validator("phone")
    @classmethod
    def phone_ok(cls, v: str) -> str:
        v = v.strip()
        if v and not all(c.isdigit() or c in "+- " for c in v):
            raise ValueError("Enter a valid phone number")
        return v


@router.post("/access-requests", status_code=201)
@limiter.limit("10/hour")
def request_access(request: Request, body: AccessRequestIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    plan = db.get(MentorshipPlan, body.plan_key)
    if not plan or not plan.active:
        raise HTTPException(404, "Plan not found")
    if db.scalar(select(AccessRequest.id).where(AccessRequest.user_id == user.id, AccessRequest.status == "pending")):
        raise HTTPException(409, "You already have a request waiting. Our team will contact you shortly.")
    if body.move_id:
        _move(db, user, body.move_id)
    req = AccessRequest(user_id=user.id, plan_key=plan.key, move_id=body.move_id, phone=body.phone, note=body.note.strip())
    db.add(req)
    db.commit()
    return {"id": req.id, "status": req.status, "plan_name": plan.name}


# ---------------------------------------------------------------- moves
@router.post("/moves", status_code=201)
def create_move(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    open_move = db.scalar(select(CareerMove).where(CareerMove.user_id == user.id, CareerMove.status.in_(OPEN_STATUSES)))
    if open_move:
        raise HTTPException(409, "Finish or close your current career move first.")
    answers = {k: v for k, v in {
        "resume_headline": user.headline or "", "location": user.location or "", "desired_designation": user.target_role or "",
        "tech_tools": ", ".join(user.skills[:15]),
    }.items() if v}
    m = CareerMove(user_id=user.id, answers=answers, tier=ms.detect_tier(answers))
    db.add(m)
    db.commit()
    return move_summary(m)


@router.get("/moves/{move_id}")
def get_move(move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    plan = db.scalar(select(ActionPlan).where(ActionPlan.move_id == m.id))
    sessions = db.scalars(select(MentorSession).where(MentorSession.move_id == m.id).order_by(MentorSession.starts_at)).all()
    checkins = db.scalars(select(CheckIn).where(CheckIn.move_id == m.id).order_by(CheckIn.week.desc())).all()
    nxt = _next_free_diagnostic(db, user)
    return {
        **move_summary(m),
        "answers": m.answers,
        "missing": ms.missing_required(m.answers),
        "diagnostic": m.diagnostic,
        "diagnosed_at": m.diagnosed_at.isoformat() if m.diagnosed_at else None,
        "next_free_diagnostic": nxt.isoformat() if nxt else None,
        "chosen_path": m.chosen_path,
        "mentor": mentor_card(db, m.mentor, slots=True) if m.mentor and ms.can_use(db, user.id, "session") else None,
        "week": ms.current_week(m),
        "started_at": m.started_at.isoformat() if m.started_at else None,
        "plan": plan_out(plan, m) if plan and (plan.status == "approved") else ({"status": "draft"} if plan else None),
        "sessions": [session_out(s) for s in sessions],
        "checkins": [checkin_out(c) for c in checkins],
        "checked_in_this_week": any(c.week == ms.current_week(m) for c in checkins),
    }


class AnswersIn(BaseModel):
    answers: dict[str, str | list[str]]
    tier: Literal["launchpad", "accelerate", "lead", "boardroom"] | None = None


@router.patch("/moves/{move_id}/answers")
def save_answers(move_id: uuid.UUID, body: AnswersIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    if m.status not in ("draft", "diagnosed"):
        raise HTTPException(409, "Intake can't be changed after you've picked a mentor.")
    known = {q["key"]: q for q in ms.QUESTIONS}
    merged = dict(m.answers)
    for k, v in body.answers.items():
        q = known.get(k)
        if not q:
            raise HTTPException(422, f"Unknown question: {k}")
        if isinstance(v, list):
            if q["kind"] != "multi" or any(x not in q["options"] for x in v):
                raise HTTPException(422, f"Invalid answer for {k}")
            merged[k] = v[:10]
        else:
            v = v.strip()[:2000]
            if q["kind"] == "select" and v and v not in q["options"]:
                raise HTTPException(422, f"Invalid answer for {k}")
            if q["kind"] == "number" and v:
                try:
                    n = float(v)
                except ValueError:
                    raise HTTPException(422, f"{q['label']}: enter a number") from None
                if not 0 <= n <= 60:
                    raise HTTPException(422, f"{q['label']}: enter a number between 0 and 60")
                v = f"{n:g}"
            if k == "linkedin" and v and not v.startswith("https://"):
                raise HTTPException(422, "LinkedIn URL must start with https://")
            merged[k] = v
    m.answers = merged
    m.tier = body.tier or ms.detect_tier(merged)
    db.commit()
    return {"tier": m.tier, "missing": ms.missing_required(merged)}


@router.post("/moves/{move_id}/diagnostic")
@limiter.limit("6/hour")
def diagnostic(request: Request, move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    _require(db, user, "diagnostic")
    if m.status not in ("draft", "diagnosed"):
        raise HTTPException(409, "This move already has a mentor.")
    if missing := ms.missing_required(m.answers):
        raise HTTPException(422, "Please answer these first: " + " · ".join(ms.LABELS.get(k, k) for k in missing))
    nxt = _next_free_diagnostic(db, user)
    if nxt:
        raise HTTPException(429, f"Your free diagnostic is used for this month. The next one is available on {nxt.strftime('%d %b %Y')}.")
    try:
        out = ms.run_diagnostic(db, user, m)
    except llm.AIUnavailable:
        raise HTTPException(503, "The AI diagnostic isn't switched on yet.")
    except llm.AIQuotaExceeded as e:
        raise HTTPException(429, str(e))
    except llm.AIError as e:
        raise HTTPException(502, str(e))
    m.diagnostic, m.diagnosed_at, m.status, m.chosen_path = out.model_dump(), ms.now(), "diagnosed", None
    db.commit()
    return {"diagnostic": m.diagnostic}


class PathIn(BaseModel):
    index: int = Field(ge=0, le=2)


@router.post("/moves/{move_id}/path")
def choose_path(move_id: uuid.UUID, body: PathIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    if not m.diagnostic or body.index >= len(m.diagnostic.get("paths", [])):
        raise HTTPException(422, "Run the diagnostic first")
    m.chosen_path = body.index
    db.query(MoveMatch).filter(MoveMatch.move_id == m.id).delete()  # re-match for the new path
    db.commit()
    return {"chosen_path": m.chosen_path}


@router.post("/moves/{move_id}/close")
def close_move(move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Complete a move (after day 1 of the plan) or abandon it; either way the next move can start from intake."""
    m = _move(db, user, move_id)
    if m.status not in OPEN_STATUSES:
        raise HTTPException(409, "This move is already closed.")
    m.status = "completed" if m.status == "active" else "abandoned"
    m.completed_at = ms.now()
    db.commit()
    return move_summary(m)


# ---------------------------------------------------------------- match (paid; blurred preview when locked)
@router.get("/moves/{move_id}/matches")
def matches(move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    if not m.diagnostic:
        raise HTTPException(409, "Run the diagnostic first")
    rows = db.scalars(select(MoveMatch).where(MoveMatch.move_id == m.id).order_by(MoveMatch.rank)).all()
    if not rows:
        rows = ms.compute_matches(db, user, m)
        db.commit()
    unlocked = ms.can_use(db, user.id, "match")
    if not unlocked:
        return {"locked": True, "matches": [
            {"rank": r.rank, "score": r.score, "years_exp": r.mentor.years_exp, "teaser": (r.mentor.domains or ["Career"])[0] + " mentor",
             "reasons": r.reasons[:1]} for r in rows]}
    return {"locked": False, "chosen_mentor_id": m.mentor_id, "matches": [
        {"rank": r.rank, "score": r.score, "reasons": r.reasons, "mentor": mentor_card(db, r.mentor, slots=True)} for r in rows]}


@router.post("/moves/{move_id}/matches/refresh")
@limiter.limit("5/hour")
def refresh_matches(request: Request, move_id: uuid.UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    _require(db, user, "match")
    if m.status not in ("diagnosed", "matched"):
        raise HTTPException(409, "Matches can't change now.")
    ms.compute_matches(db, user, m)
    db.commit()
    return {"ok": True}


class ChooseIn(BaseModel):
    mentor_id: int


@router.post("/moves/{move_id}/mentor")
def choose_mentor(move_id: uuid.UUID, body: ChooseIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    _require(db, user, "match")
    if m.status not in ("diagnosed", "matched"):
        raise HTTPException(409, "You can't change mentor at this stage.")
    if m.status == "matched" and db.scalar(select(MentorSession.id).where(MentorSession.move_id == m.id, MentorSession.status.in_(("booked", "completed")))):
        raise HTTPException(409, "You've already booked a session with your mentor.")
    if not db.scalar(select(MoveMatch.id).where(MoveMatch.move_id == m.id, MoveMatch.mentor_id == body.mentor_id)):
        raise HTTPException(422, "Pick one of your matched mentors.")
    m.mentor_id, m.status = body.mentor_id, "matched"
    db.commit()
    return {"status": m.status}


# ---------------------------------------------------------------- sessions
class BookIn(BaseModel):
    slot_id: int
    goals: str = Field("", max_length=1500)


@router.post("/moves/{move_id}/sessions", status_code=201)
def book(move_id: uuid.UUID, body: BookIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    _require(db, user, "session")
    if m.status not in ("matched", "active") or not m.mentor:
        raise HTTPException(409, "Choose your mentor first.")
    ent = ms.active_entitlement(db, user.id)
    if not ent or ent.sessions_left < 1:
        raise HTTPException(402, "You've used all the sessions in your plan.")
    if db.scalar(select(MentorSession.id).where(MentorSession.move_id == m.id, MentorSession.status == "booked")):
        raise HTTPException(409, "You already have a session booked. Finish it before booking the next.")
    slot = db.scalar(select(MentorSlot).where(MentorSlot.id == body.slot_id).with_for_update())
    if not slot or slot.mentor_id != m.mentor_id or slot.booked or slot.starts_at < ms.now() + timedelta(hours=2):
        raise HTTPException(409, "That time isn't available any more. Pick another.")
    slot.booked = True
    ent.sessions_left -= 1
    s = MentorSession(move_id=m.id, mentor_id=m.mentor_id, slot_id=slot.id, entitlement_id=ent.id, starts_at=slot.starts_at,
                      duration_min=slot.duration_min, meeting_url=ms.meeting_url_for(m.mentor), goals=body.goals.strip())
    db.add(s)
    db.flush()
    ms.notify(db, m.mentor.user, "booked", f"New session with {user.name}",
              f"On {slot.starts_at.astimezone(ms.IST).strftime('%a %d %b, %I:%M %p IST')}. Their brief is in your mentor portal.", "/mentor-portal", f"booked-{s.id}")
    db.commit()
    return session_out(s)


def _session(db: Session, user: User, sid: int) -> MentorSession:
    s = db.get(MentorSession, sid)
    if not s or s.move.user_id != user.id:
        raise HTTPException(404, "Session not found")
    return s


@router.post("/sessions/{sid}/cancel")
def cancel(sid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _session(db, user, sid)
    if s.status != "booked":
        raise HTTPException(409, "Only booked sessions can be cancelled.")
    refund = s.starts_at - ms.now() > timedelta(hours=24)
    s.status = "cancelled"
    if s.slot_id:
        db.execute(update(MentorSlot).where(MentorSlot.id == s.slot_id).values(booked=False))
    if refund and s.entitlement_id:
        from app.models import MentorshipEntitlement

        ent = db.get(MentorshipEntitlement, s.entitlement_id)
        if ent:
            ent.sessions_left += 1
    ms.notify(db, s.mentor.user, "cancelled", f"{user.name} cancelled a session", "The time is open again for other mentees.", "/mentor-portal", f"cancel-{s.id}")
    db.commit()
    return {"status": s.status, "credit_returned": refund}


class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    review: str = Field("", max_length=1500)


@router.post("/sessions/{sid}/review")
def review(sid: int, body: ReviewIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    s = _session(db, user, sid)
    if s.status != "completed":
        raise HTTPException(409, "You can review a session after it's done.")
    s.rating, s.review = body.rating, body.review.strip()
    db.commit()
    return session_out(s)


# ---------------------------------------------------------------- 90-day plan & follow-up
class MilestoneIn(BaseModel):
    done: bool
    proof_url: str = Field("", max_length=500)
    proof_note: str = Field("", max_length=1000)

    @field_validator("proof_url")
    @classmethod
    def url_ok(cls, v: str) -> str:
        v = v.strip()
        if v and not v.startswith(("https://", "http://")):
            raise ValueError("Proof link must start with https://")
        return v


@router.patch("/milestones/{mid}")
def update_milestone(mid: int, body: MilestoneIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    mi = db.get(Milestone, mid)
    plan = db.get(ActionPlan, mi.plan_id) if mi else None
    move = db.get(CareerMove, plan.move_id) if plan else None
    if not move or move.user_id != user.id:
        raise HTTPException(404, "Milestone not found")
    _require(db, user, "followup")
    if plan.status != "approved":
        raise HTTPException(409, "Your mentor hasn't approved the plan yet.")
    if body.done and not (body.proof_url or body.proof_note.strip()):
        raise HTTPException(422, "Add a link or a short note as proof.")
    mi.done, mi.proof_url, mi.proof_note = body.done, body.proof_url, body.proof_note.strip()
    mi.done_at = ms.now() if body.done else None
    if not body.done:
        mi.verified = False
    if body.done and move.mentor:
        ms.notify(db, move.mentor.user, "proof", f"{user.name} finished: {mi.title}", "Check their proof and mark it verified.", "/mentor-portal", f"proof-{mi.id}-{int(ms.now().timestamp())}", email=False)
    db.commit()
    return plan_out(plan, move)


class CheckInIn(BaseModel):
    mood: int = Field(ge=1, le=5)
    progress: str = Field(min_length=3, max_length=1500)
    blockers: str = Field("", max_length=1500)


@router.post("/moves/{move_id}/checkins", status_code=201)
def checkin(move_id: uuid.UUID, body: CheckInIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    m = _move(db, user, move_id)
    _require(db, user, "followup")
    if m.status != "active":
        raise HTTPException(409, "Check-ins start once your mentor approves your 90-day plan.")
    week = ms.current_week(m) or 1
    c = db.scalar(select(CheckIn).where(CheckIn.move_id == m.id, CheckIn.week == week))
    if c:
        c.mood, c.progress, c.blockers = body.mood, body.progress.strip(), body.blockers.strip()
    else:
        c = CheckIn(move_id=m.id, week=week, mood=body.mood, progress=body.progress.strip(), blockers=body.blockers.strip())
        db.add(c)
    if body.blockers.strip() and m.mentor:
        ms.notify(db, m.mentor.user, "blocker", f"{user.name} is stuck (week {week})", body.blockers.strip()[:300], "/mentor-portal", f"blocker-{m.id}-w{week}", email=False)
    db.commit()
    return checkin_out(c)


# ---------------------------------------------------------------- notifications
@router.get("/notifications")
def notifications(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.scalars(select(Notification).where(Notification.user_id == user.id).order_by(Notification.created_at.desc()).limit(30)).all()
    return [{"id": n.id, "kind": n.kind, "title": n.title, "body": n.body, "link": n.link, "read": n.read, "created_at": n.created_at.isoformat()} for n in rows]


@router.post("/notifications/read")
def read_all(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.read.is_(False)).values(read=True))
    db.commit()
    return {"ok": True}
