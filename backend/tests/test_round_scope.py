"""v16: B-SF-01 (an analyst sees only the open round's batch), the double-review flag (B-SF-03) and a revision on
an alert someone else already marked Reviewed."""
from sqlalchemy import func, select

from app.db import SessionLocal
from app.models import Alert, RoundSample



def first_alert(batch):
    with SessionLocal() as db:
        return db.scalars(select(Alert).where(Alert.batch_label == batch).order_by(Alert.id)).first().id


def review(client, alert_id, classification="False Positive", reason="Known scanner", **extra):
    return client.post(f"/api/alerts/{alert_id}/feedback",
                       json={"classification": classification, "reason_code": reason, "confidence": "Medium", **extra})


def batch_count(batch):
    with SessionLocal() as db:
        return db.scalar(select(func.count()).select_from(Alert).where(Alert.batch_label == batch))


def test_analyst_queue_shows_only_the_open_rounds_batch(imported):
    analyst, lead = imported.__class__("analyst01"), imported.__class__("senior01")
    body = analyst.get("/api/alerts", params={"page_size": 100}).json()
    assert body["round_scope"] == {"rounds": ["R2"], "batches": ["B2"]}
    assert body["total"] == batch_count("B2")
    assert {row["batch"] for row in body["items"]} == {"B2"}

    # The hourly chart follows the same scope.
    days = analyst.get("/api/alerts/histogram").json()["days"]
    with SessionLocal() as db:
        b2_days = {t.date().isoformat() for t in db.scalars(select(Alert.event_time).where(Alert.batch_label == "B2"))}
    assert set(days) == b2_days

    # A Senior Analyst oversees every batch.
    lead_body = lead.get("/api/alerts", params={"page_size": 5}).json()
    assert lead_body["round_scope"] is None
    assert lead_body["total"] == batch_count("B1") + batch_count("B2")

    # An exact alert ID still finds an alert from another batch; a keyword search stays in the round.
    b1 = first_alert("B1")
    found = analyst.get("/api/alerts", params={"q": f"#{b1}"}).json()
    assert [row["id"] for row in found["items"]] == [b1] and found["round_scope"] is None
    keyword = analyst.get("/api/alerts", params={"q": "ET", "page_size": 100}).json()
    assert {row["batch"] for row in keyword["items"]} <= {"B2"}

    # Once the round closes, the analyst sees every batch again.
    rounds = imported.get("/api/rounds").json()["items"]
    assert imported.post(f"/api/rounds/{rounds[0]['id']}/close").status_code == 200
    after = analyst.get("/api/alerts", params={"page_size": 5}).json()
    assert after["round_scope"] is None and after["total"] == batch_count("B1") + batch_count("B2")


def test_double_review_flag_marks_sample_alerts_only_while_the_round_is_open(imported):
    analyst = imported.__class__("analyst01")
    with SessionLocal() as db:
        sample = set(db.scalars(select(RoundSample.alert_id)))
    rows = analyst.get("/api/alerts", params={"page_size": 100, "order": "time"}).json()["items"]
    rows += analyst.get("/api/alerts", params={"page_size": 100, "order": "time", "page": 2}).json()["items"]
    rows += analyst.get("/api/alerts", params={"page_size": 100, "order": "time", "page": 3}).json()["items"]
    flagged = {row["id"] for row in rows if row["double_review"]}
    assert flagged and flagged == sample & {row["id"] for row in rows}

    rounds = imported.get("/api/rounds").json()["items"]
    assert imported.post(f"/api/rounds/{rounds[0]['id']}/close").status_code == 200
    rows = analyst.get("/api/alerts", params={"page_size": 100}).json()["items"]
    assert not any(row["double_review"] for row in rows)


def test_revision_on_an_alert_another_reviewer_marked_reviewed(imported):
    """The form sends no status when the reviewer leaves it alone: the revision saves, the status stays Reviewed."""
    a1, a2 = imported.__class__("analyst01"), imported.__class__("analyst02")
    alert_id = first_alert("B2")
    first = review(a1, alert_id, "Confirmed Threat", "Confirmed malicious", status="In Review")
    assert first.status_code == 201 and first.json()["review_status"] == "In Review"
    assert review(a2, alert_id, "False Positive", "Authorised test", status="Reviewed").json()["review_status"] == "Reviewed"

    revision = review(a1, alert_id, "False Positive", "Known scanner", previous_id=first.json()["record"]["id"])
    assert revision.status_code == 201, revision.text
    assert revision.json()["record"]["type"] == "Revision" and revision.json()["review_status"] == "Reviewed"

    # Sending the stale status on purpose is still refused: only a Senior Analyst can reopen.
    stale = review(a1, alert_id, "Confirmed Threat", "Confirmed malicious", status="In Review")
    assert stale.status_code == 403 and stale.json()["code"] == "reopen_not_allowed"


def test_hourly_chart_follows_the_queue_filters(imported):
    """Opened from the Heatmap (signature × zone), the chart shows the day of those alerts, not an empty newest day."""
    lead = imported.__class__("senior01")
    with SessionLocal() as db:
        sample = db.scalars(select(Alert).where(Alert.batch_label == "B1").order_by(Alert.id)).first()
        sid, zone = sample.signature_id, sample.src_zone
        times = list(db.scalars(select(Alert.event_time).where(Alert.signature_id == sid, Alert.src_zone == zone)))
    newest = max(times).date().isoformat()
    hist = lead.get("/api/alerts/histogram", params={"q": str(sid), "src_zone": zone}).json()
    assert hist["day"] == newest and set(hist["days"]) == {t.date().isoformat() for t in times}
    assert sum(hist["counts"]) == sum(1 for t in times if t.date().isoformat() == newest)
    none = lead.get("/api/alerts/histogram", params={"q": "zzz-no-match"}).json()
    assert none["days"] and sum(none["counts"]) == 0  # no match: every day stays available
