"""Company Insights: built only from data CareerOS has.

- Salaries and hiring activity: aggregated from job listings on CareerOS (sample listings
  during the beta, flagged as such).
- Interview experiences: shared by CareerOS users, shown without names.
- Overview: AI summary of public facts, labelled and dated.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import Company, InterviewExperience, InterviewOutcome, Job, User
from app.ratelimit import limiter
from app.routers.jobs import _decorate
from app.schemas import JobOut
from app.services import llm
from app.services.company_ai import get_overview

router = APIRouter(prefix="/api/companies", tags=["companies"])

WEEKS = 8
MIN_SALARY_SAMPLES = 1


class CompanyCard(BaseModel):
    id: int
    name: str
    industry: str
    brand_color: str
    open_jobs: int
    experiences: int
    avg_difficulty: float | None


class ExperienceIn(BaseModel):
    role: str = Field(min_length=2, max_length=120)
    interviewed_on: str = Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])$")
    rounds: list[str] = Field(default_factory=list, max_length=8)
    questions: list[str] = Field(default_factory=list, max_length=12)
    difficulty: int = Field(ge=1, le=5)
    rating: int = Field(ge=1, le=5)
    outcome: InterviewOutcome
    tips: str = Field(default="", max_length=1500)

    @field_validator("rounds", "questions")
    @classmethod
    def clean(cls, v: list[str]) -> list[str]:
        return [x.strip()[:300] for x in v if x.strip()]

    @field_validator("interviewed_on")
    @classmethod
    def not_future(cls, v: str) -> str:
        if v > datetime.now(timezone.utc).strftime("%Y-%m"):
            raise ValueError("The interview date can't be in the future")
        if v < "2015-01":
            raise ValueError("Share interviews from 2015 onwards")
        return v


class ExperienceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    role: str
    interviewed_on: str
    rounds: list[str]
    questions: list[str]
    difficulty: int
    rating: int
    outcome: InterviewOutcome
    tips: str
    created_at: datetime
    mine: bool = False


def _company(db: Session, cid: int) -> Company:
    c = db.get(Company, cid)
    if not c:
        raise HTTPException(404, "Company not found")
    return c


@router.get("", response_model=list[CompanyCard])
def list_companies(
    q: str = Query("", max_length=80),
    industry: str = Query("", max_length=80),
    sort: Literal["jobs", "name", "experiences"] = "jobs",
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    jobs_sq = (
        select(Job.company_id, func.count(Job.id).label("n")).where(Job.active.is_(True)).group_by(Job.company_id).subquery()
    )
    exp_sq = (
        select(InterviewExperience.company_id, func.count(InterviewExperience.id).label("n"), func.avg(InterviewExperience.difficulty).label("d"))
        .group_by(InterviewExperience.company_id)
        .subquery()
    )
    stmt = (
        select(Company, func.coalesce(jobs_sq.c.n, 0), func.coalesce(exp_sq.c.n, 0), exp_sq.c.d)
        .outerjoin(jobs_sq, jobs_sq.c.company_id == Company.id)
        .outerjoin(exp_sq, exp_sq.c.company_id == Company.id)
        .where(or_(jobs_sq.c.n > 0, exp_sq.c.n > 0))  # only companies with something to show
    )
    if q:
        stmt = stmt.where(Company.name.ilike(f"%{q.strip()}%"))
    if industry:
        stmt = stmt.where(Company.industry == industry)
    order = {"jobs": [func.coalesce(jobs_sq.c.n, 0).desc()], "experiences": [func.coalesce(exp_sq.c.n, 0).desc()], "name": []}[sort]
    stmt = stmt.order_by(*order, Company.name).limit(200)
    return [
        CompanyCard(id=c.id, name=c.name, industry=c.industry, brand_color=c.brand_color, open_jobs=n, experiences=e,
                    avg_difficulty=round(float(d), 1) if d is not None else None)
        for c, n, e, d in db.execute(stmt).all()
    ]


@router.get("/industries", response_model=list[str])
def industries(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return [i for i in db.scalars(select(Company.industry).distinct().order_by(Company.industry)) if i]


@router.get("/{cid}")
def company_detail(cid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = _company(db, cid)
    jobs = list(db.scalars(select(Job).where(Job.company_id == c.id, Job.active.is_(True))))
    sample = bool(jobs) and all(j.source == "seed" for j in jobs)

    by_role: dict[str, list[Job]] = defaultdict(list)
    for j in jobs:
        if j.salary_min_lpa is not None and j.salary_max_lpa is not None:
            by_role[j.title.replace(" Intern", "")].append(j)
    salaries = sorted(
        (
            {
                "role": role,
                "listings": len(js),
                "min_lpa": min(j.salary_min_lpa for j in js),
                "max_lpa": max(j.salary_max_lpa for j in js),
                "median_mid_lpa": round(median((j.salary_min_lpa + j.salary_max_lpa) / 2 for j in js), 1),
            }
            for role, js in by_role.items()
            if len(js) >= MIN_SALARY_SAMPLES
        ),
        key=lambda r: (-r["listings"], r["role"]),
    )[:8]

    now = datetime.now(timezone.utc)
    start = (now - timedelta(weeks=WEEKS - 1)).replace(hour=0, minute=0, second=0, microsecond=0)
    start -= timedelta(days=start.weekday())  # Monday
    weeks = [{"week_start": (start + timedelta(weeks=i)).date().isoformat(), "postings": 0} for i in range(WEEKS)]
    for j in jobs:
        idx = (j.posted_at - start).days // 7
        if 0 <= idx < WEEKS:
            weeks[idx]["postings"] += 1

    exps = list(db.scalars(select(InterviewExperience).where(InterviewExperience.company_id == c.id)))
    outcomes = {o.value: sum(e.outcome == o for e in exps) for o in InterviewOutcome}
    return {
        "company": {"id": c.id, "name": c.name, "industry": c.industry, "brand_color": c.brand_color, "about": c.about},
        "open_jobs": len(jobs),
        "sample_data": sample,
        "work_modes": {m: sum(j.work_mode == m for j in jobs) for m in ("On-site", "Hybrid", "Remote") if any(j.work_mode == m for j in jobs)},
        "top_skills": [s for s, _ in sorted(_count_skills(jobs).items(), key=lambda x: -x[1])[:10]],
        "salaries": salaries,
        "hiring_by_week": weeks,
        "experience_summary": {
            "count": len(exps),
            "avg_difficulty": round(sum(e.difficulty for e in exps) / len(exps), 1) if exps else None,
            "avg_rating": round(sum(e.rating for e in exps) / len(exps), 1) if exps else None,
            "outcomes": outcomes,
        },
        "ai_enabled": llm.enabled(),
    }


def _count_skills(jobs: list[Job]) -> dict[str, int]:
    out: dict[str, int] = defaultdict(int)
    for j in jobs:
        for s in j.skills or []:
            out[s] += 1
    return out


@router.get("/{cid}/jobs", response_model=list[JobOut])
def company_jobs(cid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = _company(db, cid)
    jobs = list(db.scalars(select(Job).where(Job.company_id == c.id, Job.active.is_(True)).order_by(Job.posted_at.desc()).limit(30)))
    return _decorate(jobs, user, db)


@router.get("/{cid}/overview")
@limiter.limit("20/minute")
def overview(request: Request, cid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    c = _company(db, cid)
    try:
        ov, at = get_overview(db, user.id, c)
    except llm.AIQuotaExceeded as e:
        raise HTTPException(429, str(e)) from e
    except llm.AIError as e:
        raise HTTPException(502, str(e)) from e
    return {"overview": ov.model_dump() if ov else None, "generated_at": at, "ai_enabled": llm.enabled()}


@router.get("/{cid}/experiences", response_model=list[ExperienceOut])
def experiences(
    cid: int,
    role: str = Query("", max_length=120),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _company(db, cid)
    stmt = select(InterviewExperience).where(InterviewExperience.company_id == cid)
    if role:
        stmt = stmt.where(InterviewExperience.role.ilike(f"%{role.strip()}%"))
    out = []
    for e in db.scalars(stmt.order_by(InterviewExperience.created_at.desc()).limit(100)):
        item = ExperienceOut.model_validate(e)
        item.mine = e.user_id == user.id
        out.append(item)
    return out


@router.post("/{cid}/experiences", response_model=ExperienceOut, status_code=201)
@limiter.limit("10/minute")
def share_experience(request: Request, cid: int, body: ExperienceIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _company(db, cid)
    day_ago = datetime.now(timezone.utc) - timedelta(days=1)
    recent = db.scalar(select(func.count(InterviewExperience.id)).where(InterviewExperience.user_id == user.id, InterviewExperience.created_at > day_ago))
    if recent >= 5:
        raise HTTPException(429, "You can share up to 5 experiences a day.")
    dup = db.scalar(
        select(InterviewExperience).where(
            InterviewExperience.user_id == user.id, InterviewExperience.company_id == cid,
            func.lower(InterviewExperience.role) == body.role.strip().lower(), InterviewExperience.interviewed_on == body.interviewed_on,
        )
    )
    if dup:
        raise HTTPException(409, "You've already shared this interview. Delete it first to post a new version.")
    e = InterviewExperience(company_id=cid, user_id=user.id, **{**body.model_dump(), "role": body.role.strip(), "tips": body.tips.strip()})
    db.add(e)
    db.commit()
    db.refresh(e)
    out = ExperienceOut.model_validate(e)
    out.mine = True
    return out


@router.delete("/{cid}/experiences/{eid}", status_code=204)
def delete_experience(cid: int, eid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    e = db.get(InterviewExperience, eid)
    if not e or e.company_id != cid or e.user_id != user.id:
        raise HTTPException(404, "Experience not found")
    db.delete(e)
    db.commit()
