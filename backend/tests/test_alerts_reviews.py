import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.db import SessionLocal, engine
from app.models import Alert, AuditEvent, Feedback

from .conftest import SAMPLE_DIR


def first_alert(batch=None):
    with SessionLocal() as db:
        stmt = select(Alert).order_by(Alert.id)
        stmt = stmt.where(Alert.batch_label == (batch or "B1"))
        return db.scalars(stmt).first().id


def review(client, alert_id, classification="False Positive", reason="Known scanner", **extra):
    return client.post(f"/api/alerts/{alert_id}/feedback",
                       json={"classification": classification, "reason_code": reason, "confidence": "Medium", **extra})


# ---------------------------------------------------------------- import

def test_import_summary_rejections_and_provenance(imported):
    items = imported.get("/api/imports").json()["items"]
    week = next(i for i in items if i["file_name"] == "eve-sample-week.json")
    assert week["imported"] == 332 and week["rejected"] == 2 and week["duplicates"] == 1 and week["non_alert"] == 8
    assert week["unknown_zone"] == 1 and len(week["sha256"]) == 64
    detail = imported.get(f"/api/imports/{week['id']}").json()
    reasons = {i["reason"] for i in detail["issues"] if i["kind"] == "rejected"}
    assert reasons == {"Malformed JSON", "Missing field alert.signature_id"}
    assert all(i["line"] > 0 and i["content"] for i in detail["issues"])


def test_reimport_adds_nothing(imported):
    body = (SAMPLE_DIR / "eve-sample-week.json").read_bytes()
    r = imported.post("/api/imports", files={"file": ("again.json", body, "application/json")}, data={"batch": "B1"})
    assert r.status_code == 201
    assert r.json()["imported"] == 0 and r.json()["duplicates"] == 333


@pytest.mark.parametrize("name,body,code", [
    ("alerts.csv", b"a,b", "wrong_file_type"),
    ("empty.json", b"\n\n", "import_refused"),
    ("junk.json", b"not json at all\n{{{\n", "import_refused"),
])
def test_bad_files_store_nothing(api, name, body, code):
    admin = api("admin01")
    r = admin.post("/api/imports", files={"file": (name, body, "application/json")}, data={"batch": "B1"})
    assert r.status_code == 400 and r.json()["code"] == code
    with SessionLocal() as db:
        assert db.scalar(select(Alert).limit(1)) is None


def test_original_eve_is_kept_exactly(imported):
    analyst = imported.__class__("analyst01")
    alert_id = first_alert()
    raw = analyst.get(f"/api/alerts/{alert_id}/raw").json()
    lines = (SAMPLE_DIR / "eve-sample-week.json").read_text().splitlines()
    assert raw["raw"] in lines


def test_baseline_contributions_add_up(imported):
    analyst = imported.__class__("analyst01")
    for item in analyst.get("/api/alerts?page_size=50").json()["items"]:
        detail = analyst.get(f"/api/alerts/{item['id']}").json()
        total = round(sum(f["contribution"] for f in detail["score"]["factors"]), 1)
        assert total == detail["score"]["s_base"]
        assert detail["score"]["fallback"]["reason"] == "No validated model yet"


# ---------------------------------------------------------------- queue

def test_queue_paging_sorting_search(imported):
    # The Senior Analyst sees every batch; an analyst's queue is limited to the open round (test_round_scope.py).
    a = imported.__class__("senior01")
    page = a.get("/api/alerts").json()
    assert page["page_size"] == 25 and len(page["items"]) == 25 and page["total"] == 332 + 275
    scores = [i["priority"] for i in page["items"]]
    assert scores == sorted(scores, reverse=True)
    sev = a.get("/api/alerts?order=severity").json()["items"]
    assert sev[0]["severity"] == 1
    by_sid = a.get("/api/alerts?q=2009582").json()
    assert by_sid["total"] > 0 and all(i["signature_id"] == 2009582 for i in by_sid["items"])
    by_ip = a.get("/api/alerts?q=172.16.0").json()
    assert all("172.16.0" in i["src_ip"] + i["dest_ip"] for i in by_ip["items"])
    status = a.get("/api/alerts?order=status&dir=desc").json()["items"]
    assert status[0]["review_status"] in ("Unreviewed", "In Review", "Reviewed")
    assert a.get("/api/alerts?q=zzz-no-match").json()["total"] == 0
    hist = a.get("/api/alerts/histogram").json()
    assert hist["day"] == "2017-07-07" and sum(hist["counts"]) == 275


