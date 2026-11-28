"""AI company overview: well-established public facts only, cached for 30 days."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.models import Company
from app.services import llm

CACHE_DAYS = 30


class CompanyOverview(BaseModel):
    known: bool
    summary: str
    known_for: list[str]
    common_roles: list[str]
    interview_tips: list[str]

    def trimmed(self) -> "CompanyOverview":
        clip = lambda xs, n, m: [x.strip()[:m] for x in xs if x.strip()][:n]  # noqa: E731
        return CompanyOverview(
            known=self.known,
            summary=self.summary.strip()[:700],
            known_for=clip(self.known_for, 4, 160),
            common_roles=clip(self.common_roles, 6, 60),
            interview_tips=clip(self.interview_tips, 4, 220),
        )


_STR_LIST = {"type": "array", "items": {"type": "string"}}
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["known", "summary", "known_for", "common_roles", "interview_tips"],
    "properties": {
        "known": {"type": "boolean", "description": "False if you don't have reliable knowledge of this specific company"},
        "summary": {"type": "string", "description": "2-3 sentences: what the company does and its presence in India. Empty if known is false."},
        "known_for": {**_STR_LIST, "description": "Up to 4 widely reported, stable facts (products, scale, focus areas)."},
        "common_roles": {**_STR_LIST, "description": "Up to 6 tech/business roles it commonly hires for in India."},
        "interview_tips": {**_STR_LIST, "description": "Up to 4 practical prep tips for interviewing there, based on widely shared public information."},
    },
}

SYSTEM = """You write short, factual company overviews for Indian job seekers.
Use only well-established public knowledge. Do not state salaries, ratings, employee counts,
revenue figures, office addresses, current openings, or anything that changes often.
Do not describe culture as fact unless it is widely documented; prefer neutral wording.
If you are not confident you know this specific company, set known=false and leave the other fields empty.
Plain English, short sentences."""


def get_overview(db: Session, user_id: uuid.UUID, company: Company, refresh: bool = False) -> tuple[CompanyOverview | None, datetime | None]:
    fresh = company.ai_overview_at and company.ai_overview_at > datetime.now(timezone.utc) - timedelta(days=CACHE_DAYS)
    if company.ai_overview and fresh and not refresh:
        return CompanyOverview.model_validate(company.ai_overview), company.ai_overview_at
    if not llm.enabled():
        if company.ai_overview:  # stale but better than nothing; the UI shows its date
            return CompanyOverview.model_validate(company.ai_overview), company.ai_overview_at
        return None, None
    hint = f" (industry: {company.industry})" if company.industry else ""
    out = llm.structured(
        db, user_id, system=SYSTEM, content=f"Company: {company.name}{hint}. Country focus: India.",
        tool_name="record_company_overview", tool_description="Record the company overview.",
        schema=SCHEMA, model_cls=CompanyOverview, max_tokens=900,
    ).trimmed()
    company.ai_overview, company.ai_overview_at = out.model_dump(), datetime.now(timezone.utc)
    db.commit()
    return out, company.ai_overview_at
