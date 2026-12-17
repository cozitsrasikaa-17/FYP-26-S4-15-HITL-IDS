"""APIs behind the wireframe pages: Network Zones (09), Data Import result (08), Feedback History chart (24),
Alert Details source activity (17) and the status timeline (20)."""
import json

import pytest
from sqlalchemy import select, text

from app.db import SessionLocal
from app.models import Alert, AuditEvent

from .conftest import SAMPLE_DIR
from .test_alerts_reviews import first_alert, review


def upload(admin, name, content, batch="B1"):
    return admin.post("/api/imports", files={"file": (name, content, "application/json")}, data={"batch": batch})


def eve(flow, src="172.16.0.1", dest="192.168.10.50", minute=0, sid=2009582):
    return json.dumps({"timestamp": f"2017-07-07T17:{minute:02d}:11.000000+0000", "flow_id": flow, "event_type": "alert",
                       "src_ip": src, "src_port": 51234, "dest_ip": dest, "dest_port": 445, "proto": "TCP",
                       "alert": {"signature_id": sid, "signature": "ET SCAN NMAP -sS window 1024", "category": "Attempted Information Leak", "severity": 2}})


def test_network_zones_versions_apply_only_to_later_imports(api):
    admin = api("admin01")
    zones = admin.get("/api/zones").json()
    assert zones["version"] == "z1" and {r["zone"] for r in zones["ranges"]} >= {"Clients", "Servers"}
    assert api("analyst01").get("/api/zones").status_code == 403

    assert upload(admin, "one.json", eve(1).encode()).status_code == 201  # 192.168.10.50 → Servers under z1
    ranges = [r for r in zones["ranges"] if r["zone"] != "Servers"] + [{"cidr": "192.168.10.48/28", "zone": "Database servers"},
                                                                      {"cidr": "10.20.0.0/16", "zone": "Lab"}]
    bad = [
        ({"cidr": "192.168.10.50/28", "zone": "X"}, "invalid_cidr"),     # host bits set
        ({"cidr": "nonsense", "zone": "X"}, "invalid_cidr"),
        ({"cidr": "10.9.0.0/16", "zone": "External"}, "reserved_zone"),
        ({"cidr": "10.9.0.0/16", "zone": "<script>"}, "invalid_zone"),
        (ranges[0], "duplicate_cidr"),
    ]
    for extra, code in bad:
        refused = admin.post("/api/zones", json={"version": "z1", "ranges": ranges + [extra]})
        assert refused.status_code == 400 and refused.json()["code"] == code, (extra, refused.text)
    assert admin.post("/api/zones", json={"version": "z1", "ranges": zones["ranges"]}).json()["code"] == "no_changes"

    saved = admin.post("/api/zones", json={"version": "z1", "ranges": ranges}).json()
    assert saved["version"] == "z2"
    assert {h["change"] for h in saved["history"] if h["version"] == "z2"} == {
        "Added 10.20.0.0/16 → Lab", "Changed 192.168.10.48/28: Servers → Database servers"}
    stale = admin.post("/api/zones", json={"version": "z1", "ranges": ranges[:-1]})
    assert stale.status_code == 409

    assert upload(admin, "two.json", eve(2).encode()).status_code == 201
    with SessionLocal() as db:
        zones_by_flow = dict(db.execute(select(Alert.flow_id, Alert.dest_zone)).all())
        assert zones_by_flow == {"1": "Servers", "2": "Database servers"}  # the earlier alert keeps its zone
        assert db.scalar(select(AuditEvent).where(AuditEvent.event == "Network zones changed")).target == "Zone map z2"
        with pytest.raises(Exception):  # versions are append-only
            db.execute(text("UPDATE zone_maps SET ranges = '[]'"))
            db.commit()
    imports = admin.get("/api/imports").json()["items"]
    assert [i["zone_map_version"] for i in imports] == ["z2", "z1"]
    after = admin.get("/api/zones").json()
    assert {p["zone"]: p["alerts"] for p in after["per_zone"]} == {"Servers": 1, "Database servers": 1}


