import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update

from app.db import SessionLocal
from app.models import CareerMove, MentorSession, MentorSlot, Notification
from app.services import mentorship as ms
from tests.test_ai import fake_ai  # noqa: F401  (fixture)

DIAG = {
    "readiness_score": 140, "summary": "Strong testing background; analytics skills partly there.",
    "strengths": [{"title": "SQL", "evidence": "Writes SQL for test data daily"}, {"title": " ", "evidence": "x"}],
    "gaps": [{"title": "Portfolio", "why": "No analytics projects to show"}],
    "paths": [
        {"title": "Internal move to analytics", "fit": 82, "months_to_ready": 4, "risk": "Few openings", "first_actions": ["Talk to analytics lead", "Build a dashboard", "Learn Power BI", "extra"]},
        {"title": "Data analyst at a product company", "fit": 70, "months_to_ready": 6, "risk": "Competitive", "first_actions": ["a"]},
        {"title": "QA analytics hybrid", "fit": 60, "months_to_ready": 2, "risk": "Narrow", "first_actions": ["b"]},
        {"title": "fourth", "fit": 1, "months_to_ready": 1, "risk": "", "first_actions": []},
    ],
    "confidence_note": "A resume would sharpen this.",
}
PLAN = {"milestones": [
    {"bucket": 30, "title": "Finish SQL case study", "deliverable": "GitHub repo", "due_day": 20},
    {"bucket": 60, "title": "Publish Power BI dashboard", "deliverable": "Public link", "due_day": 99},
    {"bucket": 90, "title": "Apply to 15 analyst roles", "deliverable": "Tracker", "due_day": 85},
]}
ANSWERS = {
    "resume_headline": "QA Engineer | 4 yrs | SQL, Selenium | moving to Data Analytics", "designation": "Senior QA Engineer",
    "experience_years": "4.5", "location": "Pune", "company": "Acme IT", "current_ctc": "8 LPA", "notice_period": "60 days",
    "company_type": ["Product", "GCC"], "tech_tools": "SQL, Excel, Python, Selenium", "desired_designation": "Data Analyst",
    "career_goal": "Move into a data analyst role at a product company and grow into analytics lead",
    "hours_per_week": "5–8", "biggest_concern": "No analytics portfolio to show", "track": "Technical track",
}


def _signup(client, email=None, name="Asha Rao"):
    email = email or f"a{uuid.uuid4().hex[:8]}@example.com"
    r = client.post("/api/auth/signup", json={"name": name, "email": email, "password": "secret123", "role_type": "experienced"})
    assert r.status_code in (200, 201), r.text
    return email


def _login(client, email, password="secret123"):
    client.cookies.clear()
    assert client.post("/api/auth/login", json={"email": email, "password": password}).status_code == 200


def _diagnosed_move(client, fake_ai):  # noqa: F811
    mid = client.post("/api/mentorship/moves").json()["id"]
    r = client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": ANSWERS})
    assert r.status_code == 200 and r.json() == {"tier": "accelerate", "missing": []}, r.text
    fake_ai.tool_input = DIAG
    r = client.post(f"/api/mentorship/moves/{mid}/diagnostic")
    assert r.status_code == 200, r.text
    return mid, r.json()["diagnostic"]


def test_tier_detection_and_questions():
    assert ms.detect_tier({"experience_years": "0"}) == "launchpad"
    assert ms.detect_tier({"experience_years": "4.5"}) == "accelerate"
    assert ms.detect_tier({"experience_years": "8", "desired_designation": "Engineering Manager"}) == "lead"
    assert ms.detect_tier({"experience_years": "13"}) == "lead"
    assert ms.detect_tier({"experience_years": "14", "desired_designation": "VP Engineering"}) == "boardroom"
    assert ms.detect_tier({"experience_years": "18"}) == "boardroom"
    assert ms.REQUIRED == ["resume_headline", "designation", "experience_years", "location", "desired_designation", "career_goal", "hours_per_week", "biggest_concern"]
    assert {q["section"] for q in ms.QUESTIONS} == set("ABCDE")
    rows = ms.labelled_answers({**ANSWERS, "target_move": "old form answer"})
    assert rows[0]["label"] == "Your resume headline" and rows[-1]["label"] == "Target move"


