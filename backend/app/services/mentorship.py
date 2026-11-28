"""Mentorship: intake questions, tiers, access (plan gating without payments), AI diagnostic,
mentor matching, AI-drafted 90-day plans and follow-up nudges."""

from __future__ import annotations

import logging
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models import (
    ActionPlan,
    CareerMove,
    CheckIn,
    MentorProfile,
    MentorSession,
    MentorshipEntitlement,
    MentorshipFeature,
    MentorshipPlan,
    MentorSlot,
    MoveMatch,
    Notification,
    Resume,
    User,
)
from app.services import email as email_svc
from app.services import llm

log = logging.getLogger(__name__)

TIERS = ("launchpad", "accelerate", "lead", "boardroom")
TIER_NAMES = {"launchpad": "Launchpad", "accelerate": "Accelerate", "lead": "Lead", "boardroom": "Boardroom"}
DIAGNOSTIC_COOLDOWN_DAYS = 30
MOVE_DAYS = 90

# ---------------------------------------------------------------- intake
# One page, sections A-E (resume is uploaded separately). kind: text / textarea / select / multi / number.
SECTIONS = {
    "A": "Personal & professional details",
    "B": "Professional experience",
    "C": "Career aspirations",
    "D": "Self-assessment",
    "E": "Links and documents",
}
HOURS = ["2–4", "5–8", "9–15", "15+"]
QUESTIONS: list[dict] = [
    # A. Personal & professional details
    {"key": "resume_headline", "section": "A", "label": "Your resume headline", "kind": "text", "placeholder": "QA Engineer | 4 yrs | SQL, Selenium, JIRA | Moving into Data Analytics", "required": True},
    {"key": "designation", "section": "A", "label": "Current designation", "kind": "text", "placeholder": "Senior QA Engineer (or 'Student')", "required": True},
    {"key": "experience_years", "section": "A", "label": "Total experience (years)", "kind": "number", "placeholder": "4.5", "required": True},
    {"key": "company", "section": "A", "label": "Current company", "kind": "text"},
    {"key": "industry", "section": "A", "label": "Current industry / domain", "kind": "text", "placeholder": "IT services, BFSI"},
    {"key": "location", "section": "A", "label": "Current location", "kind": "text", "placeholder": "Pune", "required": True},
    {"key": "qualification", "section": "A", "label": "Highest qualification (degree, institute, year)", "kind": "text", "placeholder": "B.Tech CSE, AKTU, 2020"},
    {"key": "current_ctc", "section": "A", "label": "Current CTC (annual, INR; fixed + variable)", "kind": "text", "placeholder": "₹8 LPA fixed + ₹1 LPA variable"},
    {"key": "expected_ctc", "section": "A", "label": "Expected CTC (annual, INR)", "kind": "text", "placeholder": "₹12 LPA"},
    {"key": "notice_period", "section": "A", "label": "Notice period", "kind": "select", "options": ["Immediate", "15 days", "30 days", "60 days", "90 days", "Serving notice", "Not applicable (student)"]},
    {"key": "preferred_locations", "section": "A", "label": "Preferred location(s)", "kind": "text", "placeholder": "Pune, Bengaluru, Remote"},
    {"key": "relocate", "section": "A", "label": "Willing to relocate?", "kind": "select", "options": ["Yes", "No", "Only to specific cities"]},
    {"key": "company_type", "section": "A", "label": "Preferred company type", "kind": "multi", "options": ["IT services", "GCC", "Product", "Consulting", "Startup"]},
    # B. Professional experience
    {"key": "responsibilities", "section": "B", "label": "Current responsibilities (3–5 key points)", "kind": "textarea"},
    {"key": "previous_roles", "section": "B", "label": "Previous roles (company, designation, years)", "kind": "textarea"},
    {"key": "tech_tools", "section": "B", "label": "Technologies, tools and platforms you use hands-on", "kind": "textarea", "placeholder": "SQL, Python, Selenium, JIRA, AWS"},
    {"key": "domain_expertise", "section": "B", "label": "Industry / domain expertise", "kind": "text", "placeholder": "BFSI, healthcare, retail"},
    {"key": "projects", "section": "B", "label": "Two or three major projects (scope, your role, scale)", "kind": "textarea"},
    {"key": "achievements", "section": "B", "label": "Measurable achievements (cost saved, revenue, uptime, delivery time, users)", "kind": "textarea"},
    {"key": "team_management", "section": "B", "label": "Team management (team size, direct reports, hiring)", "kind": "textarea"},
    {"key": "stakeholder_management", "section": "B", "label": "Client and stakeholder management (level and geography)", "kind": "textarea"},
    {"key": "certifications", "section": "B", "label": "Certifications (name and year)", "kind": "textarea"},
    # C. Career aspirations
    {"key": "desired_designation", "section": "C", "label": "Desired next designation", "kind": "text", "placeholder": "Data Analyst", "required": True},
    {"key": "career_goal", "section": "C", "label": "Career goal for the next 1–3 years", "kind": "textarea", "required": True},
    {"key": "track", "section": "C", "label": "Preference", "kind": "select", "options": ["Technical track", "Management track", "Undecided"]},
    {"key": "industries_interest", "section": "C", "label": "Industries of interest", "kind": "text"},
    {"key": "companies_interest", "section": "C", "label": "Companies of interest", "kind": "text"},
    {"key": "open_to_change", "section": "C", "label": "Open to changing technology or domain?", "kind": "select", "options": ["Yes", "No", "Maybe"]},
    {"key": "ai_interest", "section": "C", "label": "Interest in AI and emerging technologies", "kind": "select", "options": ["Low", "Medium", "High"]},
    {"key": "ai_areas", "section": "C", "label": "Which AI or emerging-tech areas?", "kind": "text", "placeholder": "GenAI, data engineering, cloud"},
    {"key": "hours_per_week", "section": "C", "label": "Hours per week you can commit to learning", "kind": "select", "options": HOURS, "required": True},
    {"key": "constraints", "section": "C", "label": "Other constraints (family, location, timing, finances, visa)", "kind": "textarea"},
    # D. Self-assessment
    {"key": "top_tech_skills", "section": "D", "label": "Your three strongest technical skills", "kind": "text"},
    {"key": "top_behavioural", "section": "D", "label": "Your three strongest behavioural strengths", "kind": "text"},
    {"key": "gaps", "section": "D", "label": "Weaknesses or gaps you are aware of", "kind": "textarea"},
    {"key": "biggest_concern", "section": "D", "label": "Your biggest career concern right now", "kind": "textarea", "required": True},
    {"key": "session_goal", "section": "D", "label": "What would make mentoring worthwhile for you?", "kind": "textarea"},
    # E. Links and documents (resume upload sits beside these)
    {"key": "linkedin", "section": "E", "label": "LinkedIn profile URL", "kind": "text", "placeholder": "https://www.linkedin.com/in/…"},
    {"key": "certification_links", "section": "E", "label": "Certificate links (optional)", "kind": "textarea", "placeholder": "One link per line (Credly, Coursera, Google Drive…)"},
    {"key": "appraisal_summary", "section": "E", "label": "Recent appraisal or achievement summary (optional)", "kind": "textarea", "placeholder": "Paste the key points from your last appraisal"},
]
REQUIRED = [q["key"] for q in QUESTIONS if q.get("required")]
LABELS = {q["key"]: q["label"] for q in QUESTIONS}
_SENIOR = ("chief", "cxo", "ceo", "cto", "cio", "coo", "cfo", "chro", "vp", "vice president", "director", "board", "head of")
_MANAGER = ("manager", "lead", "head", "principal", "architect")


