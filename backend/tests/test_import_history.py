"""Check that a second import never duplicates history from the first."""
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Alert, PriorityRecord, StatusChange


def test_initial_history_across_batches(imported):
    with SessionLocal() as db:
        alerts = db.scalars(select(Alert).order_by(Alert.id)).all()
        assert {a.batch_label for a in alerts} == {"B1", "B2"}
        statuses = db.scalars(select(StatusChange).order_by(StatusChange.alert_id)).all()
        scores = db.scalars(select(PriorityRecord).order_by(PriorityRecord.alert_id)).all()
        for a, status, score in zip(alerts, statuses, scores, strict=True):
            assert a.id == status.alert_id == score.alert_id
            assert (status.previous, status.new, status.username) == (None, "Unreviewed", "System")
            assert status.time == score.time
            assert score.event == "Imported"
            for field in ("s_base", "a_learned", "s_final", "model_version", "weights_version"):
                assert getattr(score, field) == getattr(a, field)