def test_intake_validation_and_one_open_move(client):
    _signup(client)
    mid = client.post("/api/mentorship/moves").json()["id"]
    assert client.post("/api/mentorship/moves").status_code == 409
    assert client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": {"nope": "x"}}).status_code == 422
    assert client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": {"experience_years": "four"}}).status_code == 422
    assert client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": {"experience_years": "99"}}).status_code == 422
    assert client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": {"company_type": ["Fly to Mars"]}}).status_code == 422
    assert client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": {"linkedin": "linkedin.com/in/x"}}).status_code == 422
    r = client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": {"designation": "QA", "experience_years": "4.50"}})
    assert "career_goal" in r.json()["missing"] and "designation" not in r.json()["missing"]
    assert client.get(f"/api/mentorship/moves/{mid}").json()["answers"]["experience_years"] == "4.5"
    assert client.post(f"/api/mentorship/moves/{mid}/diagnostic").status_code == 422  # required answers missing
    client.cookies.clear()
    _signup(client)
    assert client.get(f"/api/mentorship/moves/{mid}").status_code == 404  # someone else's move


def test_diagnostic_free_once_a_month_and_without_ai(client, fake_ai):  # noqa: F811
    _signup(client)
    mid, d = _diagnosed_move(client, fake_ai)
    assert d["readiness_score"] == 100 and len(d["paths"]) == 3 and len(d["strengths"]) == 1
    assert len(d["paths"][0]["first_actions"]) == 3
    assert "Never promise jobs" in fake_ai.calls[-1]["system"]
    r = client.post(f"/api/mentorship/moves/{mid}/diagnostic")
    assert r.status_code == 429 and "next one" in r.json()["detail"]
    assert client.post(f"/api/mentorship/moves/{mid}/path", json={"index": 1}).json()["chosen_path"] == 1


def test_no_ai_gives_503(client):
    _signup(client)
    mid = client.post("/api/mentorship/moves").json()["id"]
    client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": ANSWERS})
    assert client.post(f"/api/mentorship/moves/{mid}/diagnostic").status_code == 503


def test_locked_preview_then_unlock_by_admin(client, fake_ai):  # noqa: F811
    email = _signup(client)
    mid, _ = _diagnosed_move(client, fake_ai)
    r = client.get(f"/api/mentorship/moves/{mid}/matches").json()
    assert r["locked"] and len(r["matches"]) == 3 and "mentor" not in r["matches"][0]  # no names while locked
    assert client.post(f"/api/mentorship/moves/{mid}/mentor", json={"mentor_id": 1}).status_code == 402
    plans = client.get("/api/mentorship/plans").json()
    assert [p["key"] for p in plans] == ["single_session", "career_move_90", "career_move_90_plus"]
    r = client.post("/api/mentorship/access-requests", json={"plan_key": "career_move_90", "move_id": mid, "phone": "+91 98765 43210"})
    assert r.status_code == 201
    assert client.post("/api/mentorship/access-requests", json={"plan_key": "single_session"}).status_code == 409
    assert client.get("/api/admin/mentorship/requests").status_code == 403  # not an admin

    _signup(client, "boss@example.com", "Boss")
    reqs = client.get("/api/admin/mentorship/requests").json()
    rid = next(x["id"] for x in reqs if x["email"] == email)
    assert client.post(f"/api/admin/mentorship/requests/{rid}", json={"approve": True}).json()["status"] == "approved"
    assert client.post(f"/api/admin/mentorship/requests/{rid}", json={"approve": True}).status_code == 409

    _login(client, email)
    ov = client.get("/api/mentorship/overview").json()
    assert ov["access"]["sessions_left"] == 4 and ov["pending_request"] is None and ov["unread"] >= 1
    r = client.get(f"/api/mentorship/moves/{mid}/matches").json()
    assert not r["locked"] and r["matches"][0]["mentor"]["name"] and r["matches"][0]["mentor"]["next_slots"]
    assert r["matches"][0]["score"] >= r["matches"][-1]["score"]
    assert any("QA Engineer → Data Analyst" in x for x in r["matches"][0]["reasons"])  # the analytics mentor ranks first