def years_of(answers: dict) -> float:
    try:
        return float(str(answers.get("experience_years", "")).strip() or 0)
    except ValueError:
        return 0.0


def detect_tier(answers: dict) -> str:
    years, want = years_of(answers), str(answers.get("desired_designation", "")).lower()
    if years >= 16 or (years >= 12 and any(w in want for w in _SENIOR)):
        return "boardroom"
    if years >= 11 or (years >= 7 and (any(w in want for w in _MANAGER) or answers.get("track") == "Management track")):
        return "lead"
    if years < 2:
        return "launchpad"
    return "accelerate"


def questions_for(tier: str) -> list[dict]:  # same form for every track; the tier shapes the diagnostic and matching
    return QUESTIONS


def missing_required(answers: dict) -> list[str]:
    return [k for k in REQUIRED if not str(answers.get(k) or "").strip()]


def move_title(answers: dict) -> str:
    """Short name for a move: the desired designation, or older moves' free-text target."""
    return (answers.get("desired_designation") or answers.get("target_move") or answers.get("career_goal") or "")[:160]


def labelled_answers(answers: dict) -> list[dict]:
    """Answers in form order with section and label, for briefs, admin and exports."""
    out = [{"section": q["section"], "key": q["key"], "label": q["label"], "value": ", ".join(v) if isinstance((v := answers.get(q["key"])), list) else v}
           for q in QUESTIONS if answers.get(q["key"])]
    extra = [{"section": "-", "key": k, "label": k.replace("_", " ").capitalize(), "value": ", ".join(v) if isinstance(v, list) else v}
             for k, v in answers.items() if k not in LABELS and v]  # answers from the earlier version of the form
    return out + extra


