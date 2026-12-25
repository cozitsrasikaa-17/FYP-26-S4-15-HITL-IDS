"""P-29: the activity-outlier rule shared by every activity chart (display only, never used for scoring)."""
from __future__ import annotations

import statistics
from collections.abc import Sequence

from .config import settings


def rule() -> dict:
    p = settings.params["activity_outlier"]
    return {"mad_multiplier": float(p["mad_multiplier"]), "min_mad": float(p["min_mad"])}


def threshold(values: Sequence[float]) -> dict:
    """median + k × max(MAD, min_mad) of the values, with the median and MAD it used. Counts above it are outliers."""
    r = rule()
    median = statistics.median(values)
    mad = statistics.median(abs(v - median) for v in values)
    return {"median": median, "mad": mad, "threshold": round(median + r["mad_multiplier"] * max(mad, r["min_mad"]), 1)}
