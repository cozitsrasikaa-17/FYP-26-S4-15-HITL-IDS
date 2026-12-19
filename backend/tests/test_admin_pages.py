"""Admin pages (wireframes 31–38): scoring-weight versions, audit before → after, rounds per batch, model candidate."""
import json

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.db import SessionLocal, engine
from app.models import Alert

from .test_learning import b1, trained, upload_eve  # noqa: F401  (b1 is a fixture)
from .test_alerts_reviews import review
from .test_wireframe_apis import eve, upload


def save(admin, w1, w2, w3, version):
    return admin.post("/api/weights", json={"severity": w1, "category": w2, "recurrence": w3, "version": version})


def test_weights_versions_apply_to_new_imports_only(api):
    admin = api("admin01")
    page = admin.get("/api/weights").json()
    assert page["current"]["version"] == "w1" and page["frozen"] is False and page["last_import"] is None
    assert (page["current"]["severity"], page["current"]["category"], page["current"]["recurrence"]) == (0.6, 0.25, 0.15)
    assert upload(admin, "one.json", eve(1).encode()).status_code == 201
    first = admin.get("/api/weights").json()["last_import"]
    assert first["alerts"] == 1 and len(first["factors"][0]) == 3

    # C-SC-02 refusals, each naming the rule
    assert save(admin, 0.7, 0.3, 0.1, "w1").json()["code"] == "weight_sum"
    assert save(admin, 1.2, -0.1, -0.1, "w1").json()["code"] == "weight_range"
    assert save(admin, 0.6, 0.25, 0.15, "w1").json()["code"] == "no_changes"
    ok = save(admin, 0.5, 0.3, 0.2, "w1")
    assert ok.status_code == 201 and ok.json()["version"] == "w2"
    assert save(admin, 0.4, 0.4, 0.2, "w1").json()["code"] == "stale_version"  # page opened before w2

    assert upload(admin, "two.json", eve(2).encode()).status_code == 201
    with SessionLocal() as db:
        a1, a2 = db.scalars(select(Alert).order_by(Alert.id)).all()
    assert a1.weights_version == "w1" and a2.weights_version == "w2"  # earlier alerts keep their S_base and version
    expected = round(100 * 0.5 * a2.severity_factor, 1) + round(100 * 0.3 * a2.category_factor, 1) + round(100 * 0.2 * a2.recurrence_factor, 1)
    assert a2.s_base == round(expected, 1)
    factors = api("analyst01").get(f"/api/alerts/{a2.id}").json()["score"]["factors"]
    assert [f["weight"] for f in factors] == [0.5, 0.3, 0.2]
    assert [f["weight"] for f in api("analyst01").get(f"/api/alerts/{a1.id}").json()["score"]["factors"]] == [0.6, 0.25, 0.15]

    history = admin.get("/api/weights").json()["versions"]
    assert [(v["version"], v["alerts"], v["current"]) for v in history] == [("w2", 1, True), ("w1", 1, False)]
    entry = admin.get("/api/audit-log?event=Scoring weights saved").json()["items"][0]
    assert (entry["before"], entry["after"]) == ("w1", "w2") and "0.50 / 0.30 / 0.20" in entry["detail"]
    with pytest.raises(DBAPIError):  # versions are append-only
        with engine.begin() as conn:
            conn.execute(text("UPDATE weight_versions SET severity = 1"))
    assert api("senior01").get("/api/weights").status_code == 403


def test_weights_locked_after_freeze(api, monkeypatch):
    monkeypatch.setenv("TK_CONFIG_FROZEN", "1")
    admin = api("admin01")
    assert admin.get("/api/weights").json()["frozen"] is True
    refused = save(admin, 0.5, 0.3, 0.2, "w1")
    assert refused.status_code == 409 and refused.json()["code"] == "config_frozen"
    assert admin.get("/api/audit-log?event=Weights change refused").json()["total"] == 1


