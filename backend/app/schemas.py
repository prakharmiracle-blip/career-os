import re
import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import ApplicationStatus, Plan, RoleType


# ---------- Auth ----------
def normalize_phone(v: str | None) -> str | None:
    """Indian 10-digit mobiles become +91XXXXXXXXXX; other numbers need a + and country code."""
    if v is None:
        return None
    raw = v.strip()
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if not raw.startswith("+") and len(digits) == 12 and digits.startswith("91"):
        digits, raw = digits[2:], digits[2:]
    if not raw.startswith("+"):
        digits = digits[1:] if len(digits) == 11 and digits.startswith("0") else digits
        if len(digits) == 10 and digits[0] in "6789":
            return "+91" + digits
        raise ValueError("Enter a valid 10-digit mobile number")
    if raw.startswith("+91"):
        if len(digits) == 12 and digits[2] in "6789":
            return "+" + digits
        raise ValueError("Enter a valid 10-digit mobile number")
    if 8 <= len(digits) <= 15:
        return "+" + digits
    raise ValueError("Enter a valid mobile number with country code")


class SignupIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role_type: RoleType
    phone: str | None = Field(default=None, max_length=24)
    contact_ok: bool = False

    @field_validator("phone")
    @classmethod
    def phone_ok(cls, v: str | None) -> str | None:
        return normalize_phone(v)

    @field_validator("password")
    @classmethod
    def strong_enough(cls, v: str) -> str:
        if not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
            raise ValueError("Password must contain at least one letter and one number")
        return v

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Name is too short")
        return v


def _strong(v: str) -> str:
    if not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
        raise ValueError("Password must contain at least one letter and one number")
    return v


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    email: EmailStr
    code: str = Field(pattern=r"^\d{6}$")
    password: str = Field(min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def strong_enough(cls, v: str) -> str:
        return _strong(v)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember: bool = True


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: str
    role_type: RoleType
    plan: Plan
    headline: str | None
    target_role: str | None
    location: str | None
    skills: list[str]
    onboarded: bool
    is_admin: bool = False
    phone: str | None = None
    contact_ok: bool = False


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    role_type: RoleType | None = None
    headline: str | None = Field(default=None, max_length=120)
    target_role: str | None = Field(default=None, max_length=120)
    location: str | None = Field(default=None, max_length=120)
    skills: list[str] | None = Field(default=None, max_length=50)
    onboarded: bool | None = None
    phone: str | None = Field(default=None, max_length=24)
    contact_ok: bool | None = None

    @field_validator("phone")
    @classmethod
    def phone_ok(cls, v: str | None) -> str | None:
        return normalize_phone(v)


# ---------- Jobs ----------
class CompanyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    industry: str
    brand_color: str


class MatchOut(BaseModel):
    score: int  # 0-100
    matched_skills: list[str]
    missing_skills: list[str]
    reasons: list[str]


class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    company: CompanyOut
    location: str
    work_mode: str
    job_type: str
    salary_min_lpa: int | None
    salary_max_lpa: int | None
    salary_estimated: bool = False
    exp_min: int | None
    exp_max: int | None
    skills: list[str]
    posted_at: datetime
    source: str
    apply_url: str | None = None
    active: bool = True
    saved: bool = False
    applied: bool = False
    match: MatchOut | None = None


class JobDetailOut(JobOut):
    description: str
    responsibilities: list[str]


class JobPage(BaseModel):
    items: list[JobOut]
    total: int
    next_cursor: int | None


SortKey = Literal["relevance", "date", "salary"]


# ---------- Applications ----------
class ApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: ApplicationStatus
    notes: str
    applied_at: datetime
    updated_at: datetime
    job: JobOut


class ApplicationCreate(BaseModel):
    job_id: int


class ApplicationUpdate(BaseModel):
    status: ApplicationStatus | None = None
    notes: str | None = Field(default=None, max_length=5000)


# ---------- Dashboard ----------
class OverviewOut(BaseModel):
    days: int
    applied: int
    interviews: int
    offers: int
    saved: int


class ActivityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    kind: str
    title: str
    subtitle: str
    starts_at: datetime


# ---------- Waitlist ----------
class WaitlistIn(BaseModel):
    email: EmailStr | None = None  # optional when logged in
    plan: Literal["premium", "prime"]
    source: str = Field(default="app", max_length=40)


class WaitlistOut(BaseModel):
    ok: bool
    already_joined: bool
    plan: str


# ---------- Resume ----------
class ResumeOut(BaseModel):
    filename: str
    detected_skills: list[str]
    added_skills: list[str]
    word_count: int
    uploaded_at: datetime
    user: UserOut
    analysis: dict | None = None
    ai_enabled: bool = False
    ai_note: str | None = None


class ResumeSummary(BaseModel):
    filename: str
    detected_skills: list[str]
    uploaded_at: datetime
    analysis: dict | None
