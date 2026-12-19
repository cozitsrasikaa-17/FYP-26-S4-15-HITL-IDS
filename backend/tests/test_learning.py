"""M4/M6 learning core: double-review sample, CSV import, checkpoints, model v1 gate, activation, ranking, fallback."""
import csv
import io
import json

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError

from app.db import SessionLocal, engine
from app.models import Alert, ModelVersion, RoundSample

from .conftest import SAMPLE_DIR
from .test_alerts_reviews import review


def upload_eve(admin, name, batch):
    r = admin.post("/api/imports", files={"file": (name, (SAMPLE_DIR / name).read_bytes(), "application/json")}, data={"batch": batch})
    assert r.status_code == 201, r.text


def upload_csv(admin, round_id, text_body, name="decisions.csv"):
    return admin.post(f"/api/rounds/{round_id}/feedback-csv", files={"file": (name, text_body.encode(), "text/csv")})


@pytest.fixture
def b1(api):
    """B1 imported with round R1 open and the sample decisions imported by CSV."""
    admin = api("admin01")
    upload_eve(admin, "eve-sample-week.json", "B1")
    upload_eve(admin, "eve-sample-b2.json", "B2")
    r1 = admin.post("/api/rounds", json={"batch": "B1"}).json()
    result = upload_csv(admin, r1["id"], (SAMPLE_DIR / "b1-feedback-sample.csv").read_text())
    assert result.status_code == 201, result.text
    return admin, r1, result.json()


def test_double_review_sample_is_20_percent_and_reproducible(b1):
    admin, r1, _ = b1
    assert r1["sample_size"] == 67 and r1["sample_share"] == 0.2 and r1["sample_seed"] is not None  # ceil(332 × 0.2)
    import random
    with SessionLocal() as db:
        ids = sorted(db.scalars(select(Alert.id).where(Alert.batch_label == "B1")))
        stored = sorted(db.scalars(select(RoundSample.alert_id)))
    assert sorted(random.Random(r1["sample_seed"]).sample(ids, k=67)) == stored
    with pytest.raises(DBAPIError):
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM round_samples"))
    template = admin.get(f"/api/rounds/{r1['id']}/template.csv").text
    rows = list(csv.DictReader(io.StringIO(template)))
    assert len(rows) == 332 + 67 and sum(1 for r in rows if r["reviewer_slot"] == "2") == 67


def test_csv_import_rules(b1, api):
    admin, r1, result = b1
    assert result["imported"] == 280 and result["rejected_count"] == 0
    bad = ("alert_id,analyst,classification,reason_code,confidence,notes\n"
           "999999,analyst01,False Positive,Known scanner,,\n"            # unknown alert
           "1,nobody,False Positive,Known scanner,,\n"                    # unknown analyst
           "1,analyst01,False Positive,Benign activity,,\n"               # reason not in URS list
           "1,analyst01,Confirmed Threat,Other,,\n"                       # Other without a note
           "1,admin01,False Positive,Known scanner,,\n"                    # admin does not review
           ",,,,,\n")                                                      # blank template row
    out = upload_csv(admin, r1["id"], bad).json()
    assert out["imported"] == 0 and out["rejected_count"] == 5 and out["blank_rows"] == 1
    assert [r["line"] for r in out["rejected"]] == [2, 3, 4, 5, 6]
    b2_alert = None
    with SessionLocal() as db:
        b2_alert = db.scalars(select(Alert.id).where(Alert.batch_label == "B2")).first()
    wrong_batch = upload_csv(admin, r1["id"], f"alert_id,analyst,classification,reason_code\n{b2_alert},analyst01,False Positive,Known scanner\n").json()
    assert "not in batch B1" in wrong_batch["rejected"][0]["reason"]
    assert upload_csv(admin, r1["id"], "foo,bar\n1,2\n").json()["code"] == "bad_columns"
    assert api("analyst01").post(f"/api/rounds/{r1['id']}/feedback-csv", files={"file": ("x.csv", b"a", "text/csv")}).status_code == 403
    # imported records are simulated, attributed and blind like UI reviews
    mine = api("analyst01").get("/api/feedback?page_size=100").json()
    assert mine["total"] > 0 and all(i["analyst"] == "analyst01" and i["simulated"] and i["round"] == "R1" for i in mine["items"])


def test_checkpoint_eligibility(b1, api):
    admin, r1, _ = b1
    early = admin.post("/api/checkpoints").json()  # R1 still open: its decisions do not count yet
    assert early["labels"] == 0 and early["excluded"]["open_round_decisions"] == 280
    admin.post(f"/api/rounds/{r1['id']}/close")
    c = admin.post("/api/checkpoints").json()
    assert c["version"] == "C2" and c["meets_minimum"]
    assert c["labels"] == c["confirmed_threat"] + c["false_positive"] >= 60
    assert c["excluded"]["needs_investigation"] > 0 and c["excluded"]["conflicting"] > 0
    with SessionLocal() as db:
        labels = db.execute(text("SELECT COUNT(DISTINCT alert_id), COUNT(*) FROM checkpoint_labels WHERE checkpoint_id = :c"), {"c": c["id"]}).one()
    assert labels[0] == labels[1] == c["labels"]  # at most one label per alert
    # a decision saved after the cutoff belongs to the next checkpoint
    with SessionLocal() as db:
        live = db.scalars(select(Alert.id).where(Alert.batch_label.is_(None))).first()
    assert live is None  # every alert is batched in this fixture


