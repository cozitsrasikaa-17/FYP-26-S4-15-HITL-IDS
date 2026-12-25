"""priority overrides (C-RP-04), Needs Investigation assignments (B-FH-03), recurring-group decisions (C-AV-08) and
flagged feedback (NFR-SEC-13, B-RP-02)

Revision ID: 0007
Revises: 0006
"""
from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None
APPEND_ONLY = ("assignments", "group_decisions", "feedback_flags", "flag_decisions", "ground_truth_files", "ground_truth",
               "evaluation_runs")


def upgrade() -> None:
    with op.batch_alter_table("alerts", recreate="never") as batch:
        batch.add_column(sa.Column("override_priority", sa.Float(), nullable=True))
        batch.add_column(sa.Column("override_reason", sa.String(length=300), nullable=True))
        batch.add_column(sa.Column("override_by", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("override_at", sa.DateTime(), nullable=True))
    with op.batch_alter_table("priority_records", recreate="never") as batch:
        batch.add_column(sa.Column("override", sa.Float(), nullable=True))
        batch.add_column(sa.Column("reason", sa.String(length=300), nullable=True))
        batch.add_column(sa.Column("username", sa.String(length=64), nullable=True))
    op.create_table(
        "assignments",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("alert_id", sa.Integer(), sa.ForeignKey("alerts.id"), nullable=False, index=True),
        sa.Column("analyst_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("analyst_username", sa.String(length=64), nullable=False),
        sa.Column("assigned_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    op.create_table(
        "group_decisions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("pattern", sa.String(length=300), nullable=False, index=True),
        sa.Column("signature_id", sa.BigInteger(), nullable=False),
        sa.Column("src_zone", sa.String(length=64), nullable=False),
        sa.Column("protocol", sa.String(length=16), nullable=False),
        sa.Column("decision", sa.String(length=16), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("alerts", sa.Integer(), nullable=False),
        sa.Column("fp_labels", sa.Integer(), nullable=False),
        sa.Column("decided_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    op.create_table(
        "feedback_flags",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=16), nullable=False, unique=True),
        sa.Column("rule", sa.String(length=32), nullable=False),
        sa.Column("reviewer", sa.String(length=64), nullable=False, index=True),
        sa.Column("pattern", sa.String(length=300), nullable=False),
        sa.Column("records", sa.Text(), nullable=False),
        sa.Column("raised_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    op.create_table(
        "flag_decisions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("flag_id", sa.Integer(), sa.ForeignKey("feedback_flags.id"), nullable=False, index=True),
        sa.Column("decision", sa.String(length=16), nullable=False),
        sa.Column("reason", sa.String(length=500), nullable=False),
        sa.Column("decided_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    # Evaluation (C-EV-01 to C-EV-03): ground-truth labels kept apart from analyst feedback, and recorded runs.
    op.create_table(
        "ground_truth_files",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("file_name", sa.String(length=255), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("rows", sa.Integer(), nullable=False),
        sa.Column("matched", sa.Integer(), nullable=False),
        sa.Column("ambiguous", sa.Integer(), nullable=False),
        sa.Column("uploaded_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    op.create_table(
        "ground_truth",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("file_id", sa.Integer(), sa.ForeignKey("ground_truth_files.id"), nullable=False),
        sa.Column("alert_id", sa.Integer(), sa.ForeignKey("alerts.id"), nullable=False, index=True),
        sa.Column("label", sa.String(length=16), nullable=False),
        sa.Column("matched_by", sa.String(length=16), nullable=False),
    )
    op.create_table(
        "evaluation_runs",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("batch", sa.String(length=8), nullable=False),
        sa.Column("model_version", sa.String(length=16), nullable=True),
        sa.Column("weights_version", sa.String(length=32), nullable=False),
        sa.Column("ground_truth_file", sa.Integer(), sa.ForeignKey("ground_truth_files.id"), nullable=False),
        sa.Column("results", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    dialect = op.get_bind().dialect.name
    for table in APPEND_ONLY:
        if dialect == "postgresql":
            op.execute(f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
                       "FOR EACH ROW EXECUTE FUNCTION tk_refuse_change();")
        elif dialect == "sqlite":
            for action in ("UPDATE", "DELETE"):
                op.execute(f"CREATE TRIGGER {table}_no_{action.lower()} BEFORE {action} ON {table} "
                           f"BEGIN SELECT RAISE(ABORT, 'append-only table {table}: {action} refused'); END;")


def downgrade() -> None:
    for table in ("evaluation_runs", "ground_truth", "ground_truth_files", "flag_decisions", "feedback_flags",
                  "group_decisions", "assignments"):
        op.drop_table(table)
    with op.batch_alter_table("priority_records", recreate="never") as batch:
        batch.drop_column("username")
        batch.drop_column("reason")
        batch.drop_column("override")
    with op.batch_alter_table("alerts", recreate="never") as batch:
        batch.drop_column("override_at")
        batch.drop_column("override_by")
        batch.drop_column("override_reason")
        batch.drop_column("override_priority")
