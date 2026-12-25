"""Senior Analyst pages (wireframes 28–30, 37, 39–42, 45–52): overrides, assignment, groups, flags, audit chart,
evaluation, ML insights, before/after, analyst view and heatmap."""
from pathlib import Path

from sqlalchemy import select

from app.db import SessionLocal
from app.models import Alert

from .test_alerts_reviews import review
from .test_learning import b1, trained  # noqa: F401  (b1 is a fixture)

GROUND_TRUTH = Path(__file__).resolve().parents[1] / "sample_data" / "eve-sample-ground-truth.csv"


def b1_alerts(n=None):
    with SessionLocal() as db:
        ids = list(db.scalars(select(Alert.id).where(Alert.batch_label == "B1").order_by(Alert.id)))
    return ids[:n] if n else ids


def test_priority_override_set_refused_and_removed(imported, api):
    lead, analyst = api("senior01"), api("analyst01")
    alert_id = b1_alerts(1)[0]
    before = analyst.get(f"/api/alerts/{alert_id}").json()["score"]
    # wireframe 29: two refusals, nothing saved
    missing = lead.post(f"/api/alerts/{alert_id}/override", json={"priority": 85, "reason": "  "}).json()
    assert missing["code"] == "override_refused" and missing["fields"] == {"reason": "A reason is required."}
    wide = lead.post(f"/api/alerts/{alert_id}/override", json={"priority": 120, "reason": "Vendor advisory received."}).json()
    assert wide["fields"] == {"priority": "Enter a value from 0 to 100."}
    assert analyst.post(f"/api/alerts/{alert_id}/override", json={"priority": 50, "reason": "x"}).status_code == 403
    ok = lead.post(f"/api/alerts/{alert_id}/override", json={"priority": 99, "reason": "Vendor advisory received."}).json()
    assert ok["effective"] == 99 and ok["calculated"] == before["s_final"]
    detail = analyst.get(f"/api/alerts/{alert_id}").json()["score"]
    assert detail["effective"] == 99 and detail["s_final"] == before["s_final"] and detail["override"]["by"] == "senior01"
    top = lead.get("/api/alerts?order=priority&page_size=5").json()["items"][0]  # B1 alert; analysts see only open R2
    assert top["id"] == alert_id and top["overridden"] and top["priority"] == 99
    history = analyst.get(f"/api/alerts/{alert_id}/priority-history").json()["items"]
    assert history[0]["event"] == "manual override set" and history[0]["override"] == 99 and history[0]["user"] == "senior01"
    removed = lead.delete(f"/api/alerts/{alert_id}/override").json()
    assert removed["override"] is None and removed["effective"] == before["s_final"]
    assert lead.delete(f"/api/alerts/{alert_id}/override").json()["code"] == "no_override"
    log = lead.get("/api/audit-log?page_size=50").json()
    events = {r["event"]: r for r in log["items"]}
    assert events["Priority override set"]["after"] == "99" and events["Priority override removed"]["before"] == "99"
    assert log["per_day"] and log["per_day"][-1]["Priority or override"] == 2  # chart counts all event types


