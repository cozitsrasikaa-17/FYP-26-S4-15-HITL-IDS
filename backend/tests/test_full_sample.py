"""The full test set (sample_data/triagekite-full-test-*) gives the documented import result and covers every
classification, a revision, agreement, a conflict and refused CSV rows."""
from collections import Counter

from .conftest import SAMPLE_DIR

EVE = SAMPLE_DIR / "triagekite-full-test-eve.json"
CSV = SAMPLE_DIR / "triagekite-full-test-decisions.csv"


def test_full_test_set(api):
    admin, lead, analyst = api("admin01"), api("senior01"), api("analyst01")
    result = admin.post("/api/imports", files={"file": (EVE.name, EVE.read_bytes(), "application/json")},
                        data={"batch": "B3"}).json()
    assert (result["imported"], result["rejected"], result["duplicates"], result["non_alert"]) == (300, 14, 6, 14)
    assert result["unknown_zone"] == 2 and {v["value"] for v in result["unknown_zone_values"]} == {"192.168.10.256", "fe80::zz1"}
    assert len(result["issues"]) == 14 and len({i["reason"] for i in result["issues"]}) == 12  # 3 timestamp cases share a reason
    assert result["activity"]["bursts"][0]["start"].startswith("2017-07-07T17:09")

    alerts = analyst.get("/api/alerts?page_size=100").json()
    assert alerts["total"] == 300
    zones = admin.get("/api/zones").json()
    assert {z["zone"] for z in zones["per_zone"]} >= {"Clients", "Servers", "External", "Unknown"}
    severities = analyst.get("/api/overview?range=all").json()
    assert severities["total_alerts"] == 300

    round_ = admin.post("/api/rounds", json={"batch": "B3"}).json()
    imported = admin.post(f"/api/rounds/{round_['id']}/feedback-csv", files={"file": (CSV.name, CSV.read_bytes(), "text/csv")}).json()
    assert imported["rejected_count"] == 8 and imported["imported"] == 63
    reasons = {r["reason"] for r in imported["rejected"]}
    assert "Status must be Unreviewed, In Review or Reviewed" in reasons
    assert "Only a Senior Analyst / SOC Lead can reopen a reviewed alert" in reasons
    states = Counter(a["review_status"] for page in (1, 2, 3)
                     for a in analyst.get(f"/api/alerts?page_size=100&page={page}").json()["items"])
    assert states["In Review"] >= 5 and states["Reviewed"] >= 20 and states["Unreviewed"] >= 200
    assert admin.post(f"/api/rounds/{round_['id']}/close").status_code == 200

    records = lead.get("/api/feedback?page_size=100").json()["items"]
    assert Counter(r["classification"] for r in records).keys() == {"Confirmed Threat", "False Positive", "Needs Investigation"}
    assert {"Original", "Revision", "Independent review"} <= {r["type"] for r in records}
    assert len(lead.get("/api/conflicts").json()["open"]) == 2

    # The Senior Analyst's reopen shows on the alert's timeline
    import csv as csv_module

    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import Alert
    reopened = next(r for r in csv_module.DictReader(CSV.open(encoding="utf-8")) if r["analyst"] == "senior01")
    with SessionLocal() as db:
        sqli_id = db.scalar(select(Alert.id).where(Alert.flow_id == reopened["flow_id"]))
    timeline = [h["event"] for h in lead.get(f"/api/alerts/{sqli_id}/status-history").json()["items"]]
    assert timeline[:2] == ["Imported", "Review saved (Confirmed Threat)"]
    assert timeline[2].startswith("Reopened by Senior Analyst")  # with the review saved alongside, if any


def test_docker_decisions_use_the_env_accounts(api):
    from app.db import SessionLocal
    from app.models import User
    from app.security import hash_password
    from .conftest import PASSWORD
    with SessionLocal() as db:
        db.add_all([User(username="analyst", display_name="analyst", role="analyst", password_hash=hash_password(PASSWORD), must_change_password=False),
                    User(username="lead", display_name="lead", role="lead", password_hash=hash_password(PASSWORD), must_change_password=False)])
        db.commit()
    admin = api("admin01")
    admin.post("/api/imports", files={"file": (EVE.name, EVE.read_bytes(), "application/json")}, data={"batch": "B3"})
    round_ = admin.post("/api/rounds", json={"batch": "B3"}).json()
    docker_csv = SAMPLE_DIR / "triagekite-full-test-decisions-docker.csv"
    result = admin.post(f"/api/rounds/{round_['id']}/feedback-csv", files={"file": (docker_csv.name, docker_csv.read_bytes(), "text/csv")}).json()
    assert (result["imported"], result["rejected_count"]) == (63, 8)
