"""model artifacts stored in the database (append-only), so hosted instances without a lasting disk can score

Revision ID: 0004
Revises: 0003
"""
import hashlib
import os
from pathlib import Path

from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "model_artifacts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("model_version_id", sa.Integer(), sa.ForeignKey("model_versions.id"), nullable=False, unique=True),
        sa.Column("data", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    bind = op.get_bind()
    # One-time copy of model files written by earlier versions (backend/data/models/vN.json).
    folder = Path(os.environ.get("TK_MODELS_DIR", Path(__file__).resolve().parents[2] / "data" / "models"))
    rows = bind.execute(sa.text("SELECT id, version, artifact_path, sha256 FROM model_versions "
                                "WHERE version IS NOT NULL")).mappings().all()
    for row in rows:
        path = folder / (row["artifact_path"] or "")
        if row["artifact_path"] and path.is_file():
            data = path.read_bytes()
            if hashlib.sha256(data).hexdigest() == row["sha256"]:  # copy only unaltered files
                bind.execute(sa.text("INSERT INTO model_artifacts (model_version_id, data, sha256) VALUES (:m, :d, :s)"),
                             {"m": row["id"], "d": data.decode(), "s": row["sha256"]})
    dialect = bind.dialect.name
    if dialect == "postgresql":
        op.execute("CREATE TRIGGER model_artifacts_append_only BEFORE UPDATE OR DELETE ON model_artifacts "
                   "FOR EACH ROW EXECUTE FUNCTION tk_refuse_change();")
    elif dialect == "sqlite":
        for action in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER model_artifacts_no_{action.lower()} BEFORE {action} ON model_artifacts "
                       f"BEGIN SELECT RAISE(ABORT, 'append-only table model_artifacts: {action} refused'); END;")


def downgrade() -> None:
    op.drop_table("model_artifacts")