# ---------------------------------------------------------------- defaults (idempotent; never overwrites admin edits)
DEFAULT_FEATURES = [
    ("intake", "Career move intake", False),
    ("diagnostic", "AI diagnostic", False),
    ("match", "Mentor match", True),
    ("session", "Live 1:1 session", True),
    ("plan", "90-day plan", True),
    ("followup", "Follow-up: check-ins, nudges and proof", True),
]
DEFAULT_PLANS = [
    dict(key="single_session", name="Single session", price_inr=1499, duration_days=30, session_credits=1, sort=1,
         description="Talk to one well-matched mentor about your move.",
         includes=["3 best-matched mentors to choose from", "One 45-minute 1:1 video session", "Written notes and next steps"]),
    dict(key="career_move_90", name="90-day Career Move", price_inr=14999, duration_days=90, session_credits=4, sort=2, badge="Most chosen",
         description="A mentor walks with you for the full 90 days.",
         includes=["3 best-matched mentors to choose from", "4 live 1:1 sessions", "90-day plan approved by your mentor", "Weekly check-ins and reminders", "Mentor-verified proof of progress"]),
    dict(key="career_move_90_plus", name="90-day Career Move Plus", price_inr=24999, duration_days=90, session_credits=6, sort=3,
         description="More time with your mentor for bigger moves.",
         includes=["Everything in 90-day Career Move", "6 live 1:1 sessions instead of 4", "Priority mentor matching"]),
]


def ensure_defaults(db: Session) -> None:
    for i, (key, name, paid) in enumerate(DEFAULT_FEATURES):
        db.execute(pg_insert(MentorshipFeature).values(key=key, name=name, paid=paid, sort=i).on_conflict_do_nothing())
    for p in DEFAULT_PLANS:
        db.execute(pg_insert(MentorshipPlan).values(**{"badge": "", "active": True, **p}).on_conflict_do_nothing())
    db.commit()


# ---------------------------------------------------------------- access
def now() -> datetime:
    return datetime.now(timezone.utc)


def feature_paid(db: Session, key: str) -> bool:
    f = db.get(MentorshipFeature, key)
    return True if f is None else f.paid


def active_entitlement(db: Session, user_id: uuid.UUID) -> MentorshipEntitlement | None:
    return db.scalar(
        select(MentorshipEntitlement)
        .where(MentorshipEntitlement.user_id == user_id, MentorshipEntitlement.expires_at > now())
        .order_by(MentorshipEntitlement.expires_at.desc())
    )


def can_use(db: Session, user_id: uuid.UUID, key: str) -> bool:
    return not feature_paid(db, key) or active_entitlement(db, user_id) is not None


def grant(db: Session, user: User, plan: MentorshipPlan, by: str, note: str = "") -> MentorshipEntitlement:
    ent = MentorshipEntitlement(
        user_id=user.id, plan_key=plan.key, sessions_left=plan.session_credits,
        expires_at=now() + timedelta(days=plan.duration_days), granted_by=by, note=note[:300],
    )
    db.add(ent)
    notify(db, user, "unlocked", f"{plan.name} is unlocked", "Pick your mentor and book your first session.", "/mentoring", f"unlock-{secrets.token_hex(4)}")
    return ent