def test_needs_investigation_assignment_and_assigned_to_me(imported, api):
    lead, a1, a2 = api("senior01"), api("analyst01"), api("analyst02")
    alert_id = b1_alerts(1)[0]
    assert review(a1, alert_id, "Needs Investigation", "Insufficient context", notes="Unclear traffic").status_code == 201
    page = lead.get("/api/review/needs-investigation").json()
    row = next(r for r in page["items"] if r["alert_id"] == alert_id)
    assert row["classified_by"] == "analyst01" and row["note"] == "Unclear traffic" and row["assigned_to"] is None
    assert [a["username"] for a in page["analysts"]] == ["analyst01", "analyst02"]  # active Security Analysts only
    assert lead.post(f"/api/review/needs-investigation/{alert_id}/assign", json={"analyst": "senior01"}).json()["code"] == "invalid_assignee"
    assert lead.post(f"/api/review/needs-investigation/{alert_id}/assign", json={"analyst": "analyst02"}).status_code == 200
    assert [i["id"] for i in a2.get("/api/alerts?assigned=me").json()["items"]] == [alert_id]
    lead.post(f"/api/review/needs-investigation/{alert_id}/assign", json={"analyst": "analyst01"})
    assert a2.get("/api/alerts?assigned=me").json()["total"] == 0  # moved between analysts' lists
    assert a1.get("/api/alerts?assigned=me").json()["total"] == 1
    refused = lead.get("/api/alerts?assigned=me")  # Senior Analysts assign; they have no Assigned to me list (A-AC-01)
    assert refused.status_code == 403 and refused.json()["code"] == "access_denied"
    assert a1.get("/api/alerts?assigned=everyone").status_code == 400
    entry = lead.get("/api/audit-log?event=Reassigned").json()["items"][0]
    assert (entry["before"], entry["after"]) == ("analyst02", "analyst01")
    review(a1, alert_id, "False Positive", "Known scanner")  # a resolved decision by the assignee removes it
    assert a1.get("/api/alerts?assigned=me").json()["total"] == 0
    assert alert_id not in [r["alert_id"] for r in lead.get("/api/review/needs-investigation").json()["items"]]
    other = b1_alerts(2)[1]
    assert lead.post(f"/api/review/needs-investigation/{other}/assign", json={"analyst": "analyst01"}).json()["code"] == "not_needs_investigation"


def test_flagged_feedback_left_out_of_learning_until_cleared(imported, api):
    lead, admin, a1 = api("senior01"), api("admin01"), api("analyst01")
    ids = b1_alerts(12)
    for alert_id in ids:  # 12 decisions within seconds: faster than a person can review (rapid_decisions)
        assert review(a1, alert_id, "False Positive", "Known scanner").status_code == 201
    flags = lead.get("/api/review/flags").json()["items"]
    flag = next(f for f in flags if f["rule"] == "rapid_decisions")
    assert flag["status"] == "Open" and flag["reviewer"] == "analyst01" and flag["records"] >= 10
    assert lead.get("/api/audit-log?event=Feedback flagged").json()["total"] >= 1
    detail = lead.get(f"/api/review/flags/{flag['id']}").json()
    assert sum(b["flagged"] for b in detail["chart"]) == flag["records"] and detail["alert_refs"]
    c = admin.post("/api/checkpoints").json()
    assert c["excluded"]["flagged"] == flag["records"]  # NFR-SEC-13 / B-RP-02
    assert lead.post(f"/api/review/flags/{flag['id']}", json={"decision": "Cleared", "reason": ""}).json()["code"] == "reason_required"
    done = lead.post(f"/api/review/flags/{flag['id']}", json={"decision": "Cleared", "reason": "Checked: bulk triage of a known scanner."}).json()
    assert done["status"] == "Cleared"
    c2 = admin.post("/api/checkpoints").json()
    assert "flagged" not in c2["excluded"] and c2["labels"] > c["labels"]
    assert lead.get("/api/review/summary").json()["open_flags"] == 0


def test_candidate_groups_need_two_checkpoints_and_a_reason(b1, api):
    admin, r1, _ = b1
    lead = api("senior01")
    admin.post(f"/api/rounds/{r1['id']}/close")
    admin.post("/api/checkpoints")
    assert all(g["status"] != "Candidate" for g in lead.get("/api/review/groups").json()["items"])  # one checkpoint only
    admin.post("/api/checkpoints")
    groups = lead.get("/api/review/groups").json()["items"]
    assert groups, "expected a recurring False Positive pattern in the B1 sample"
    g = groups[0]
    assert g["status"] == "Candidate" and g["alerts"] >= 20 and g["fp_labels"] >= 10 and g["checkpoints"] >= 2
    assert lead.post("/api/review/groups", json={"pattern": g["pattern"], "decision": "Approved", "reason": ""}).json()["code"] == "reason_required"
    assert lead.post("/api/review/groups", json={"pattern": g["pattern"], "decision": "Approved", "reason": "No threat in 2 checkpoints."}).status_code == 200
    after = lead.get("/api/review/groups").json()
    assert next(x for x in after["items"] if x["pattern"] == g["pattern"])["status"] == "Approved"
    assert after["recent"][0]["decision"] == "Approved"
    assert admin.get("/api/audit-log?event=Group approved").json()["total"] == 1  # also in the admin view (PUM 4.12.2)


