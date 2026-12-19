"""queue order changes only on Refresh (C-AV-06): the scoring time each user last applied, and an index to find re-scores

Revision ID: 0009
Revises: 0008
"""
from alembic import op
import sqlalchemy as sa

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users", recreate="never") as batch:
        batch.add_column(sa.Column("queue_seen_at", sa.DateTime(), nullable=True))
    op.create_index("ix_priority_records_event_time", "priority_records", ["event", "time"])


def downgrade() -> None:
    op.drop_index("ix_priority_records_event_time", table_name="priority_records")
    with op.batch_alter_table("users", recreate="never") as batch:
        batch.drop_column("queue_seen_at")
