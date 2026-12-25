"""learning core: double-review samples, CSV source, checkpoints, model versions, batch rankings

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

NEW_APPEND_ONLY = ("round_samples", "checkpoints", "checkpoint_labels", "ranking_entries")


def upgrade() -> None:
    # Plain ADD COLUMN (no table rebuild), so the append-only triggers on feedback stay in place.
    op.add_column("feedback", sa.Column("source", sa.String(length=8), nullable=False, server_default="ui"))
    op.add_column("review_rounds", sa.Column("sample_seed", sa.BigInteger(), nullable=True))
    op.add_column("review_rounds", sa.Column("sample_share", sa.Float(), nullable=True))
    for name, column_type in (("s_final", sa.Float()), ("s_final_raw", sa.Float()), ("prev_s_final", sa.Float()),
                              ("a_learned", sa.Float()), ("a_raw", sa.Float()), ("p_threat", sa.Float()),
                              ("leaf_id", sa.Integer()), ("leaf_support", sa.Integer()), ("model_version", sa.String(length=16))):
        op.add_column("alerts", sa.Column(name, column_type, nullable=True))
    op.execute("UPDATE alerts SET s_final = s_base")
    # The application always writes s_final; it stays nullable so SQLite needs no table rebuild
    # (a rebuild would drop the alerts table that append-only tables reference).
    op.create_index("ix_alerts_s_final", "alerts", ["s_final"])

    op.create_table(
        "round_samples",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("round_id", sa.Integer(), sa.ForeignKey("review_rounds.id"), nullable=False, index=True),
        sa.Column("alert_id", sa.Integer(), sa.ForeignKey("alerts.id"), nullable=False, index=True),
    )
    op.create_table(
        "checkpoints",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("version", sa.String(length=16), nullable=False, unique=True),
        sa.Column("cutoff", sa.DateTime(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("labels", sa.Integer(), nullable=False),
        sa.Column("confirmed_threat", sa.Integer(), nullable=False),
        sa.Column("false_positive", sa.Integer(), nullable=False),
        sa.Column("excluded", sa.Text(), nullable=False),
    )
    op.create_table(
        "checkpoint_labels",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("checkpoint_id", sa.Integer(), sa.ForeignKey("checkpoints.id"), nullable=False, index=True),
        sa.Column("alert_id", sa.Integer(), sa.ForeignKey("alerts.id"), nullable=False),
        sa.Column("label", sa.String(length=32), nullable=False),
        sa.Column("feedback_id", sa.Integer(), sa.ForeignKey("feedback.id"), nullable=False),
    )
    op.create_table(
        "model_versions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("version", sa.String(length=16), nullable=True, unique=True),
        sa.Column("checkpoint_id", sa.Integer(), sa.ForeignKey("checkpoints.id"), nullable=False),
        sa.Column("status", sa.String(length=48), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("train_labels", sa.Integer(), nullable=False),
        sa.Column("validation_labels", sa.Integer(), nullable=False),
        sa.Column("metrics", sa.Text(), nullable=False),
        sa.Column("parameters", sa.Text(), nullable=False),
        sa.Column("artifact_path", sa.String(length=255), nullable=True),
        sa.Column("sha256", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("activated_at", sa.DateTime(), nullable=True),
    )
    op.create_table(
        "batch_rankings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch_label", sa.String(length=8), nullable=False, index=True),
        sa.Column("model_version", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("created_by", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("alerts", sa.Integer(), nullable=False),
    )
    op.create_table(
        "ranking_entries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ranking_id", sa.Integer(), sa.ForeignKey("batch_rankings.id"), nullable=False, index=True),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.Column("alert_id", sa.Integer(), sa.ForeignKey("alerts.id"), nullable=False),
        sa.Column("severity", sa.Integer(), nullable=False),
        sa.Column("s_base", sa.Float(), nullable=False),
        sa.Column("s_final", sa.Float(), nullable=False),
    )
    op.create_table(
        "system_state",
        sa.Column("key", sa.String(length=64), primary_key=True),
        sa.Column("value", sa.Text(), nullable=False),
    )
    _guards(NEW_APPEND_ONLY)


def _guards(tables) -> None:
    dialect = op.get_bind().dialect.name
    for table in tables:
        if dialect == "postgresql":
            op.execute(f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
                       f"FOR EACH ROW EXECUTE FUNCTION tk_refuse_change();")
        elif dialect == "sqlite":
            for action in ("UPDATE", "DELETE"):
                op.execute(f"CREATE TRIGGER {table}_no_{action.lower()} BEFORE {action} ON {table} "
                           f"BEGIN SELECT RAISE(ABORT, 'append-only table {table}: {action} refused'); END;")


def downgrade() -> None:
    for table in ("system_state", "ranking_entries", "batch_rankings", "model_versions", "checkpoint_labels",
                  "checkpoints", "round_samples"):
        op.drop_table(table)
    op.drop_index("ix_alerts_s_final", table_name="alerts")
    with op.batch_alter_table("alerts") as batch_op:
        for name in ("model_version", "leaf_support", "leaf_id", "p_threat", "a_raw", "a_learned", "prev_s_final",
                     "s_final_raw", "s_final"):
            batch_op.drop_column(name)
    op.drop_column("review_rounds", "sample_share")
    op.drop_column("review_rounds", "sample_seed")
    op.drop_column("feedback", "source")