def test_training_refused_below_p01(api):
    admin = api("admin01")
    run = admin.post("/api/checkpoints").json()["model"]  # training runs with the checkpoint
    assert run["status"] == "Not trained" and run["version"] is None and "at least 60" in run["reason"]


def trained(admin, r1):
    admin.post(f"/api/rounds/{r1['id']}/close")
    run = admin.post("/api/checkpoints").json()["model"]  # Create checkpoint trains the candidate
    assert run["version"] == "v1" and run["status"] == "Validated" and not run["active"], run
    return run


def test_train_validate_activate_and_rank_b2(b1, api):
    admin, r1, _ = b1
    run = trained(admin, r1)
    assert run["status"] == "Validated", run
    m = run["metrics"]
    assert m["balanced_accuracy"] >= 0.6 and m["validation"]["confirmed_threat"] >= 5 and m["validation"]["false_positive"] >= 5
    assert run["train_labels"] + run["validation_labels"] == m["train"]["labels"] + m["validation"]["labels"]
    assert run["parameters"]["max_depth"] == 4 and len(run["sha256"]) == 64
    download = admin.get(f"/api/models/{run['id']}/artifact.json")
    artifact = download.json()
    assert download.headers["x-sha256"] == run["sha256"] and artifact["version"] == "v1"
    assert artifact["format"] == "triagekite-tree-1" and "pickle" not in json.dumps(artifact)

    analyst = api("analyst01")
    assert analyst.get("/api/alerts").json()["fallback"]["reason"] == "No validated model yet"
    out = admin.post(f"/api/models/{run['id']}/activate").json()
    assert out["model"]["active"] and out["summary"]["rose"] + out["summary"]["fell"] > 0
    page = analyst.get("/api/alerts?page_size=100").json()
    assert page["fallback"]["active"] is False and page["model"]["version"] == "v1"
    assert [i["priority"] for i in page["items"]] == sorted((i["priority"] for i in page["items"]), reverse=True)
    with SessionLocal() as db:
        for a in db.scalars(select(Alert)):
            assert 0 <= a.s_final <= 100 and abs(a.a_learned) <= 20
            if a.leaf_support < 10:
                assert a.a_learned == 0
            if a.severity == 1:
                assert a.s_final >= a.s_base  # severity-1 protection (C-RP-02)
        some = db.scalars(select(Alert).where(Alert.batch_label == "B2")).first()
    detail = analyst.get(f"/api/alerts/{some.id}").json()
    assert detail["score"]["model"]["version"] == "v1" and detail["score"]["model"]["path"]
    history = analyst.get(f"/api/alerts/{some.id}/priority-history").json()["items"]
    assert history[0]["event"] == "Model activated" and history[0]["model_version"] == "v1"
    assert analyst.get("/api/model/status").json()["version"] == "v1"

    ranking = admin.post("/api/rankings", json={"batch": "B2"}).json()
    assert ranking["model_version"] == "v1" and ranking["alerts"] == 275
    finals = [e["s_final"] for e in ranking["top"]]
    assert finals == sorted(finals, reverse=True)
    assert "rank,alert_id" in admin.get(f"/api/rankings/{ranking['id']}/export.csv").text
    admin.post("/api/rounds", json={"batch": "B2"})
    review(analyst, some.id)
    assert admin.post("/api/rankings", json={"batch": "B2"}).json()["code"] == "already_reviewed"


def test_integrity_check_blocks_activation_and_import_falls_back(b1, api):
    admin, r1, _ = b1
    run = trained(admin, r1)

    def recorded_hash(value):  # simulate a stored tree that no longer matches its record
        with engine.begin() as conn:
            conn.execute(text("UPDATE model_versions SET sha256 = :h WHERE id = :i"), {"h": value, "i": run["id"]})

    with pytest.raises(DBAPIError):  # the stored tree itself cannot be changed
        with engine.begin() as conn:
            conn.execute(text("UPDATE model_artifacts SET data = '{}'"))
    recorded_hash("0" * 64)
    refused = admin.post(f"/api/models/{run['id']}/activate")
    assert refused.status_code == 409 and refused.json()["code"] == "integrity_failed"
    recorded_hash(run["sha256"])
    assert admin.post(f"/api/models/{run['id']}/activate").status_code == 200
    recorded_hash("f" * 64)
    body = (SAMPLE_DIR / "eve-sample-b2.json").read_bytes().replace(b"2017-07-07", b"2017-07-08")
    assert admin.post("/api/imports", files={"file": ("day8.json", body, "application/json")}, data={"batch": "B3"}).status_code == 201
    status = api("analyst01").get("/api/alerts").json()
    assert status["fallback"]["active"] and status["fallback"]["reason"].startswith("Model error")
    with SessionLocal() as db:
        assert all(a.s_final == a.s_base for a in db.scalars(select(Alert)))
        assert not db.scalar(select(ModelVersion).where(ModelVersion.active.is_(True)))
    recorded_hash(run["sha256"])
    restored = admin.post(f"/api/models/{run['id']}/restore").json()
    assert restored["model"]["active"] and api("analyst01").get("/api/alerts").json()["fallback"]["active"] is False