def _unlocked_with_mentor(client, fake_ai, plan_key="career_move_90"):  # noqa: F811
    email = _signup(client)
    mid, _ = _diagnosed_move(client, fake_ai)
    from app.models import MentorshipPlan, User

    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.email == email))
        ms.grant(db, u, db.get(MentorshipPlan, plan_key), "test")
        db.commit()
    _login(client, email)
    top = client.get(f"/api/mentorship/moves/{mid}/matches").json()["matches"][0]
    assert client.post(f"/api/mentorship/moves/{mid}/mentor", json={"mentor_id": top["mentor"]["id"]}).status_code == 200
    return email, mid, top["mentor"]


def test_full_journey_session_plan_followup(client, fake_ai):  # noqa: F811
    email, mid, mentor = _unlocked_with_mentor(client, fake_ai)
    slot = mentor["next_slots"][0]
    r = client.post(f"/api/mentorship/moves/{mid}/sessions", json={"slot_id": slot["id"], "goals": "Which tools first?"})
    assert r.status_code == 201, r.text
    sid = r.json()["id"]
    assert r.json()["meeting_url"].startswith("https://meet.jit.si/CareerOS-")
    assert client.post(f"/api/mentorship/moves/{mid}/sessions", json={"slot_id": mentor["next_slots"][1]["id"]}).status_code == 409  # one at a time
    assert client.get("/api/mentorship/overview").json()["access"]["sessions_left"] == 3

    # mentor side: brief, then close the session (move it into the past first)
    mentor_email = f"mentor{_mentor_index(mentor['name'])}@careeros.app"
    _login(client, mentor_email, "Demo@1234")
    brief = next(s for s in client.get("/api/mentor-portal/sessions").json() if s["id"] == sid)["brief"]
    assert brief["title"] == "Data Analyst" and brief["answers"][0]["label"] == "Your resume headline" and brief["chosen_path"] is None and brief["gaps"]
    r = client.put(f"/api/mentor-portal/moves/{mid}/notes", json={"assessment": "Strong SQL", "direction": "Internal analytics move first"})
    assert r.json()["direction"] == "Internal analytics move first"
    assert client.post(f"/api/mentor-portal/sessions/{sid}/complete", json={"outcome": "completed", "decisions": "x", "next_steps": "y"}).status_code == 409  # not started
    with SessionLocal() as db:
        db.execute(update(MentorSession).where(MentorSession.id == sid).values(starts_at=datetime.now(timezone.utc) - timedelta(hours=1)))
        db.commit()
    assert client.post(f"/api/mentor-portal/sessions/{sid}/complete", json={"outcome": "completed"}).status_code == 422  # notes required
    r = client.post(f"/api/mentor-portal/sessions/{sid}/complete", json={"outcome": "completed", "decisions": "Go internal first", "next_steps": "Build dashboard", "private_note": "nervous"})
    assert r.status_code == 200

    fake_ai.tool_input = PLAN
    plan = client.post(f"/api/mentor-portal/moves/{mid}/plan/draft").json()
    assert plan["status"] == "draft" and [m["due_day"] for m in plan["milestones"]] == [20, 60, 85]  # day 99 clamped into its bucket
    assert "Mentor session notes: Decisions: Go internal first" in fake_ai.calls[-1]["messages"][0]["content"]
    edited = [{**{k: m[k] for k in ("id", "bucket", "title", "deliverable", "due_day")}} for m in plan["milestones"]]
    edited[0]["title"] = "Finish SQL case study and write-up"
    bad = [*edited, {"bucket": 30, "title": "Too late", "deliverable": "", "due_day": 45}]
    assert client.put(f"/api/mentor-portal/moves/{mid}/plan", json={"milestones": bad}).status_code == 422
    assert client.put(f"/api/mentor-portal/moves/{mid}/plan", json={"milestones": edited}).status_code == 200

    # mentee can't see or act on a draft plan
    _login(client, email)
    m = client.get(f"/api/mentorship/moves/{mid}").json()
    assert m["plan"] == {"status": "draft"} and m["sessions"][0]["notes"]["decisions"] == "Go internal first"
    assert "private_note" not in m["sessions"][0]["notes"]
    assert "mentor_notes" not in m and "Strong SQL" not in str(m)  # section F never reaches the mentee
    assert client.post(f"/api/mentorship/moves/{mid}/checkins", json={"mood": 4, "progress": "All good"}).status_code == 409
    assert client.post(f"/api/mentorship/sessions/{sid}/review", json={"rating": 5, "review": "Clear advice"}).status_code == 200

    _login(client, mentor_email, "Demo@1234")
    assert client.post(f"/api/mentor-portal/moves/{mid}/plan/approve").json()["status"] == "approved"

    _login(client, email)
    m = client.get(f"/api/mentorship/moves/{mid}").json()
    assert m["status"] == "active" and m["day"] == 1 and m["week"] == 1 and m["plan"]["milestones"][0]["title"].endswith("write-up")
    ms_id = m["plan"]["milestones"][0]["id"]
    assert client.patch(f"/api/mentorship/milestones/{ms_id}", json={"done": True}).status_code == 422  # proof required
    assert client.patch(f"/api/mentorship/milestones/{ms_id}", json={"done": True, "proof_url": "ftp://x"}).status_code == 422
    r = client.patch(f"/api/mentorship/milestones/{ms_id}", json={"done": True, "proof_url": "https://github.com/asha/sql-case"})
    assert r.json()["progress"] == 33
    r = client.post(f"/api/mentorship/moves/{mid}/checkins", json={"mood": 4, "progress": "Finished the SQL study", "blockers": "Power BI licence"})
    assert r.status_code == 201 and r.json()["week"] == 1
    assert client.post(f"/api/mentorship/moves/{mid}/checkins", json={"mood": 5, "progress": "Updated"}).json()["mood"] == 5  # same week: updated

    _login(client, mentor_email, "Demo@1234")
    assert client.post(f"/api/mentor-portal/milestones/{ms_id}/verify").json()["milestones"][0]["verified"] is True
    mentee = next(x for x in client.get("/api/mentor-portal/mentees").json() if x["move_id"] == mid)
    assert mentee["plan"]["progress"] == 33 and mentee["checkins"][0]["mood"] == 5

    _login(client, email)
    assert client.post(f"/api/mentorship/moves/{mid}/close").json()["status"] == "completed"
    assert client.post("/api/mentorship/moves").status_code == 201  # next move starts again from intake


