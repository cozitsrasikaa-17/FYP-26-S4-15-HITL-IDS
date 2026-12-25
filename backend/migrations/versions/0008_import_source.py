"""approved import source (A01-FR07) and import provenance: Security Onion and Suricata versions, ruleset and replay
procedure (A01-FR08, NFR-INT-06)

Revision ID: 0008
Revises: 0007
"""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "import_sources",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("version", sa.String(length=16), nullable=False, unique=True),
        sa.Column("source", sa.String(length=255), nullable=False),
        sa.Column("security_onion_version", sa.String(length=64), nullable=True),
        sa.Column("suricata_version", sa.String(length=64), nullable=True),
        sa.Column("ruleset", sa.String(length=200), nullable=True),
        sa.Column("replay_procedure", sa.String(length=500), nullable=True),
        sa.Column("created_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    with op.batch_alter_table("imports", recreate="never") as batch:
        batch.add_column(sa.Column("source_version", sa.String(length=16), nullable=True))
        batch.add_column(sa.Column("security_onion_version", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("suricata_version", sa.String(length=64), nullable=True))
        batch.add_column(sa.Column("ruleset", sa.String(length=200), nullable=True))
        batch.add_column(sa.Column("replay_procedure", sa.String(length=500), nullable=True))
    dialect = op.get_bind().dialect.name
    if dialect == "postgresql":
        op.execute("CREATE TRIGGER import_sources_append_only BEFORE UPDATE OR DELETE ON import_sources "
                   "FOR EACH ROW EXECUTE FUNCTION tk_refuse_change();")
    elif dialect == "sqlite":
        for action in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER import_sources_no_{action.lower()} BEFORE {action} ON import_sources "
                       f"BEGIN SELECT RAISE(ABORT, 'append-only table import_sources: {action} refused'); END;")


def downgrade() -> None:
    op.drop_table("import_sources")
    with op.batch_alter_table("imports", recreate="never") as batch:
        batch.drop_column("replay_procedure")
        batch.drop_column("ruleset")
        batch.drop_column("suricata_version")
        batch.drop_column("security_onion_version")
        batch.drop_column("source_version")