def test_missing_alert(imported):
    r = imported.__class__("analyst01").get("/api/alerts/999999")
    assert r.status_code == 404 and r.json()["code"] == "alert_not_found"


# ---------------------------------------------------------------- reviews

def test_reason_codes_follow_the_urs(imported):
    a = imported.__class__("analyst01")
    alert_id = first_alert()
    assert review(a, alert_id, "False Positive", "Benign activity").status_code == 400
    assert review(a, alert_id, "Needs Investigation", "Insufficient evidence").status_code == 400
    other = review(a, alert_id, "Confirmed Threat", "Other")
    assert other.status_code == 400 and "note" in other.json()["message"].lower()
    assert review(a, alert_id, "Confirmed Threat", "Other", notes="C2 beacon pattern").status_code == 201
    assert review(a, alert_id, "Needs Investigation", "Insufficient context").status_code == 201


def test_revision_keeps_the_earlier_record(imported):
    a = imported.__class__("analyst01")
    alert_id = first_alert()
    review(a, alert_id, "Confirmed Threat", "Confirmed malicious")
    second = review(a, alert_id, "False Positive", "Authorised test").json()["record"]
    assert second["type"] == "Revision"
    items = a.get(f"/api/alerts/{alert_id}/feedback").json()["items"]
    assert [i["type"] for i in items] == ["Revision", "Original"]
    assert items[1]["classification"] == "Confirmed Threat"


def test_stale_or_repeated_save_creates_no_record(imported):
    """From the live-alerts branch: a save based on an outdated form is refused; a repeated click adds nothing."""
    a = imported.__class__("analyst01")
    alert_id = first_alert()
    first = review(a, alert_id, previous_id=None).json()["record"]
    stale = review(a, alert_id, "Confirmed Threat", "Confirmed malicious", previous_id=None)  # another tab, opened earlier
    assert stale.status_code == 409 and stale.json()["code"] == "review_changed"
    again = review(a, alert_id, previous_id=first["id"]).json()
    assert again["unchanged"] and again["record"]["id"] == first["id"]
    revised = review(a, alert_id, "Confirmed Threat", "Confirmed malicious", previous_id=first["id"]).json()["record"]
    assert revised["type"] == "Revision"
    assert a.get(f"/api/alerts/{alert_id}/feedback").json()["my_latest"]["id"] == revised["id"]
    assert len(a.get(f"/api/alerts/{alert_id}/feedback").json()["items"]) == 2


def test_feedback_and_audit_tables_refuse_update_and_delete(imported):
    a = imported.__class__("analyst01")
    review(a, first_alert())
    for sql in ("UPDATE feedback SET classification = 'Confirmed Threat'", "DELETE FROM feedback",
                "UPDATE audit_events SET detail = 'x'", "DELETE FROM audit_events", "DELETE FROM status_changes"):
        with pytest.raises(DBAPIError):
            with engine.begin() as conn:
                conn.execute(text(sql))
    r = imported.delete("/api/audit-log/1")
    assert r.status_code == 405
    with SessionLocal() as db:
        assert db.scalar(select(AuditEvent).where(AuditEvent.event == "Audit change refused"))