def _mentor_index(name: str) -> int:
    from app.seed import DEMO_MENTORS

    return next(i for i, m in enumerate(DEMO_MENTORS, 1) if m[0] == name)


def test_cancel_returns_credit_only_24h_ahead(client, fake_ai):  # noqa: F811
    email, mid, mentor = _unlocked_with_mentor(client, fake_ai, "single_session")
    far = max(mentor["next_slots"], key=lambda s: s["starts_at"])
    sid = client.post(f"/api/mentorship/moves/{mid}/sessions", json={"slot_id": far["id"]}).json()["id"]
    assert client.get("/api/mentorship/overview").json()["access"]["sessions_left"] == 0
    assert client.post(f"/api/mentorship/moves/{mid}/sessions", json={"slot_id": mentor["next_slots"][0]["id"]}).status_code == 402
    r = client.post(f"/api/mentorship/sessions/{sid}/cancel").json()
    assert r["credit_returned"] is True and client.get("/api/mentorship/overview").json()["access"]["sessions_left"] == 1
    with SessionLocal() as db:
        assert db.get(MentorSlot, far["id"]).booked is False


def test_admin_prices_features_and_mentor_approval(client):
    applicant = _signup(client, name="New Mentor")
    body = {"headline": "Analytics lead, ex-QA", "years_exp": 8, "domains": ["Data Analytics", "data analytics", " "], "tiers": ["accelerate"],
            "skills": ["SQL"], "transitions": ["QA → Analyst"], "meeting_url": "https://meet.google.com/abc-defg-hij"}
    r = client.post("/api/mentor-portal/apply", json=body)
    assert r.status_code == 201 and r.json()["status"] == "applied" and r.json()["domains"] == ["Data Analytics"]
    assert client.get("/api/mentor-portal/slots").status_code == 403  # not approved yet
    assert client.post("/api/mentor-portal/apply", json={**body, "linkedin": "http://x"}).status_code == 422

    _signup(client, "boss@example.com") if not _try_login(client, "boss@example.com") else None
    pid = next(p["id"] for p in client.get("/api/admin/mentorship/mentors?status=applied").json() if p["email"] == applicant)
    assert client.post(f"/api/admin/mentorship/mentors/{pid}/status", json={"status": "active"}).json()["status"] == "active"
    r = client.put("/api/admin/mentorship/plans/single_session", json={"name": "Single session", "price_inr": 999, "duration_days": 30, "session_credits": 1, "includes": ["One call", " "]})
    assert r.json()["price_inr"] == 999 and r.json()["includes"] == ["One call"]
    assert client.put("/api/admin/mentorship/features/match", json={"paid": False}).json()["paid"] is False
    g = client.post("/api/admin/mentorship/grant", json={"email": applicant.upper(), "plan_key": "single_session", "note": "comp"})
    assert g.status_code == 201 and g.json()["sessions_left"] == 1
    assert client.get("/api/admin/mentorship/stats").json()["active_unlocks"] >= 1
    client.put("/api/admin/mentorship/features/match", json={"paid": True})

    _login(client, applicant)
    t = (datetime.now(timezone.utc) + timedelta(days=3)).replace(microsecond=0)
    assert client.post("/api/mentor-portal/slots", json={"starts_at": [t.isoformat(), t.isoformat()]}).json()["added"] == 1
    assert client.post("/api/mentor-portal/slots", json={"starts_at": [(t - timedelta(days=10)).isoformat()]}).status_code == 422
    sl = client.get("/api/mentor-portal/slots").json()
    assert len(sl) == 1 and client.delete(f"/api/mentor-portal/slots/{sl[0]['id']}").status_code == 200
    assert any(n["kind"] == "mentor_approved" for n in client.get("/api/mentorship/notifications").json())