def test_import_result_details(api):
    admin = api("admin01")
    lines = [eve(i, minute=i % 20) for i in range(40)] + [eve(100 + i, minute=9) for i in range(25)]  # burst at 17:09
    lines += ['{"event_type": "alert", "timestamp": "2017-13-40T25:00"}', "{not json", eve(999, src="192.168.10.256")]
    result = upload(admin, "burst.json", "\n".join(lines).encode()).json()
    fields = {i["reason"]: i["field"] for i in result["issues"]}
    assert fields["Malformed JSON"] == "(whole line)" and fields["Missing or invalid timestamp"] == "timestamp"
    assert all(len(i["excerpt"]) <= 61 for i in result["issues"])
    assert result["unknown_zone_values"] == [{"line": 68, "field": "src_ip", "value": "192.168.10.256"}]
    activity = result["activity"]
    assert len(activity["minutes"]) == 20 and activity["peak"]["count"] == 27
    assert activity["bursts"] and activity["bursts"][0]["start"].startswith("2017-07-07T17:09")
    assert result["all_alerts"] == 66
    detail = admin.get(f"/api/imports/{result['id']}").json()
    assert detail["activity"] == activity


def test_feedback_history_decisions_per_day(imported, api):
    a1, a2, lead = api("analyst01"), api("analyst02"), api("senior01")
    alert_id = first_alert()
    review(a1, alert_id, "Confirmed Threat", "Confirmed malicious")
    review(a2, alert_id, "False Positive", "Known scanner")
    review(a1, first_alert() + 1, "Needs Investigation", "Insufficient context")
    daily = lead.get("/api/feedback").json()["daily"]
    assert len(daily) == 7
    today = daily[-1]
    assert (today["Confirmed Threat"], today["False Positive"], today["Needs Investigation"], today["conflicting"]) == (1, 1, 1, 2)
    assert a1.get("/api/feedback?classification=False%20Positive").json()["daily"][-1]["Confirmed Threat"] == 0


def test_source_activity_and_status_timeline(imported, api):
    analyst = api("analyst01")
    alert_id = first_alert()
    activity = analyst.get(f"/api/alerts/{alert_id}/source-activity").json()
    assert len(activity["hours"]) == 24 and activity["total"] >= 1
    assert activity["hours"][activity["hour_of_alert"]]["count"] >= 1
    assert all(h["burst"] == (h["count"] > activity["threshold"]) for h in activity["hours"])
    timeline = analyst.get(f"/api/alerts/{alert_id}/status-history").json()["items"]
    assert timeline[0]["event"] == "Imported" and timeline[0]["user"] == "System"


def test_week_sample_has_named_fields(api):
    admin = api("admin01")
    result = upload(admin, "week.json", (SAMPLE_DIR / "eve-sample-week.json").read_bytes()).json()
    assert {i["field"] for i in result["issues"]} <= {"(whole line)", "timestamp", "alert", "alert.signature_id", "src_ip",
                                                      "dest_ip", "proto", "alert.severity", "alert.signature", "event_type"}


def test_batch_is_required_and_severity_is_1_to_3(api):
    admin = api("admin01")
    refused = upload(admin, "nobatch.json", eve(1).encode(), batch="")
    assert refused.status_code == 400 and refused.json()["code"] == "batch_required"
    record = json.loads(eve(2))
    record["alert"]["severity"] = 4
    result = upload(admin, "sev4.json", (eve(1) + "\n" + json.dumps(record)).encode()).json()
    assert result["imported"] == 1 and result["issues"][0]["reason"] == "alert.severity is out of range"
    assert result["issues"][0]["field"] == "alert.severity"
    assert api("analyst01").get("/api/alerts?severity=4").status_code == 422