def test_admin_audit_view_before_after_and_filters(api):
    admin, analyst = api("admin01"), api("analyst01")
    assert upload(admin, "one.json", eve(1).encode()).status_code == 201
    alert_id = analyst.get("/api/alerts").json()["items"][0]["id"]
    analyst.post(f"/api/alerts/{alert_id}/status", json={"status": "In Review"})
    assert review(analyst, alert_id).status_code == 201
    # the Senior Analyst still sees review events only
    lead_events = {r["event"] for r in api("senior01").get("/api/audit-log?page_size=100").json()["items"]}
    assert lead_events == {"Status change", "Review saved"}
    admin.post("/api/users/analyst02/deactivate")
    admin.patch("/api/users/senior01/role", json={"role": "analyst"})
    admin.patch("/api/audit-log/1", json={})  # refused and recorded

    log = admin.get("/api/audit-log?event=__not_status&page_size=100").json()
    events = {row["event"]: row for row in log["items"]}
    assert "Status change" not in events and "Status change" in log["events"]  # admin can still choose it
    assert (events["User deactivated"]["before"], events["User deactivated"]["after"]) == ("Active", "Deactivated")
    assert (events["Role changed"]["before"], events["Role changed"]["after"]) == ("Senior Analyst / SOC Lead", "Security Analyst")
    assert events["Audit change refused"]["refused"] is True and events["EVE import"]["before"] is None
    assert "Review saved" not in admin.get("/api/audit-log?event=&page_size=100").json()["events"]  # decisions stay out
    status = admin.get("/api/audit-log?event=Status change").json()["items"][0]
    assert (status["before"], status["after"]) == ("Unreviewed", "In Review")
    none = admin.get("/api/audit-log?event=Status change&user=analyst02").json()
    assert none["total"] == 0
    csv_text = admin.get("/api/audit-log/export.csv?event=__not_status").text
    assert csv_text.splitlines()[0] == "time_utc,event,user,target,before,after,detail" and "Active,Deactivated" in csv_text


def test_rounds_page_rows_details_and_late_decisions(b1, api):
    admin, r1, _ = b1
    page = admin.get("/api/rounds").json()
    assert [b["batch"] for b in page["batches"]] == ["B0", "B1", "B2", "B3", "B4", "B5"]
    assert page["batches"][5]["holdout"] and page["batches"][1]["round_id"] == r1["id"] and page["batches"][2]["alerts"] > 0
    row = page["items"][0]
    assert row["decisions"] == 280 and 0 < row["reviewed_alerts"] <= 332
    assert row["opened_by"] == "admin01" and sum(r["decisions"] for r in row["reviewers"]) == row["decisions"]
    closed = admin.post(f"/api/rounds/{r1['id']}/close").json()
    assert closed["closed_by"] == "admin01"
    late = api("analyst01").post(f"/api/alerts/{_b1_alert()}/feedback", json={
        "classification": "False Positive", "reason_code": "Known scanner", "confidence": "High", "notes": "", "previous_id": None})
    assert late.status_code == 409 and late.json()["code"] == "round_closed"
    assert admin.get("/api/rounds").json()["items"][0]["late_refused"] == 1
    entry = admin.get("/api/audit-log?event=Round closed").json()["items"][0]
    assert (entry["before"], entry["after"]) == ("Open", "Closed") and "280 decisions" in entry["detail"]
    preview = admin.get("/api/checkpoints").json()["now_excluded"]
    assert preview["conflicting"] > 0  # the tip "adjudicate the open conflicts first" comes from this count


def _b1_alert() -> int:
    with SessionLocal() as db:
        return db.scalars(select(Alert.id).where(Alert.batch_label == "B1").order_by(Alert.id)).first()


def test_model_candidate_page(b1, api):
    admin, r1, _ = b1
    run = trained(admin, r1)
    rows = admin.get("/api/models").json()["items"]
    assert rows[0]["integrity"] == "OK" and rows[0]["checkpoint_labels"] >= 60
    m = rows[0]["metrics"]
    c = m["confusion"]
    assert c["ct_ct"] + c["ct_fp"] == m["validation"]["confirmed_threat"] and c["fp_fp"] + c["fp_ct"] == m["validation"]["false_positive"]
    page = admin.get(f"/api/models/{run['id']}").json()
    assert page["model"]["version"] == "v1" and page["active"] is None and page["rescore_alerts"] > 0
    checkpoint = admin.get("/api/checkpoints").json()["items"][0]
    assert checkpoint["runs"][0]["version"] == "v1"
    admin.post(f"/api/models/{run['id']}/activate")
    entry = admin.get("/api/audit-log?event=Model activated").json()["items"][0]
    assert (entry["before"], entry["after"]) == ("Baseline", "v1") and entry["detail"].startswith("Hash check passed")
    assert admin.get("/api/models/99999").status_code == 404
    assert json.loads(json.dumps(page))  # serialisable
