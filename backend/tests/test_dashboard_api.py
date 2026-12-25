"""APIs behind the wireframe pages: Overview (05), Alert Queue (10), Analytics (44), My Profile (53), Preferences (54)."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Alert

from .test_alerts_reviews import first_alert, review


def test_preferences_saved_on_the_server(api):
    a = api("analyst01")
    assert a.get("/api/auth/me").json()["preferences"] == {"timezone": "UTC", "rows_per_page": 25, "date_format": "DD MMM YYYY"}
    good = {"timezone": "Asia/Singapore", "rows_per_page": 50, "date_format": "YYYY-MM-DD"}
    assert a.client.put("/api/auth/preferences", json=good, headers={"X-CSRF-Token": a.csrf}).json()["preferences"] == good
    assert api("analyst01").get("/api/auth/me").json()["preferences"] == good  # another browser sees it
    for bad in ({**good, "timezone": "Mars/Base"}, {**good, "rows_per_page": 7}, {**good, "date_format": "YY"}):
        assert a.client.put("/api/auth/preferences", json=bad, headers={"X-CSRF-Token": a.csrf}).status_code == 400
    options = a.get("/api/auth/options").json()
    assert options["timezones"][0] == "UTC" and "Asia/Singapore" in options["timezones"]


def test_overview_wireframe_data(imported):
    o = imported.get("/api/overview").json()
    assert o["trends"]["total"] == [332, 607]
    assert len(o["top_signatures"]) == 5 and o["top_signatures"][0]["count"] >= o["top_signatures"][-1]["count"]
    counts = [p["count"] for p in o["alert_volume"] if p["count"] is not None]
    assert sum(counts) == 607
    assert any(p["count"] is None for p in o["alert_volume"])  # Wed-Thu gap
    assert len(o["volume_ticks"]) == 3


def test_queue_view_counts_and_signature_sparkline(imported):
    a = imported.__class__("analyst01")
    page = a.get("/api/alerts?severity=1").json()
    assert page["high_severity"] == page["total"] and page["to_review"] == page["total"]
    assert all(len(i["signature_last_hour"]) == 6 for i in page["items"])
    assert page["items"][0]["signature_last_hour"][-1] >= 1  # the alert itself is in the last bin


def test_analytics_overview_hides_open_round_decisions(imported):
    a1, a2 = imported.__class__("analyst01"), imported.__class__("analyst02")
    live = first_alert()
    review(a1, live, "Confirmed Threat", "Confirmed malicious")
    review(a1, live, "False Positive", "Authorised test")  # revision: one alert, two decisions
    review(a2, first_alert("B2"), "False Positive", "Known scanner")  # open round R2
    data = a1.get("/api/analytics/overview").json()
    assert data["open_rounds"] == ["R2"]
    assert data["cards"]["False Positive"] == 1 and data["cards"]["Confirmed Threat"] == 0
    assert sum(data["cards"].values()) == data["total_alerts"] == 607
    assert sum(d["count"] for d in data["reviews_per_day"]) == 2
    assert data["reviews_per_analyst"] == [{"analyst": "analyst01", "count": 2}]
    assert a1.get("/api/analytics/overview?source=simulated").json()["cards"]["False Positive"] == 0
    rounds = imported.get("/api/rounds").json()["items"]
    imported.post(f"/api/rounds/{rounds[0]['id']}/close")
    after = a1.get("/api/analytics/overview").json()
    assert after["cards"]["False Positive"] == 2 and after["open_rounds"] == []
    assert a1.get("/api/analytics/overview?source=simulated").json()["cards"]["False Positive"] == 1


def test_time_to_review_needs_in_review_first(imported):
    a = imported.__class__("analyst01")
    alert_id = first_alert()
    a.post(f"/api/alerts/{alert_id}/status", json={"status": "In Review"})
    review(a, alert_id)
    with SessionLocal() as db:
        other = db.scalars(select(Alert).where(Alert.batch_label == "B1").order_by(Alert.id.desc())).first().id
    review(a, other)  # never set to In Review: not timed
    minutes = a.get("/api/analytics/overview").json()["minutes_to_review"]
    assert len(minutes) == 1 and minutes[0] >= 0


def test_my_activity(imported):
    a = imported.__class__("analyst01")
    alert_id = first_alert()
    review(a, alert_id, "Confirmed Threat", "Confirmed malicious")
    review(a, alert_id, "False Positive", "Authorised test")
    me = a.get("/api/analytics/me").json()
    assert len(me["calendar"]) == 35 and sum(d["count"] for d in me["calendar"]) == 2
    assert me["classifications"] == {"Confirmed Threat": 0, "False Positive": 1, "Needs Investigation": 0}
    assert me["revisions"] == 1 and me["recent"][0]["classification"] == "False Positive"
    assert me["confidence_by_week"][-1]["average"] == 2.0
    assert imported.get("/api/analytics/me").json()["decisions"] == 0  # admin: own decisions only
    assert imported.get("/api/analytics/overview").status_code == 403
