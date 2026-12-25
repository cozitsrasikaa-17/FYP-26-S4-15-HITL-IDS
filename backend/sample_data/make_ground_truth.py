"""Write eve-sample-ground-truth.csv: a synthetic stand-in for LYCOS-IDS2017 ground-truth labels, for the Evaluation
demo only (the real evaluation uses the LYCOS labels of the replayed corpus). One row per alert of the sample EVE files,
matched by flow_id. The labels are synthetic: fixed rules with some noise, not real LYCOS labels.
SSH scan, FTP brute force and the LOIC HTTP flood (the DDoS of CIC-IDS2017 Friday) -> malicious;
.top DNS -> malicious 30% of the time; curl -> malicious 50%; everything else -> benign.

    python sample_data/make_ground_truth.py"""
from __future__ import annotations

import csv
import json
import random
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES = ("eve-sample-week.json", "eve-sample-b2.json")
MALICIOUS = {2002383, 2001219, 2012048}  # SSH scan, FTP brute force, LOIC HTTP flood
SHARE = {2027758: 0.3, 2013028: 0.5}


def main() -> None:
    rng = random.Random(11)
    rows = []
    for name in FILES:
        for line in (HERE / name).read_text(encoding="utf-8").splitlines():
            try:
                record = json.loads(line)
            except json.JSONDecodeError:
                continue
            alert = record.get("alert") or {}
            if record.get("event_type") != "alert" or not record.get("flow_id"):
                continue
            sid = int(alert.get("signature_id", 0))
            # As in the first version, no random draw for SSH scan and FTP brute force, so the noisy .top and curl
            # labels stay exactly as before; only the LOIC rule is new.
            draw = None if sid in (2002383, 2001219) else rng.random()
            malicious = sid in MALICIOUS or (draw is not None and draw < SHARE.get(sid, 0.0))
            rows.append({"flow_id": record["flow_id"], "src_ip": record.get("src_ip"), "src_port": record.get("src_port"),
                         "dest_ip": record.get("dest_ip"), "dest_port": record.get("dest_port"),
                         "label": "malicious" if malicious else "benign"})
    with (HERE / "eve-sample-ground-truth.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=["flow_id", "src_ip", "src_port", "dest_ip", "dest_port", "label"])
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(rows)} rows, {sum(r['label'] == 'malicious' for r in rows)} malicious")


if __name__ == "__main__":
    main()
