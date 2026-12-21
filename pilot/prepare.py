"""Rebuild the team pilot from original EVE lines. No database writes."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile


def prepare(archive):
    seen = set()
    rows = []
    with zipfile.ZipFile(archive) as z, z.open("original-prefix-eve/Tuesday/eve.json") as stream:
        for line in stream:
            event = json.loads(line)
            if event.get("event_type") != "alert":
                continue
            fields = ("timestamp", "src_ip", "dest_ip", "src_port", "dest_port", "proto")
            if any(event.get(field) is None for field in fields):
                continue
            key = (event.get("flow_id"), event["alert"]["signature_id"], event["timestamp"])
            if key in seen:
                continue
            seen.add(key)
            rows.append(line)
            if len(rows) == 10000:
                break
    data = b"".join(rows)
    receipt = json.loads(Path(__file__).with_name("live-tuesday-10k-result.json").read_text())
    if len(rows) != 10000 or hashlib.sha256(data).hexdigest() != receipt["hash"]:
        raise SystemExit("Pilot mismatch. Check the original team archive. No file written.")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    data = prepare(parser.parse_args().archive)
    output = Path("Tuesday-10000.jsonl")
    if output.exists():
        if output.read_bytes() != data:
            raise SystemExit("Different file already exists. Move it before retrying.")
    else:
        with output.open("xb") as handle:
            handle.write(data)
    print("Verified 10,000 records for B0", output.resolve())