def _try_login(client, email):
    client.cookies.clear()
    return client.post("/api/auth/login", json={"email": email, "password": "secret123"}).status_code == 200


def test_nudges_are_idempotent(client, fake_ai):  # noqa: F811
    email, mid, mentor = _unlocked_with_mentor(client, fake_ai)
    with SessionLocal() as db:
        move = db.get(CareerMove, uuid.UUID(mid))
        move.status, move.started_at = "active", datetime.now(timezone.utc) - timedelta(days=5)  # day 6, no check-in yet
        db.commit()
        first = ms.run_nudges(db, force=True)
        again = ms.run_nudges(db, force=True)
        kinds = set(db.scalars(select(Notification.kind).where(Notification.user_id == move.user_id)))
    assert first >= 1 and again == 0 and "checkin" in kinds


def test_signup_phone_profile_and_admin_leads(client, fake_ai):  # noqa: F811
    email = f"lead{uuid.uuid4().hex[:6]}@example.com"
    r = client.post("/api/auth/signup", json={"name": "Lead Student", "email": email, "password": "secret123", "role_type": "student", "phone": "12345"})
    assert r.status_code == 422
    r = client.post("/api/auth/signup", json={"name": "=Lead Student", "email": email, "password": "secret123", "role_type": "student", "phone": "098765 43210", "contact_ok": True})
    assert r.status_code in (200, 201) and r.json()["phone"] == "+919876543210" and r.json()["contact_ok"] is True
    assert client.patch("/api/me", json={"phone": "+91 91234 56789"}).json()["phone"] == "+919123456789"
    mid, _ = _diagnosed_move(client, fake_ai)
    client.post("/api/mentorship/access-requests", json={"plan_key": "single_session", "move_id": mid})
    assert client.get("/api/admin/mentorship/leads").status_code == 403

    _signup(client, "boss@example.com") if not _try_login(client, "boss@example.com") else None
    body = client.get("/api/admin/mentorship/leads", params={"q": email}).json()
    row = body["rows"][0]
    assert body["total"] == 1 and row["phone"] == "+919123456789" and row["stage"] == "Diagnostic done" and row["readiness"] == 100
    assert row["request"] == "Single session (pending)" and row["track"] == "Accelerate" and row["sign_in"] == "Email"
    assert row["designation"] == "Senior QA Engineer" and row["notice_period"] == "60 days" and "answers" not in row
    assert client.get("/api/admin/mentorship/leads", params={"q": email, "segment": "unlocked"}).json()["total"] == 0
    assert client.get("/api/admin/mentorship/leads", params={"q": email, "segment": "contact_ok", "role": "student", "days": 7}).json()["total"] == 1
    assert client.get("/api/admin/mentorship/leads", params={"segment": "nope"}).status_code == 422
    csv = client.get("/api/admin/mentorship/leads.csv", params={"q": email})
    assert csv.headers["content-type"].startswith("text/csv") and "attachment" in csv.headers["content-disposition"]
    assert "'=Lead Student" in csv.text and "+919123456789" in csv.text  # formula neutralised; phone kept as-is
    assert "Your resume headline" in csv.text.splitlines()[0] and "Senior QA Engineer" in csv.text and "Mentor: recommended direction" in csv.text
    d = client.get(f"/api/admin/mentorship/leads/{row['id']}").json()
    assert d["phone"] == "+919123456789" and d["moves"][0]["title"] == "Data Analyst" and d["moves"][0]["diagnostic"]["readiness_score"] == 100
    assert any(a["label"] == "Current CTC (annual, INR; fixed + variable)" and a["value"] == "8 LPA" for a in d["moves"][0]["answers"])
    assert client.get("/api/admin/mentorship/leads/not-a-uuid").status_code == 404


