"""Write b1-feedback-sample.csv: simulated decisions for batch B1 (eve-sample-week.json), for the demo of
CSV import -> checkpoint -> model v1. Alerts are identified by flow_id + signature_id + timestamp, so the
file works before the EVE file is imported (alert IDs are only known after import).

    python sample_data/make_feedback_sample.py

The labels follow simple, documented rules per signature with some disagreement on purpose:
SSH scan / FTP brute force -> Confirmed Threat; TLS, APT and Windows Update -> False Positive;
.top DNS -> mostly False Positive, sometimes Policy violation; curl -> Needs Investigation."""
from __future__ import annotations

import csv
import json
import random
from pathlib import Path

HERE = Path(__file__).resolve().parent
RULES = {
    2002383: ("Confirmed Threat", "Confirmed malicious", "High"),
    2001219: ("Confirmed Threat", "Confirmed malicious", "High"),
    2013659: ("False Positive", "Internal admin tool", "Medium"),
    2013504: ("False Positive", "Authorised test", "High"),
    2002878: ("False Positive", "Internal admin tool", "High"),
    2013028: ("Needs Investigation", "Insufficient context", "Low"),
}
COLUMNS = ["flow_id", "signature_id", "timestamp", "analyst", "classification", "reason_code", "confidence", "notes"]


def decide(sid: int, rng: random.Random) -> tuple[str, str, str]:
    if sid == 2027758:  # .top DNS
        return ("Confirmed Threat", "Policy violation", "Medium") if rng.random() < 0.35 else ("False Positive", "Known scanner", "Medium")
    return RULES.get(sid, ("Needs Investigation", "Insufficient context", "Low"))


def build_rows(eve_path: Path = HERE / "eve-sample-week.json", seed: int = 7, share: float = 0.7) -> list[dict]:
    rng = random.Random(seed)
    alerts = []
    for line in eve_path.read_text(encoding="utf-8").splitlines():
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        sid = record.get("alert", {}).get("signature_id") if isinstance(record.get("alert"), dict) else None
        if record.get("event_type") == "alert" and isinstance(sid, int) and record.get("src_ip") != "not-an-ip":
            key = (record.get("flow_id"), sid, record["timestamp"])
            if key not in {a[:3] for a in alerts}:
                alerts.append(key)
    chosen = rng.sample(alerts, k=int(len(alerts) * share))
    rows = []
    for index, (flow, sid, ts) in enumerate(chosen):
        classification, reason, confidence = decide(sid, rng)
        analyst = "analyst01" if index % 2 == 0 else "analyst02"
        rows.append(dict(zip(COLUMNS, (flow, sid, ts, analyst, classification, reason, confidence, ""))))
        if rng.random() < 0.2:  # independent second review by the other analyst
            other = "analyst02" if analyst == "analyst01" else "analyst01"
            second = (classification, reason, confidence)
            if classification in ("Confirmed Threat", "False Positive") and rng.random() < 0.12:
                second = ("False Positive", "Authorised test", "Low") if classification == "Confirmed Threat" else ("Confirmed Threat", "Other", "Low")
            notes = "Second reviewer disagrees: pattern looks deliberate" if second[1] == "Other" else ""
            rows.append(dict(zip(COLUMNS, (flow, sid, ts, other, *second, notes))))
    return rows


def main() -> None:
    rows = build_rows()
    out = HERE / "b1-feedback-sample.csv"
    with out.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"{out.name}: {len(rows)} decisions")


if __name__ == "__main__":
    main()