# ---------------------------------------------------------------- notifications
def notify(db: Session, user: User, kind: str, title: str, body: str, link: str, dedupe_key: str, email: bool = True) -> bool:
    """Insert once per dedupe_key; email it when email is switched on. Returns True if new."""
    res = db.execute(
        pg_insert(Notification)
        .values(user_id=user.id, kind=kind, title=title[:160], body=body[:500], link=link, dedupe_key=dedupe_key[:120], read=False, created_at=now())
        .on_conflict_do_nothing(constraint="uq_notification_dedupe")
        .returning(Notification.id)
    )
    created = res.scalar() is not None  # rowcount is unreliable (-1) for ON CONFLICT with psycopg
    if created and email and email_svc.enabled():
        try:
            from app.config import get_settings

            url = get_settings().frontend_origin.rstrip("/") + link
            email_svc.send(user.email, title, f"Hi {user.name.split()[0]},\n\n{body}\n\nOpen CareerOS: {url}\n",
                           f"<p>Hi {user.name.split()[0]},</p><p>{body}</p><p><a href=\"{url}\">Open CareerOS</a></p>")
        except Exception:  # noqa: BLE001 - an email failure must not break the request
            log.warning("nudge email failed for %s", kind)
    return created


# ---------------------------------------------------------------- AI diagnostic
class Strength(BaseModel):
    title: str
    evidence: str


class Gap(BaseModel):
    title: str
    why: str


class Path(BaseModel):
    title: str
    fit: int
    months_to_ready: int
    risk: str
    first_actions: list[str]


class Diagnostic(BaseModel):
    readiness_score: int
    summary: str
    strengths: list[Strength]
    gaps: list[Gap]
    paths: list[Path]
    confidence_note: str

    def trimmed(self) -> "Diagnostic":
        c = lambda s, n: s.strip()[:n]  # noqa: E731
        return Diagnostic(
            readiness_score=max(0, min(100, self.readiness_score)),
            summary=c(self.summary, 600),
            strengths=[Strength(title=c(s.title, 80), evidence=c(s.evidence, 220)) for s in self.strengths if s.title.strip()][:5],
            gaps=[Gap(title=c(g.title, 80), why=c(g.why, 220)) for g in self.gaps if g.title.strip()][:5],
            paths=[
                Path(title=c(p.title, 90), fit=max(0, min(100, p.fit)), months_to_ready=max(1, min(36, p.months_to_ready)),
                     risk=c(p.risk, 200), first_actions=[c(a, 160) for a in p.first_actions if a.strip()][:3])
                for p in self.paths if p.title.strip()
            ][:3],
            confidence_note=c(self.confidence_note, 300),
        )


_S = {"type": "string"}
_I = {"type": "integer"}
DIAG_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["readiness_score", "summary", "strengths", "gaps", "paths", "confidence_note"],
    "properties": {
        "readiness_score": {**_I, "description": "0-100: how ready the person is for the move they described, today."},
        "summary": {**_S, "description": "2-3 plain sentences on where they stand."},
        "strengths": {"type": "array", "description": "3-5 strengths, each tied to something they wrote or their resume.", "items": {
            "type": "object", "additionalProperties": False, "required": ["title", "evidence"],
            "properties": {"title": _S, "evidence": {**_S, "description": "What in their answers/resume shows this."}}}},
        "gaps": {"type": "array", "description": "3-5 most important gaps for this move.", "items": {
            "type": "object", "additionalProperties": False, "required": ["title", "why"],
            "properties": {"title": _S, "why": {**_S, "description": "Why it matters for this move."}}}},
        "paths": {"type": "array", "description": "Exactly 3 realistic paths, best first.", "items": {
            "type": "object", "additionalProperties": False, "required": ["title", "fit", "months_to_ready", "risk", "first_actions"],
            "properties": {
                "title": {**_S, "description": "Short name of the path, e.g. 'Internal move to analytics team'."},
                "fit": {**_I, "description": "0-100 fit with their profile and constraints."},
                "months_to_ready": {**_I, "description": "Rough months until ready to make the move."},
                "risk": {**_S, "description": "The main risk of this path, one sentence."},
                "first_actions": {"type": "array", "items": _S, "description": "3 concrete first actions."}}}},
        "confidence_note": {**_S, "description": "One sentence on what would make this assessment more accurate."},
    },
}
DIAG_SYSTEM = """You are a careful career diagnostician for professionals in India, from freshers to CXOs.
Assess readiness for the specific move the person describes, using only what they wrote and their resume.
Be honest and specific. Tie every strength to evidence they gave. Respect their constraints and available hours.
Never promise jobs, salaries or outcomes and never state salary figures. Plain English, short sentences.
Many people fill in only part of the form. Always give a readiness score, 2-5 strengths, 2-5 gaps and exactly 3 paths,
even from a short profile: base them on what is known (designation, experience, desired role, goal), keep the score
conservative when evidence is thin, and use confidence_note to name the 2-3 missing details that would most improve it.
If a strength has no direct evidence, use their current role or experience as the evidence. Never refuse or ask questions."""


