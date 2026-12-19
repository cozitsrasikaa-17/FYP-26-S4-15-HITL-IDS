"""Network zones (A-IN-06) and the baseline score S_base (C-SC-01, P-10)."""
from __future__ import annotations

import ipaddress

from .config import settings


class ZoneMap:
    def __init__(self, config: dict):
        self.version = str(config.get("version", "z?"))
        ranges = [(ipaddress.ip_network(r["cidr"], strict=False), str(r["zone"])) for r in config.get("ranges", [])]
        self.ranges = sorted(ranges, key=lambda item: -item[0].prefixlen)  # most specific first

    def zone(self, ip: str | None) -> str:
        try:
            address = ipaddress.ip_address((ip or "").strip())
        except ValueError:
            return "Unknown"
        for network, zone in self.ranges:
            if address.version == network.version and address in network:
                return zone
        return "External"


def zone_map(db=None) -> ZoneMap:
    """The latest saved zone map (Network Zones page); config/zones.yaml until the first save."""
    if db is not None:
        import json

        from sqlalchemy import select

        from .models import ZoneMapVersion
        latest = db.scalar(select(ZoneMapVersion).order_by(ZoneMapVersion.id.desc()).limit(1))
        if latest is not None:
            return ZoneMap({"version": latest.version, "ranges": json.loads(latest.ranges)})
    return ZoneMap(settings.zones)


def current_weights(db) -> tuple[str, dict]:
    """The latest saved weights version (Scoring Weights page, C-SC-02); params.yaml until migration 0006 seeds w1."""
    from sqlalchemy import select

    from .models import WeightVersion
    latest = db.scalar(select(WeightVersion).order_by(WeightVersion.id.desc()).limit(1)) if db is not None else None
    if latest is None:
        return str(settings.params["version"]), dict(settings.params["baseline"]["weights"])
    return latest.version, latest.weights


def weights_of(db, version: str | None) -> dict:
    """The weights a given version used, so an alert is always explained with the weights it was scored with."""
    from sqlalchemy import select

    from .models import WeightVersion
    row = db.scalar(select(WeightVersion).where(WeightVersion.version == version)) if version else None
    return row.weights if row else dict(settings.params["baseline"]["weights"])


def baseline(severity: int, category: str, recurrence_count: int, params: dict | None = None) -> dict:
    """S_base = 100 × (w_sev·mapped severity + w_cat·category weight + w_rec·recurrence).
    Contributions are rounded first so that they always add up to the stored S_base."""
    p = (params or settings.params)["baseline"]
    w = p["weights"]
    sev = float(p["severity_map"].get(severity, p["severity_map"].get(str(severity), 0.0)))
    cat = float(p["category_weights"].get(category, p["default_category_weight"]))
    rec = min(recurrence_count / float(p["recurrence_cap"]), 1.0)
    parts = {
        "severity": round(100 * w["severity"] * sev, 1),
        "category": round(100 * w["category"] * cat, 1),
        "recurrence": round(100 * w["recurrence"] * rec, 1),
    }
    return {
        "severity_factor": sev, "category_factor": cat, "recurrence_factor": round(rec, 4),
        "s_base": round(sum(parts.values()), 1), "contributions": parts,
    }


def explain(alert, weights: dict | None = None) -> list[dict]:
    w = weights or settings.params["baseline"]["weights"]
    rows = [
        ("Mapped severity", f"Suricata severity {alert.severity}", alert.severity_factor, w["severity"]),
        ("Category weight", alert.category, alert.category_factor, w["category"]),
        ("Recurrence", f"{alert.recurrence_count} earlier alert(s) with this signature in 24 h", alert.recurrence_factor, w["recurrence"]),
    ]
    return [{"name": n, "input": i, "factor": f, "weight": wt, "contribution": round(100 * wt * f, 1)} for n, i, f, wt in rows]
