from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_name: str = "CareerOS API"
    environment: str = "development"

    database_url: str = "postgresql+psycopg://careeros:careeros@localhost:5432/careeros"

    @field_validator("database_url")
    @classmethod
    def use_psycopg_driver(cls, v: str) -> str:
        # Hosts (Neon, Render, Supabase) hand out postgres:// or postgresql:// URLs.
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v

    jwt_secret: str = "change-me-in-production-please-use-a-long-random-string"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 15
    refresh_token_days: int = 30

    cookie_secure: bool = False  # set True behind HTTPS
    cookie_domain: str | None = None

    frontend_origin: str = "http://localhost:3000"

    # Shared secret the Next.js proxy sends as X-CareerOS-Proxy. When set, the API
    # rejects requests without it (so the public API URL can't be used directly) and
    # trusts X-Forwarded-For for the client IP. Leave empty in local development.
    proxy_secret: str = ""

    # Email (Resend) for password-reset codes. Empty = reset by email is off.
    resend_api_key: str = ""
    email_from: str = "CareerOS <no-reply@careeros.app>"

    # Google sign-in. Redirect URI to register in Google Cloud:
    #   {FRONTEND_ORIGIN}/api/auth/google/callback
    google_client_id: str = ""
    google_client_secret: str = ""

    # Rate limits (slowapi syntax)
    auth_rate_limit: str = "10/minute"

    # Optional external job sources (Phase 2+). Empty = offline seed data only.
    adzuna_app_id: str = ""
    adzuna_app_key: str = ""
    # Background daily refresh of real jobs. Tests turn it off.
    job_refresh_enabled: bool = True

    # AI (Phase 2+)
    # Comma-separated emails that can open the admin console (mentorship approvals, prices, mentors).
    admin_emails: str = ""
    # Daily mentorship nudges (milestones due, missed check-ins). Tests turn it off.
    nudges_enabled: bool = True

    anthropic_api_key: str = ""
    # Fast, cheap model for extraction (resume analysis); stronger model for the coach chat.
    anthropic_model_fast: str = "claude-haiku-5-5"
    anthropic_model_chat: str = "claude-sonnet-5-5"
    # Per-user cap on AI calls per day (UTC), to keep costs predictable.
    ai_daily_limit: int = 40


@lru_cache
def get_settings() -> Settings:
    return Settings()


def is_admin_email(email: str) -> bool:
    admins = {e.strip().lower() for e in get_settings().admin_emails.split(",") if e.strip()}
    return email.lower() in admins
