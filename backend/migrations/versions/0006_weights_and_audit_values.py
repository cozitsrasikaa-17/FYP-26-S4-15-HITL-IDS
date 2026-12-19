"""scoring-weight versions in the database (C-SC-02) and before → after values on audit entries (PUM 4.12.2)

Revision ID: 0006
Revises: 0005
"""
import os
from pathlib import Path

from alembic import op
import sqlalchemy as sa
import yaml

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "weight_versions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("version", sa.String(length=16), nullable=False, unique=True),
        sa.Column("severity", sa.Float(), nullable=False),
        sa.Column("category", sa.Float(), nullable=False),
        sa.Column("recurrence", sa.Float(), nullable=False),
        sa.Column("created_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    # The first version holds the weights that earlier imports used (config/params.yaml, P-10).
    path = Path(os.environ.get("TK_PARAMS_FILE", Path(__file__).resolve().parents[2] / "config" / "params.yaml"))
    params = yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else {}
    w = params.get("baseline", {}).get("weights", {"severity": 0.6, "category": 0.25, "recurrence": 0.15})
    op.get_bind().execute(
        sa.text("INSERT INTO weight_versions (version, severity, category, recurrence, created_by) VALUES (:v, :s, :c, :r, 'System')"),
        {"v": str(params.get("version", "w1")), "s": float(w["severity"]), "c": float(w["category"]), "r": float(w["recurrence"])})
    dialect = op.get_bind().dialect.name
    if dialect == "postgresql":
        op.execute("CREATE TRIGGER weight_versions_append_only BEFORE UPDATE OR DELETE ON weight_versions "
                   "FOR EACH ROW EXECUTE FUNCTION tk_refuse_change();")
    elif dialect == "sqlite":
        for action in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER weight_versions_no_{action.lower()} BEFORE {action} ON weight_versions "
                       f"BEGIN SELECT RAISE(ABORT, 'append-only table weight_versions: {action} refused'); END;")
    with op.batch_alter_table("audit_events", recreate="never") as batch:
        batch.add_column(sa.Column("before", sa.String(length=120), nullable=True))
        batch.add_column(sa.Column("after", sa.String(length=120), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("audit_events", recreate="never") as batch:
        batch.drop_column("after")
        batch.drop_column("before")
    op.drop_table("weight_versions")