def _profile_text(db: Session, user: User, move: CareerMove) -> str:
    lines = [f"Tier: {TIER_NAMES[move.tier]}"]
    for row in labelled_answers(move.answers):
        lines.append(f"{row['label']}: {row['value']}")
    if user.skills:
        lines.append("Skills on their CareerOS profile: " + ", ".join(user.skills[:25]))
    resume = db.scalar(select(Resume).where(Resume.user_id == user.id))
    if resume and resume.text.strip():
        lines.append("\nResume (excerpt):\n" + resume.text[:6000])
    return "\n".join(lines)


def run_diagnostic(db: Session, user: User, move: CareerMove) -> Diagnostic:
    out = llm.structured(
        db, user.id, system=DIAG_SYSTEM, content=_profile_text(db, user, move),
        tool_name="record_diagnostic", tool_description="Record the career readiness diagnostic.",
        schema=DIAG_SCHEMA, model_cls=Diagnostic, max_tokens=2500,
    ).trimmed()
    if not out.paths:
        raise llm.AIError("The AI couldn't suggest paths from these answers. Add a little more detail to your career goal and try again.")
    return out


# ---------------------------------------------------------------- AI plan draft
class DraftMilestone(BaseModel):
    bucket: int
    title: str
    deliverable: str
    due_day: int


class DraftPlan(BaseModel):
    milestones: list[DraftMilestone]


PLAN_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["milestones"],
    "properties": {"milestones": {"type": "array", "description": "6-10 milestones across the 90 days, 2-4 per bucket, in order.", "items": {
        "type": "object", "additionalProperties": False, "required": ["bucket", "title", "deliverable", "due_day"],
        "properties": {
            "bucket": {**_I, "description": "30, 60 or 90: the phase this milestone belongs to."},
            "title": {**_S, "description": "Short action, e.g. 'Finish SQL case study project'."},
            "deliverable": {**_S, "description": "The proof that shows it's done, e.g. 'GitHub repo + 1-page write-up'."},
            "due_day": {**_I, "description": "Day number 1-90 when it is due; within its bucket."}}}}},
}
PLAN_SYSTEM = """You draft a 30-60-90 day action plan for a mentee, for their mentor to review and edit.
Each milestone must be concrete, achievable in the hours they have, and produce visible proof.
Days 1-30 build foundations, 31-60 build proof, 61-90 go to market (applications, interviews, the move itself).
Use the chosen path, the diagnostic gaps and the mentor's session notes. Plain English."""


def draft_plan(db: Session, mentor_user: User, move: CareerMove) -> list[DraftMilestone]:
    d = move.diagnostic or {}
    path = (d.get("paths") or [{}])[move.chosen_path or 0] if d.get("paths") else {}
    notes = [s.notes for s in db.scalars(select(MentorSession).where(MentorSession.move_id == move.id, MentorSession.status == "completed")) if s.notes]
    content = (
        _profile_text(db, db.get(User, move.user_id), move)
        + f"\n\nChosen path: {path.get('title', 'not chosen')}\nFirst actions suggested: {', '.join(path.get('first_actions', []))}"
        + "\nTop gaps: " + "; ".join(g["title"] for g in d.get("gaps", []))
        + "\nMentor session notes: " + " | ".join(f"Decisions: {n.get('decisions', '')} Next steps: {n.get('next_steps', '')}" for n in notes)
    )
    out = llm.structured(
        db, mentor_user.id, system=PLAN_SYSTEM, content=content, tool_name="record_plan",
        tool_description="Record the draft 90-day plan.", schema=PLAN_SCHEMA, model_cls=DraftPlan, max_tokens=2000,
    )
    clean = []
    for m in out.milestones:
        bucket = 30 if m.bucket <= 30 else 60 if m.bucket <= 60 else 90
        lo = bucket - 29
        clean.append(DraftMilestone(bucket=bucket, title=m.title.strip()[:160], deliverable=m.deliverable.strip()[:300], due_day=max(lo, min(bucket, m.due_day))))
    return sorted([m for m in clean if m.title], key=lambda m: m.due_day)[:12]


