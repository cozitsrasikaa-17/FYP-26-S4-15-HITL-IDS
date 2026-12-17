"""Network Zones (System Admin, A-IN-06, PUM 4.3.3): subnet ranges → zone labels. Each save adds a new map
version; it applies only to later imports and never rewrites alerts already imported."""
from __future__ import annotations

import ipaddress
import json
import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db, iso
from ..deps import ADMIN, audit, require_roles
from ..errors import ApiError
from ..models import Alert, User, ZoneMapVersion
from ..scoring import zone_map

router = APIRouter(prefix="/api/zones", tags=["zones"])
LABEL = re.compile(r"[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}")
RESERVED = {"external", "unknown"}
MAX_RANGES = 200


class RangeIn(BaseModel):
    cidr: str = Field(max_length=64)
    zone: str = Field(max_length=64)


class ZonesIn(BaseModel):
    ranges: list[RangeIn] = Field(max_length=MAX_RANGES)
    version: str  # the version the page was showing; a newer save in between is refused


def versions(db: Session) -> list[ZoneMapVersion]:
    return list(db.scalars(select(ZoneMapVersion).order_by(ZoneMapVersion.id.desc())))


def check(ranges: list[RangeIn]) -> list[dict]:
    clean, seen = [], set()
    for number, item in enumerate(ranges, start=1):
        text, label = item.cidr.strip(), item.zone.strip()
        try:
            network = ipaddress.ip_network(text, strict=True)
        except ValueError:
            try:
                fixed = ipaddress.ip_network(text, strict=False)
            except ValueError:
                raise ApiError(400, "invalid_cidr", f"Row {number}: '{text}' is not a subnet in CIDR form, "
                               "for example 192.168.10.32/28.") from None
            raise ApiError(400, "invalid_cidr", f"Row {number}: '{text}' has host bits set. Did you mean {fixed}?") from None
        if str(network) in seen:
            raise ApiError(400, "duplicate_cidr", f"Row {number}: {network} is listed twice.")
        if not LABEL.fullmatch(label):
            raise ApiError(400, "invalid_zone", f"Row {number}: a zone label has 1–40 letters, digits, spaces, dots, "
                           "dashes or underscores, starting with a letter or digit.")
        if label.lower() in RESERVED:
            raise ApiError(400, "reserved_zone", f"Row {number}: External and Unknown are assigned automatically.")
        seen.add(str(network))
        clean.append({"cidr": str(network), "zone": label})
    return clean


def describe(old: list[dict], new: list[dict]) -> list[str]:
    before, after = {r["cidr"]: r["zone"] for r in old}, {r["cidr"]: r["zone"] for r in new}
    changes = [f"Added {cidr} → {after[cidr]}" for cidr in after if cidr not in before]
    changes += [f"Changed {cidr}: {before[cidr]} → {after[cidr]}" for cidr in after if cidr in before and before[cidr] != after[cidr]]
    changes += [f"Removed {cidr} → {before[cidr]}" for cidr in before if cidr not in after]
    return changes


@router.get("")
def zones(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    current = zone_map(db)
    rows = versions(db)
    ranges = json.loads(rows[0].ranges) if rows else [{"cidr": str(n), "zone": z} for n, z in current.ranges]
    counts = dict(db.execute(select(Alert.dest_zone, func.count()).group_by(Alert.dest_zone)).all())
    per_zone = sorted(({"zone": zone, "alerts": count} for zone, count in counts.items()), key=lambda r: -r["alerts"])
    history = [{"time": iso(v.created_at), "by": v.created_by, "change": change, "version": v.version,
                "applies_to": "Later imports"} for v in rows for change in json.loads(v.changes)]
    return {
        "version": current.version, "ranges": [{**r, "alerts": counts.get(r["zone"], 0)} for r in ranges],
        "external": counts.get("External", 0), "unknown": counts.get("Unknown", 0),
        "per_zone": per_zone, "total": sum(counts.values()), "history": history[:100],
    }


@router.post("")
def save_zones(body: ZonesIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    rows = versions(db)
    current_version = rows[0].version if rows else zone_map(db).version
    if body.version != current_version:
        raise ApiError(409, "zones_changed", f"The map was saved as {current_version} in the meantime. "
                       "Reload the page and make your changes again.")
    old = json.loads(rows[0].ranges) if rows else [{"cidr": str(n), "zone": z} for n, z in zone_map(db).ranges]
    new = check(body.ranges)
    changes = describe(old, new)
    if not changes:
        raise ApiError(400, "no_changes", "Nothing changed, so no new version was saved.")
    number = 1 + max((int(v.version[1:]) for v in rows if v.version[1:].isdigit()), default=0)
    version = f"z{number}"
    db.add(ZoneMapVersion(version=version, ranges=json.dumps(new), changes=json.dumps(changes), created_by=admin.username))
    audit(db, "Network zones changed", user=admin, target=f"Zone map {version}", before=current_version, after=version,
          detail=f"{current_version} → {version} · " + "; ".join(changes) + " · applies to later imports only")
    db.commit()
    return zones(admin, db)