def test_status_rules(imported):
    a = imported.__class__("analyst01")
    alert_id = first_alert()
    refused = a.post(f"/api/alerts/{alert_id}/status", json={"status": "Reviewed"})
    assert refused.status_code == 400 and refused.json()["code"] == "classification_required"
    assert a.post(f"/api/alerts/{alert_id}/status", json={"status": "In Review"}).json()["review_status"] == "In Review"
    saved = review(a, alert_id, status="Reviewed")
    assert saved.status_code == 201 and saved.json()["review_status"] == "Reviewed"
    reopen = a.post(f"/api/alerts/{alert_id}/status", json={"status": "In Review"})
    assert reopen.status_code == 403
    lead = imported.__class__("senior01")
    assert lead.post(f"/api/alerts/{alert_id}/status", json={"status": "In Review"}).status_code == 200
    history = a.get(f"/api/alerts/{alert_id}/status-history").json()["items"]
    # Oldest first, as a timeline (wireframe 20), each step named
    assert [(h["previous"], h["new"]) for h in history] == [
        (None, "Unreviewed"), ("Unreviewed", "In Review"), ("In Review", "Reviewed"), ("Reviewed", "In Review")]
    assert [h["event"] for h in history] == ["Imported", "Opened for review", "Review saved (False Positive)",
                                             "Reopened by Senior Analyst"]
    assert history[0]["user"] == "System" and history[-1]["user"] == "senior01"


def test_holdout_batch_cannot_be_reviewed(api):
    admin = api("admin01")
    body = (SAMPLE_DIR / "eve-sample-b2.json").read_bytes()
    assert admin.post("/api/imports", files={"file": ("b5.json", body, "application/json")}, data={"batch": "B5"}).status_code == 201
    assert admin.post("/api/rounds", json={"batch": "B5"}).json()["code"] == "holdout_batch"
    r = review(api("analyst01"), first_alert("B5"))
    assert r.status_code == 409 and r.json()["code"] == "holdout_batch"


# ---------------------------------------------------------------- blind round

def test_blind_round_hides_other_reviewers_until_closed(imported):
    a1, a2, lead = imported.__class__("analyst01"), imported.__class__("analyst02"), imported.__class__("senior01")
    alert_id = first_alert("B2")
    r1 = review(a1, alert_id, "Confirmed Threat", "Confirmed malicious").json()["record"]
    r2 = review(a2, alert_id, "False Positive", "Authorised test").json()["record"]
    assert r1["simulated"] and r1["round"] == "R2" and r2["type"] == "Independent review"

    for client, own in ((a1, "Confirmed Threat"), (a2, "False Positive")):
        fb = client.get(f"/api/alerts/{alert_id}/feedback").json()
        assert [i["classification"] for i in fb["items"]] == [own]
        assert fb["conflicting"] is False and fb["blind"]["round"] == "R2"
    lead_view = lead.get(f"/api/alerts/{alert_id}/feedback").json()
    assert lead_view["items"] == [] and lead_view["conflicting"] is False
    assert a1.get("/api/alerts?classification=False Positive").json()["total"] == 0
    assert all(i["analyst"] == "analyst01" for i in a1.get("/api/feedback").json()["items"])
    # The audit log does not leak the decision either.
    log = lead.get("/api/audit-log?event=Review saved").json()["items"]
    assert log and all(row["detail"].startswith("Hidden until round R2") for row in log)

    rounds = imported.get("/api/rounds").json()["items"]
    assert imported.post(f"/api/rounds/{rounds[0]['id']}/close").status_code == 200
    assert imported.post(f"/api/rounds/{rounds[0]['id']}/close").status_code == 409  # never reopened

    after = lead.get(f"/api/alerts/{alert_id}/feedback").json()
    assert len(after["items"]) == 2 and after["conflicting"] is True and after["can_adjudicate"] is True
    late = review(a1, alert_id, "False Positive", "Known scanner")
    assert late.status_code == 409 and late.json()["code"] == "round_closed"
    conflicts = lead.get("/api/feedback?conflicting=true").json()
    assert conflicts["total"] == 2

    assert review(a1, alert_id, "False Positive", "Known scanner", adjudicate=True).status_code == 403
    no_note = review(lead, alert_id, "Confirmed Threat", "Confirmed malicious", adjudicate=True)
    assert no_note.status_code == 400
    decided = review(lead, alert_id, "Confirmed Threat", "Confirmed malicious", adjudicate=True, notes="C2 confirmed in pcap")
    assert decided.status_code == 201 and decided.json()["record"]["type"] == "Adjudication"
    final = lead.get(f"/api/alerts/{alert_id}/feedback").json()
    assert final["conflicting"] is False and final["classification"] == "Confirmed Threat"
    with SessionLocal() as db:
        assert len(list(db.scalars(select(Feedback).where(Feedback.alert_id == alert_id)))) == 3


