from pathlib import Path
from sqlalchemy import select
from app.db import SessionLocal
from app.models import Alert, SystemState
import json
import os


def test_split_pilot(api):
    admin = api("admin01")
    url = "/api/rounds/split-pilot"
    assert api("analyst01").post(url, json={}).status_code == 403
    assert admin.post(url, json={}).status_code == 409
    for i in range(2):
        if os.environ.get("PILOT_TEST_FOLDER"):
            data = (Path(os.environ["PILOT_TEST_FOLDER"]) / f"CIC2017-three-days-part{i+1}.jsonl").read_bytes()
        else:
            data = b"\n".join(json.dumps(dict(event_type="alert", timestamp="2017-07-04T12:00:00Z",
                flow_id=5000*i+j+1, proto="TCP", src_ip="10.1.1.1", dest_ip="10.1.1.2",
                alert=dict(signature_id=10, signature="test", severity=3))).encode() for j in range(5000))
        result = admin.post("/api/imports", files={"file": (f"{i}.jsonl", data,"application/json")}, data={"batch":f"B{i}"})
        assert result.json()["imported"] == 5000
        assert admin.post("/api/rounds",json={"batch":f"B{i}"}).status_code == 201
    with SessionLocal() as db:
        alert = db.scalar(select(Alert).where(Alert.batch_label=="B0"))
        aid = alert.id
        alert.review_status = "In Review"
        db.commit()
    res = admin.post(url,json={})
    assert res.json() == dict(B0=1000,B1=2000,B2=2000,B3=2000,B4=2000,B5=1000),res.text
    with SessionLocal() as db:
        assert db.get(Alert,aid).batch_label=="B0"
        assert len(json.loads(db.get(SystemState,"pilot_split_v1").value)["original"])==10000
        flows = set(db.scalars(select(Alert.flow_id).where(Alert.batch_label=="B5")))
        assert flows.isdisjoint(db.scalars(select(Alert.flow_id).where(Alert.batch_label!="B5")))
    assert sorted(r["sample_size"] for r in admin.get("/api/rounds").json()["items"])==[200,400]
    assert admin.post(url,json={}).status_code==409