def test_evaluation_rules_metrics_and_insights(b1, api):
    admin, r1, _ = b1
    lead = api("senior01")
    run = trained(admin, r1)
    admin.post(f"/api/models/{run['id']}/activate")
    assert lead.post("/api/evaluation/runs", json={"batch": "B2"}).json()["code"] == "no_ground_truth"
    up = lead.post("/api/evaluation/ground-truth", files={"file": ("gt.csv", GROUND_TRUTH.read_bytes(), "text/csv")}).json()
    assert up["matched"] > 0
    refused = {b: lead.post("/api/evaluation/runs", json={"batch": b}).json() for b in ("B0", "B1", "B5")}
    assert "pilot" in refused["B0"]["message"] and "trained on" in refused["B1"]["message"] and "freeze" in refused["B5"]["message"]
    result = lead.post("/api/evaluation/runs", json={"batch": "B2"})
    assert result.status_code == 201, result.text
    r = result.json()["results"]
    assert r["matched"] + r["unmatched"] == r["alerts"] and 0 < r["match_rate"] <= 1
    for cond in ("severity", "baseline", "adaptive"):
        m = r["metrics"][cond]
        assert m["precision20"] is None or 0 <= m["precision20"] <= 1
    assert r["severity1_demotions"] == 0  # severity-1 protection (C-RP-02)
    overview = lead.get("/api/evaluation").json()
    assert overview["runs"][0]["batch"] == "B2" and overview["ground_truth"]["matched"] == up["matched"]
    csv_text = lead.get(f"/api/evaluation/runs/{result.json()['id']}/export.csv").text
    assert "ground truth (independent of analyst feedback)" in csv_text and "Adaptive priority" in csv_text
    assert lead.get("/api/evaluation/learning-curve").json()["points"] == []  # B5 only, after the freeze
    assert api("analyst01").get("/api/evaluation").status_code == 403
    # ML Insights, Before / After, Analyst View, Heatmap on live data
    insights = lead.get("/api/insights/model").json()
    assert insights["model"]["version"] == "v1" and insights["leaves"] and len(insights["importance"]) == 8
    assert all(l["a_learned"] == 0 for l in insights["leaves"] if l["low_support"])
    ba = lead.get("/api/insights/before-after").json()
    assert ba["activation"]["version"] == "v1" and ba["rose"] + ba["fell"] + ba["same"] == ba["compared"]
    view = lead.get("/api/insights/analysts?source=simulated").json()
    assert sum(s["count"] for s in view["share"]) == view["total_alerts"] and view["per_analyst"]
    assert [s["label"] for s in view["share"]] == ["Confirmed Threat", "False Positive", "Needs Investigation", "Unclassified"]
    # C-AN-01: one range, alert time for the counts and save time for the activity
    empty = lead.get("/api/insights/analysts?from=2001-01-01&to=2001-01-02").json()
    assert empty["total_alerts"] == 0 and empty["decisions"] == 0 and not empty["per_analyst"]
    assert lead.get("/api/insights/analysts?from=2026-02-02&to=2026-02-01").status_code == 400
    overview = lead.get("/api/analytics/overview?from=2001-01-01&to=2001-01-07").json()
    assert overview["range_set"] and overview["total_alerts"] == 0 and overview["reviews_in_window"] == 0
    assert sum(overview["cards"].values()) == 0 and overview["all_alerts"] > 0
    heat = lead.get("/api/insights/heatmap").json()
    assert len(heat["rows"]) <= 20 and heat["zones"][-2:] == ["External", "Unknown"]
    alerts = [r["alerts"] for r in heat["rows"]]
    assert alerts == sorted(alerts, reverse=True)
    first = next(r for r in heat["rows"] if any(r["cells"].values()))
    zone = next(z for z, c in first["cells"].items() if c)
    cell = lead.get(f"/api/insights/heatmap?signature_id={first['signature_id']}&zone={zone}").json()["details"]
    assert cell["groups"]["resolved"] >= 1 and cell["by_round"]
