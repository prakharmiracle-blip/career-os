import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update

from app.db import SessionLocal
from app.models import Company
from tests.test_ai import fake_ai  # noqa: F401  (fixture)

GOOD = {
    "role": "Data Analyst", "interviewed_on": "2026-09", "rounds": ["Online SQL test", "Case study", " ", "HR"],
    "questions": ["Find the second-highest salary in SQL", "Explain a dashboard you built"],
    "difficulty": 3, "rating": 4, "outcome": "offer", "tips": "Practise window functions.",
}


def _signup(client):
    client.post("/api/auth/signup", json={"name": "Asha Rao", "email": f"a{uuid.uuid4().hex[:8]}@example.com", "password": "secret123", "role_type": "fresher"})


def _company_id(name="Google"):
    with SessionLocal() as db:
        return db.scalar(select(Company.id).where(Company.name == name))


def test_requires_login(client):
    client.cookies.clear()
    assert client.get("/api/companies").status_code == 401


def test_directory_lists_companies_with_jobs_and_filters(client):
    _signup(client)
    rows = client.get("/api/companies").json()
    assert rows and all(r["open_jobs"] > 0 for r in rows)
    assert [r["open_jobs"] for r in rows] == sorted((r["open_jobs"] for r in rows), reverse=True)
    assert [r["name"] for r in client.get("/api/companies", params={"q": "goo"}).json()] == ["Google"]
    inds = client.get("/api/companies/industries").json()
    assert "Fintech" in inds
    assert all(r["industry"] == "Fintech" for r in client.get("/api/companies", params={"industry": "Fintech"}).json())


def test_detail_aggregates_listings_and_flags_sample_data(client):
    _signup(client)
    d = client.get(f"/api/companies/{_company_id()}").json()
    assert d["company"]["name"] == "Google" and d["open_jobs"] > 0
    assert d["sample_data"] is True  # only sample listings exist in the beta
    s = d["salaries"][0]
    assert s["min_lpa"] <= s["median_mid_lpa"] <= s["max_lpa"] and s["listings"] >= 1
    assert len(d["hiring_by_week"]) == 8
    assert sum(w["postings"] for w in d["hiring_by_week"]) <= d["open_jobs"]
    assert d["experience_summary"]["count"] == 0 and d["experience_summary"]["avg_difficulty"] is None
    jobs = client.get(f"/api/companies/{_company_id()}/jobs").json()
    assert jobs and all(j["company"]["name"] == "Google" for j in jobs)
    assert client.get("/api/companies/999999").status_code == 404


def test_share_list_and_delete_experience(client):
    _signup(client)
    cid = _company_id("Flipkart")
    r = client.post(f"/api/companies/{cid}/experiences", json=GOOD)
    assert r.status_code == 201 and r.json()["rounds"] == ["Online SQL test", "Case study", "HR"] and r.json()["mine"]
    assert client.post(f"/api/companies/{cid}/experiences", json=GOOD).status_code == 409  # duplicate

    summary = client.get(f"/api/companies/{cid}").json()["experience_summary"]
    assert summary["count"] == 1 and summary["avg_difficulty"] == 3 and summary["outcomes"]["offer"] == 1

    eid = r.json()["id"]
    client.cookies.clear()
    _signup(client)
    other = client.get(f"/api/companies/{cid}/experiences").json()
    assert other[0]["id"] == eid and other[0]["mine"] is False and "user_id" not in other[0]  # anonymous
    assert client.delete(f"/api/companies/{cid}/experiences/{eid}").status_code == 404  # not theirs
    assert len(client.get(f"/api/companies/{cid}/experiences", params={"role": "analyst"}).json()) == 1
    assert client.get(f"/api/companies/{cid}/experiences", params={"role": "designer"}).json() == []


def test_experience_validation(client):
    _signup(client)
    cid = _company_id("Zoho")
    future = (datetime.now(timezone.utc) + timedelta(days=40)).strftime("%Y-%m")
    for bad in ({"interviewed_on": future}, {"interviewed_on": "2026-13"}, {"difficulty": 6}, {"outcome": "ghosted"}, {"role": "x"}):
        assert client.post(f"/api/companies/{cid}/experiences", json={**GOOD, **bad}).status_code == 422, bad


def test_daily_share_limit(client):
    _signup(client)
    cid = _company_id("Swiggy")
    for m in range(1, 6):
        assert client.post(f"/api/companies/{cid}/experiences", json={**GOOD, "interviewed_on": f"2026-0{m}"}).status_code == 201
    r = client.post(f"/api/companies/{cid}/experiences", json={**GOOD, "interviewed_on": "2026-06"})
    assert r.status_code == 429


def test_overview_without_ai_is_none(client):
    _signup(client)
    body = client.get(f"/api/companies/{_company_id()}/overview").json()
    assert body == {"overview": None, "generated_at": None, "ai_enabled": False}


def test_overview_with_ai_is_cached(client, fake_ai):  # noqa: F811
    _signup(client)
    cid = _company_id("Infosys")
    fake_ai.tool_input = {"known": True, "summary": "Indian IT services company.", "known_for": ["IT services", " "],
                          "common_roles": ["Software Engineer"], "interview_tips": ["Revise aptitude basics"]}
    first = client.get(f"/api/companies/{cid}/overview").json()
    assert first["overview"]["summary"] == "Indian IT services company." and first["overview"]["known_for"] == ["IT services"]
    assert first["generated_at"]
    client.get(f"/api/companies/{cid}/overview")
    assert len(fake_ai.calls) == 1  # served from cache
    assert "Do not state salaries" in fake_ai.calls[0]["system"]

    with SessionLocal() as db:  # older than 30 days: regenerated
        db.execute(update(Company).where(Company.id == cid).values(ai_overview_at=datetime.now(timezone.utc) - timedelta(days=31)))
        db.commit()
    client.get(f"/api/companies/{cid}/overview")
    assert len(fake_ai.calls) == 2
