"""network zones stored in the database, one append-only version per save (A-IN-06)

Revision ID: 0005
Revises: 0004
"""
import json
import os
from pathlib import Path

from alembic import op
import sqlalchemy as sa
import yaml

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "zone_maps",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("version", sa.String(length=16), nullable=False, unique=True),
        sa.Column("ranges", sa.Text(), nullable=False),
        sa.Column("changes", sa.Text(), nullable=False),
        sa.Column("created_by", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
    )
    # The first version is the map that earlier imports used (config/zones.yaml).
    path = Path(os.environ.get("TK_ZONES_FILE", Path(__file__).resolve().parents[2] / "config" / "zones.yaml"))
    config = yaml.safe_load(path.read_text(encoding="utf-8")) if path.is_file() else {}
    ranges = [{"cidr": str(r["cidr"]), "zone": str(r["zone"])} for r in config.get("ranges", [])]
    op.get_bind().execute(
        sa.text("INSERT INTO zone_maps (version, ranges, changes, created_by) VALUES (:v, :r, :c, 'System')"),
        {"v": str(config.get("version", "z1")), "r": json.dumps(ranges),
         "c": json.dumps([f"Initial map from config/zones.yaml ({len(ranges)} ranges)"])})
    dialect = op.get_bind().dialect.name
    if dialect == "postgresql":
        op.execute("CREATE TRIGGER zone_maps_append_only BEFORE UPDATE OR DELETE ON zone_maps "
                   "FOR EACH ROW EXECUTE FUNCTION tk_refuse_change();")
    elif dialect == "sqlite":
        for action in ("UPDATE", "DELETE"):
            op.execute(f"CREATE TRIGGER zone_maps_no_{action.lower()} BEFORE {action} ON zone_maps "
                       f"BEGIN SELECT RAISE(ABORT, 'append-only table zone_maps: {action} refused'); END;")


def downgrade() -> None:
    op.drop_table("zone_maps")