def test_status_history_shows_saves_that_keep_the_status(imported):
    """A second reviewer saving on an alert that is already Reviewed changes no status; the save still gets its
    own timeline row, seen only by that reviewer while the round is open (blind), and by everyone once it closes."""
    a1, a2, lead = imported.__class__("analyst01"), imported.__class__("analyst02"), imported.__class__("senior01")
    alert_id = first_alert("B2")
    assert review(a2, alert_id, "False Positive", "Authorised test", status="Reviewed").json()["review_status"] == "Reviewed"
    second = review(a1, alert_id, "Needs Investigation", "Insufficient context", status="Reviewed")
    assert second.status_code == 201 and second.json()["review_status"] == "Reviewed"

    def events(client):
        return [h["event"] for h in client.get(f"/api/alerts/{alert_id}/status-history").json()["items"]]

    own = a1.get(f"/api/alerts/{alert_id}/status-history").json()["items"]
    assert [h["event"] for h in own] == ["Imported", "Marked Reviewed",
                                         "Review saved (Needs Investigation) · status unchanged"]
    assert own[-1]["unchanged"] is True and own[-1]["previous"] == own[-1]["new"] == "Reviewed"
    assert own[-1]["user"] == "analyst01"
    assert events(a2) == ["Imported", "Review saved (False Positive)"]  # analyst01's save stays hidden
    assert events(lead) == ["Imported", "Marked Reviewed"]

    rounds = imported.get("/api/rounds").json()["items"]
    assert imported.post(f"/api/rounds/{rounds[0]['id']}/close").status_code == 200
    assert events(lead) == ["Imported", "Review saved (False Positive)",
                            "Review saved (Needs Investigation) · status unchanged"]


def test_similar_alerts(imported):
    a = imported.__class__("analyst01")
    with SessionLocal() as db:
        target = db.scalars(select(Alert).where(Alert.signature_id == 2002383).order_by(Alert.event_time.desc())).first()
    sim = a.get(f"/api/alerts/{target.id}/similar").json()
    assert sim["criteria"]["window_days"] == 7 and sim["total"] > 20 and len(sim["items"]) == 20
    assert sim["enough_history"] is False and sim["counts"]["Confirmed Threat"] == 0
    for item in sim["items"][:6]:
        review(a, item["id"], "Confirmed Threat", "Confirmed malicious")
    review(a, sim["items"][6]["id"], "False Positive", "Authorised test")
    sim = a.get(f"/api/alerts/{target.id}/similar").json()
    assert sim["counts"]["Confirmed Threat"] == 6 and sim["counts"]["False Positive"] == 1
    assert sim["enough_history"] and sim["common_reason"] == "Confirmed malicious"
    assert sim["less_common"]["classification"] == "False Positive"


def test_overview_shape(imported):
    o = imported.get("/api/overview").json()
    assert o["total_alerts"] == sum(o["review_status_counts"].values()) == 607
    assert sum(o["severity_counts"].values()) == 607
    assert sum(c["count"] for c in o["category_counts"]) == 607
    assert len(o["reviews_per_day"]) == 7
    assert imported.get("/api/overview?range=latest").json()["total_alerts"] == 275
