"""Approved alert source (A01-FR07) and import provenance (A01-FR08, NFR-INT-06)."""
import json

from sqlalchemy import select

from app.db import SessionLocal
from app.models import AuditEvent, ImportBatch

from .test_wireframe_apis import eve, upload

DETAIL = {"source": "Security Onion Import Node 3.x · CIC-IDS2017 replay", "security_onion_version": "3.0.0",
          "suricata_version": "7.0.8", "ruleset": "ET Open 2024-11-12", "replay_procedure": "tcpreplay, Friday PCAP, host-only network"}


def test_default_source_then_admin_saves_a_version(api):
    admin = api("admin01")
    first = admin.get("/api/import-source").json()
    assert first["current"]["version"] is None and first["current"]["source"].startswith("Security Onion Import Node")
    assert first["current"]["suricata_version"] is None and first["versions"] == []

    saved = admin.post("/api/import-source", json={"version": None, **DETAIL})
    assert saved.status_code == 201 and saved.json()["version"] == "s1" and saved.json()["suricata_version"] == "7.0.8"
    with SessionLocal() as db:
        entry = db.scalar(select(AuditEvent).where(AuditEvent.event == "Import source saved"))
        assert entry.username == "admin01" and entry.after == "s1" and "Suricata 7.0.8" in entry.detail

    # Nothing changed, an empty name and a stale page are refused.
    assert admin.post("/api/import-source", json={"version": "s1", **DETAIL}).json()["code"] == "no_changes"
    assert admin.post("/api/import-source", json={"version": "s1", **{**DETAIL, "source": "  "}}).json()["code"] == "source_required"
    assert admin.post("/api/import-source", json={"version": None, **{**DETAIL, "ruleset": "x"}}).json()["code"] == "stale_version"
    assert admin.post("/api/import-source", json={"version": "s1", **{**DETAIL, "ruleset": "x" * 201}}).status_code == 400
    again = admin.post("/api/import-source", json={"version": "s1", **{**DETAIL, "suricata_version": "7.0.9"}})
    assert again.status_code == 201 and again.json()["version"] == "s2"
    listing = admin.get("/api/import-source").json()
    assert [v["version"] for v in listing["versions"]] == ["s2", "s1"] and listing["versions"][0]["current"]


def test_only_the_system_admin_can_read_or_change_the_source(api):
    for username in ("analyst01", "senior01"):
        other = api(username)
        assert other.get("/api/import-source").status_code == 403
        assert other.post("/api/import-source", json={"version": None, **DETAIL}).status_code == 403


def test_each_import_keeps_the_provenance_in_force_when_it_ran(api):
    admin = api("admin01")
    assert upload(admin, "a.json", eve(1).encode(), "B1").status_code == 201
    admin.post("/api/import-source", json={"version": None, **DETAIL})
    second = upload(admin, "b.json", eve(2, minute=5).encode(), "B1").json()
    admin.post("/api/import-source", json={"version": "s1", **{**DETAIL, "suricata_version": "8.0.0"}})

    assert second["source_version"] == "s1" and second["suricata_version"] == "7.0.8"
    assert second["security_onion_version"] == "3.0.0" and second["ruleset"] == "ET Open 2024-11-12"
    items = {i["file_name"]: i for i in admin.get("/api/imports").json()["items"]}
    assert items["a.json"]["source_version"] is None and items["a.json"]["suricata_version"] is None  # before any version was recorded
    assert items["b.json"]["suricata_version"] == "7.0.8"  # the later change does not rewrite it

    analyst = api("analyst01")
    listing = analyst.get("/api/alerts?order=newest&page_size=5").json()["items"]
    detail = analyst.get(f"/api/alerts/{listing[0]['id']}").json()
    assert detail["provenance"]["suricata_version"] == "7.0.8" and detail["provenance"]["replay_procedure"].startswith("tcpreplay")


def test_a_source_field_on_the_upload_is_ignored(api):
    admin = api("admin01")
    response = admin.post("/api/imports", files={"file": ("x.json", eve(3).encode(), "application/json")},
                          data={"batch": "B1", "source": "Some other tool"})
    assert response.status_code == 201 and response.json()["source"].startswith("Security Onion Import Node")
    with SessionLocal() as db:
        assert db.scalar(select(ImportBatch.source)).startswith("Security Onion Import Node")