# ---------------------------------------------------------------- matching
_WORD = re.compile(r"[a-z][a-z+#.]{1,}")
_STOP = {"and", "the", "for", "with", "role", "move", "from", "into", "want", "company", "team", "work", "job", "my", "to", "in", "at", "a", "an", "of", "get"}


def _words(*texts: str) -> set[str]:
    return {w for t in texts for w in _WORD.findall((t or "").lower()) if w not in _STOP}


def _open_slots(db: Session, mentor_id: int, days: int = 21) -> list[MentorSlot]:
    t = now()
    return list(db.scalars(
        select(MentorSlot).where(MentorSlot.mentor_id == mentor_id, MentorSlot.booked.is_(False),
                                 MentorSlot.starts_at > t + timedelta(hours=12), MentorSlot.starts_at < t + timedelta(days=days))
        .order_by(MentorSlot.starts_at)
    ))


def compute_matches(db: Session, user: User, move: CareerMove, limit: int = 3) -> list[MoveMatch]:
    a, d = move.answers, move.diagnostic or {}
    path = d.get("paths", [{}])[move.chosen_path or 0] if d.get("paths") else {}
    target = _words(move_title(a), a.get("career_goal", ""), a.get("industries_interest", ""), a.get("domain_expertise", ""),
                    path.get("title", ""), a.get("move_type", ""), a.get("mentor_wish", ""))
    skills = {s.lower() for s in user.skills} | _words(a.get("tech_tools", ""), a.get("top_tech_skills", ""), a.get("skills", ""),
                                                      " ".join(g.get("title", "") for g in d.get("gaps", [])))
    lang = a.get("language", "Either")
    scored = []
    for m in db.scalars(select(MentorProfile).where(MentorProfile.status == "active", MentorProfile.user_id != user.id)):
        score, why = 0, []
        if move.tier in m.tiers:
            score += 30
            why.append(f"Mentors {TIER_NAMES[move.tier]} professionals like you")
        elif not m.tiers:
            score += 10
        mt = _words(" ".join(m.transitions), " ".join(m.domains), m.headline, m.current_role)
        overlap = target & mt
        if overlap:
            score += min(35, 12 * len(overlap))
            hit = next((t for t in m.transitions if _words(t) & target), None)
            why.append(f"Has made a similar move: {hit}" if hit else f"Works in {', '.join(sorted(overlap)[:3])}")
        sk = skills & {s.lower() for s in m.skills}
        if sk:
            score += min(20, 5 * len(sk))
            why.append("Strong in " + ", ".join(sorted(sk)[:3]))
        if lang == "Either" or lang in m.languages or not m.languages:
            score += 5
            if lang == "Hindi" and lang in m.languages:
                why.append("Speaks Hindi")
        slots = _open_slots(db, m.id, 14)
        if slots:
            score += 10
            why.append("Free in the next 2 weeks")
        if m.years_exp:
            why.append(f"{m.years_exp} years of experience")
        scored.append((min(99, score), m, why[:4]))
    scored.sort(key=lambda x: (-x[0], x[1].id))
    db.query(MoveMatch).filter(MoveMatch.move_id == move.id).delete()
    out = []
    for rank, (score, m, why) in enumerate(scored[:limit], 1):
        mm = MoveMatch(move_id=move.id, mentor_id=m.id, score=score, reasons=why, rank=rank)
        db.add(mm)
        out.append(mm)
    db.flush()
    return out


def meeting_url_for(m: MentorProfile) -> str:
    return m.meeting_url or f"https://meet.jit.si/CareerOS-{secrets.token_urlsafe(10).replace('-', 'x').replace('_', 'y')}"


# ---------------------------------------------------------------- 90-day progress
def move_day(move: CareerMove) -> int | None:
    if not move.started_at:
        return None
    return max(1, (now() - move.started_at).days + 1)