class _Flaky:
    """First reply is prose (or a cut-off tool call); the retry records the diagnostic."""

    def __init__(self, first: str):
        self.first, self.calls = first, []

    def create(self, **kw):
        from types import SimpleNamespace as NS

        self.calls.append(kw)
        usage = NS(input_tokens=5, output_tokens=5)
        tool = NS(type="tool_use", name=kw["tools"][0]["name"], input=DIAG, id="t")
        if len(self.calls) == 1 and self.first == "prose":
            return NS(content=[NS(type="text", text="Could you share more about your experience?")], usage=usage, stop_reason="end_turn")
        if len(self.calls) == 1 and self.first == "cutoff":
            return NS(content=[tool], usage=usage, stop_reason="max_tokens")
        return NS(content=[tool], usage=usage, stop_reason="tool_use")


def test_diagnostic_with_only_required_answers_survives_prose_or_cutoff(client, monkeypatch):
    from types import SimpleNamespace

    from app.config import get_settings
    from app.services import llm

    monkeypatch.setattr(get_settings(), "anthropic_api_key", "sk-test")
    minimal = {k: ANSWERS[k] for k in ms.REQUIRED}
    for first in ("prose", "cutoff"):
        fake = _Flaky(first)
        monkeypatch.setattr(llm, "client_factory", lambda f=fake: SimpleNamespace(messages=f))
        _signup(client)
        mid = client.post("/api/mentorship/moves").json()["id"]
        assert client.patch(f"/api/mentorship/moves/{mid}/answers", json={"answers": minimal}).json()["missing"] == []
        r = client.post(f"/api/mentorship/moves/{mid}/diagnostic")
        assert r.status_code == 200, r.text
        assert len(fake.calls) == 2 and "Never refuse or ask questions" in fake.calls[0]["system"]
        if first == "prose":  # the retry carries the model's question and asks it to record its best answer
            assert fake.calls[1]["messages"][1]["role"] == "assistant" and "call the `record_diagnostic` tool now" in fake.calls[1]["messages"][2]["content"]
        else:  # cut off: same prompt, twice the room
            assert fake.calls[1]["max_tokens"] == 2 * fake.calls[0]["max_tokens"]
        client.cookies.clear()
