"""Round Quality Report, review coverage, Conflicts list and Status History."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import RoundSample
from app.routers.reports import fleiss_kappa

from .test_alerts_reviews import review
from .test_learning import b1  # noqa: F401 - fixture


def test_fleiss_kappa_matches_the_textbook_values():
    assert fleiss_kappa([[10, 0, 0], [0, 10, 0], [0, 0, 0]]) == 1.0
    assert fleiss_kappa([[0, 0, 0]] * 3) is None
    assert fleiss_kappa([[20, 0, 0], [0, 0, 0], [0, 0, 0]]) is None  # everyone chose one class: undefined
    # 100 pairs: p_o = 0.6; pooled class shares 130/200 and 70/200 -> p_e = 0.65² + 0.35² = 0.545
    # Fleiss' kappa = (0.6 - 0.545) / (1 - 0.545) = 0.121 (Cohen's kappa would give 0.130 here)
    assert fleiss_kappa([[45, 25, 0], [15, 15, 0], [0, 0, 0]]) == 0.121


def test_round_report_is_hidden_while_open_and_correct_after_close(b1, api):  # noqa: F811
    admin, r1, _ = b1
    a1, a2, lead = api("analyst01"), api("analyst02"), api("senior01")
    with SessionLocal() as db:
        sample = list(db.scalars(select(RoundSample.alert_id).where(RoundSample.round_id == r1["id"]).limit(3)))
    for alert_id in sample:  # make sure some double-reviewed pairs exist, one of them disagreeing
        review(a1, alert_id, "Confirmed Threat", "Confirmed malicious", notes="x")
        review(a2, alert_id, "Confirmed Threat", "Confirmed malicious", notes="y")
    review(a2, sample[0], "False Positive", "Authorised test", notes="changed my mind")

    assert api("analyst01").get("/api/reports/round-quality").status_code == 403
    early = lead.get("/api/reports/round-quality?round=R1").json()
    assert early["report"] is None and "blind" in early["reason"]
    summary = lead.get("/api/reports/review-summary").json()
    assert summary["reviewed_alerts"] == 0 and summary["open_round_decisions_hidden"] > 280  # nothing leaks

    admin.post(f"/api/rounds/{r1['id']}/close")
    report = lead.get("/api/reports/round-quality").json()["report"]
    assert report["round"] == "R1" and report["alerts"] == 332 and report["sample_size"] == 67
    assert report["pairs"] >= 3 and sum(map(sum, report["matrix"])) == report["pairs"]
    assert report["agreements"] < report["pairs"]  # sample[0] disagrees
    assert sum(report["class_balance"].values()) + report["not_reviewed"] == 332
    assert any(c["alert_id"] == sample[0] for c in report["conflicts"])
    assert report["eligible"] == report["class_balance"]["Confirmed Threat"] + report["class_balance"]["False Positive"]

    summary = admin.get("/api/reports/review-summary").json()
    assert summary["total_alerts"] == 607 and summary["reviewed_alerts"] == sum(c["count"] for c in summary["classifications"])
    assert summary["revisions"] >= 1 and 0 < summary["coverage"] < 100

    conflicts = lead.get("/api/conflicts").json()
    assert any(c["alert_id"] == sample[0] and len(c["reviews"]) == 2 for c in conflicts["open"])
    assert api("analyst01").get("/api/conflicts").status_code == 403
    adjudicated = review(lead, sample[0], "Confirmed Threat", "Confirmed malicious", adjudicate=True, notes="capture shows it")
    assert adjudicated.status_code == 201, adjudicated.text
    after = lead.get("/api/conflicts").json()
    assert not any(c["alert_id"] == sample[0] for c in after["open"])
    assert next(c for c in after["resolved"] if c["alert_id"] == sample[0])["resolution"]["by"] == "senior01"


def test_status_history_lists_changes_newest_first(b1, api):  # noqa: F811
    analyst = api("analyst01")
    alert_id = analyst.get("/api/alerts").json()["items"][0]["id"]
    assert analyst.post(f"/api/alerts/{alert_id}/status", json={"status": "In Review"}).status_code == 200
    history = analyst.get("/api/status-history").json()
    assert history["items"][0]["alert_id"] == alert_id and history["items"][0]["status"] == "In Review"
    assert history["open_round"] is True and "analyst01" in history["people"]
    assert analyst.get("/api/status-history?changed_by=nobody").json()["items"] == []
    assert analyst.get("/api/status-history?from=2026-13-01").status_code == 400
    assert api("admin01").get("/api/status-history").status_code == 403