def current_week(move: CareerMove) -> int | None:
    d = move_day(move)
    return None if d is None else min(13, (d - 1) // 7 + 1)


# ---------------------------------------------------------------- nudges (idempotent; run hourly, acts 09:00-20:59 IST)
IST = timezone(timedelta(hours=5, minutes=30))


def run_nudges(db: Session, force: bool = False) -> int:
    t = now()
    if not force and not (9 <= t.astimezone(IST).hour <= 20):
        return 0
    sent = 0
    # session reminders (both sides), next 24 h
    for s in db.scalars(select(MentorSession).where(MentorSession.status == "booked", MentorSession.starts_at > t, MentorSession.starts_at < t + timedelta(hours=24))):
        when = s.starts_at.astimezone(IST).strftime("%a %d %b, %I:%M %p IST")
        mentee = db.get(User, s.move.user_id)
        sent += notify(db, mentee, "session_soon", "Your mentor session is tomorrow", f"With {s.mentor.user.name} on {when}. Note down what you want to ask.", f"/mentoring/{s.move_id}", f"session-{s.id}-24h")
        sent += notify(db, s.mentor.user, "session_soon", "Mentee session coming up", f"With {mentee.name} on {when}. Read their brief before you join.", "/mentor-portal", f"session-{s.id}-24h-mentor")
    for move in db.scalars(select(CareerMove).where(CareerMove.status == "active")):
        mentee = db.get(User, move.user_id)
        day = move_day(move) or 1
        plan = db.scalar(select(ActionPlan).where(ActionPlan.move_id == move.id))
        for m in (plan.milestones if plan else []):
            if m.done:
                continue
            if 0 <= m.due_day - day <= 2:
                sent += notify(db, mentee, "milestone_due", f"Due soon: {m.title}", f"Due on day {m.due_day}. Add your proof when it's done: {m.deliverable}", f"/mentoring/{move.id}", f"ms-{m.id}-due")
            elif day > m.due_day:
                sent += notify(db, mentee, "milestone_late", f"Overdue: {m.title}", "Finish it or tell your mentor in your next check-in what's blocking you.", f"/mentoring/{move.id}", f"ms-{m.id}-late")
        week = current_week(move) or 1
        has = lambda w: db.scalar(select(CheckIn.id).where(CheckIn.move_id == move.id, CheckIn.week == w)) is not None  # noqa: E731
        if (day - 1) % 7 >= 3 and not has(week):
            sent += notify(db, mentee, "checkin", f"Week {week} check-in", "Three quick questions so your mentor knows how it's going.", f"/mentoring/{move.id}", f"checkin-{move.id}-w{week}")
        if week >= 3 and not has(week - 1) and not has(week - 2) and move.mentor:
            sent += notify(db, move.mentor.user, "missed_checkins", f"{mentee.name} missed 2 check-ins", "A short message from you now often gets them back on track.", "/mentor-portal", f"missed-{move.id}-w{week}")
        if day >= MOVE_DAYS:
            sent += notify(db, mentee, "move_done", "Your 90 days are up", "Review what you achieved with your mentor, then start your next career move.", f"/mentoring/{move.id}", f"done-{move.id}")
    # plans waiting for mentor approval > 48 h
    for plan in db.scalars(select(ActionPlan).where(ActionPlan.status == "draft", ActionPlan.updated_at < t - timedelta(hours=48))):
        move = db.get(CareerMove, plan.move_id)
        if move and move.mentor:
            sent += notify(db, move.mentor.user, "plan_waiting", "A 90-day plan is waiting for you", "Your mentee can't start until you approve their plan.", "/mentor-portal", f"plan-{plan.id}-wait")
    db.commit()
    return sent


def start_nudge_scheduler(every_seconds: int = 3600):
    import threading
    import time

    from sqlalchemy import text

    from app.db import SessionLocal, engine

    def loop():
        while True:
            try:
                with engine.connect() as conn:  # one instance at a time across workers/replicas
                    if conn.execute(text("SELECT pg_try_advisory_lock(724001)")).scalar():
                        try:
                            with SessionLocal() as db:
                                run_nudges(db)
                        finally:
                            conn.execute(text("SELECT pg_advisory_unlock(724001)"))
            except Exception:  # noqa: BLE001
                log.exception("nudges failed")
            time.sleep(every_seconds)

    t = threading.Thread(target=loop, name="mentorship-nudges", daemon=True)
    t.start()
    return t
