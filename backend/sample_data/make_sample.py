"""Write two small, reproducible Suricata EVE JSON files shaped like CIC-IDS2017 alerts.

    python sample_data/make_sample.py

eve-sample-week.json  03-04 Jul 2017 (no batch: reviews are "Live")
eve-sample-b2.json    07 Jul 2017 (imported as batch B2 by the demo seed, reviewed in blind round R2)

Both files deliberately contain a few lines the importer must handle: non-alert events, malformed
JSON, a record without a signature ID, a duplicate, and an address that is not an IP."""
from __future__ import annotations

import json
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent
ATTACKER = "172.16.0.1"
WEB, SRV2, DNS = "192.168.10.50", "192.168.10.51", "192.168.10.3"
CLIENTS = ["192.168.10.5", "192.168.10.8", "192.168.10.9", "192.168.10.14", "192.168.10.15", "192.168.10.19", "192.168.10.25"]

SIGS = {
    "ssh": (2001219, "ET SCAN Potential SSH Scan", "Attempted Information Leak", 2, "TCP", 22, "ssh"),
    "ftp": (2002383, "ET SCAN Potential FTP Brute-Force attempt", "Unsuccessful User Privilege Gain", 1, "TCP", 21, "ftp"),
    "nmap": (2009582, "ET SCAN NMAP -sS window 1024", "Attempted Information Leak", 2, "TCP", 445, None),
    "vnc": (2009346, "ET SCAN Potential VNC Scan 5900-5920", "Attempted Information Leak", 2, "TCP", 5901, None),
    "mssql": (2010935, "ET SCAN Suspicious inbound to MSSQL port 1433", "Potentially Bad Traffic", 2, "TCP", 1433, None),
    "loic": (2012048, "ET DOS Possible LOIC HTTP flood", "Attempted Denial of Service", 1, "TCP", 80, "http"),
    "top": (2027758, "ET DNS Query for .top Domain", "Potentially Bad Traffic", 2, "UDP", 53, "dns"),
    "curl": (2013028, "ET POLICY curl User-Agent Outbound", "Attempted Information Leak", 2, "TCP", 80, "http"),
    "apt": (2013504, "ET POLICY GNU/Linux APT User-Agent Outbound", "Not Suspicious Traffic", 3, "TCP", 80, "http"),
    "tls": (2013659, "ET POLICY Self Signed SSL Certificate", "Potential Corporate Privacy Violation", 3, "TCP", 443, "tls"),
    "winupd": (2002878, "ET POLICY Windows Update User-Agent", "Not Suspicious Traffic", 3, "TCP", 443, "tls"),
}


def ts(t: datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%S.%f") + "+0000"


def alert(rng, t, key, src, dst, flow):
    sid, sig, cat, sev, proto, dport, app = SIGS[key]
    record = {"timestamp": ts(t), "flow_id": flow, "in_iface": "eth0", "event_type": "alert", "src_ip": src,
              "src_port": rng.randint(32768, 60999) if proto == "TCP" else rng.randint(1024, 65000),
              "dest_ip": dst, "dest_port": dport, "proto": proto,
              "alert": {"action": "allowed", "gid": 1, "signature_id": sid, "rev": rng.randint(2, 9), "signature": sig,
                        "category": cat, "severity": sev}}
    if app:
        record["app_proto"] = app
    return record


def day(rng, date: datetime, bursts: list[tuple[int, int, str, str]], background: int, flow_start: int) -> list[dict]:
    rows, flow = [], flow_start
    for hour in range(24):
        for _ in range(rng.randint(max(0, background - 2), background + 2)):
            key = rng.choice(["top", "curl", "apt", "tls", "winupd", "tls", "apt"])
            src = rng.choice(CLIENTS)
            dst = DNS if key == "top" else f"{rng.randint(13, 104)}.{rng.randint(0, 255)}.{rng.randint(0, 255)}.{rng.randint(1, 254)}"
            rows.append(alert(rng, date + timedelta(hours=hour, seconds=rng.randint(0, 3599)), key, src, dst, flow))
            flow += rng.randint(1000, 90000)
    for hour, count, key, target in bursts:
        for _ in range(count):
            rows.append(alert(rng, date + timedelta(hours=hour, seconds=rng.randint(0, 3599)), key, ATTACKER, target, flow))
            flow += rng.randint(1000, 90000)
    return rows


def noise(rng, date: datetime) -> list[dict]:
    rows = []
    for i in range(8):
        t = date + timedelta(hours=rng.randint(0, 23), seconds=rng.randint(0, 3599))
        rows.append({"timestamp": ts(t), "flow_id": 9000 + i, "event_type": rng.choice(["flow", "dns", "stats"]),
                     "src_ip": rng.choice(CLIENTS), "dest_ip": DNS, "proto": "UDP"})
    return rows


def write(path: Path, alerts: list[dict], extras: list[dict], date: datetime) -> None:
    lines = [json.dumps(r, separators=(",", ":")) for r in sorted(alerts + extras, key=lambda r: r["timestamp"])]
    lines.insert(5, '{"timestamp": "' + ts(date) + '", "event_type": "alert", "alert": {')  # malformed JSON
    broken = dict(alerts[3]); broken["alert"] = {k: v for k, v in alerts[3]["alert"].items() if k != "signature_id"}
    broken["timestamp"] = ts(date + timedelta(minutes=1))
    lines.insert(9, json.dumps(broken, separators=(",", ":")))  # missing signature ID
    duplicate = next(line for line in lines[20:] if '"event_type":"alert"' in line)
    lines.insert(14, duplicate)  # an exact duplicate alert
    odd = dict(alerts[7]); odd["src_ip"] = "not-an-ip"; odd["flow_id"] = 7777; odd["timestamp"] = ts(date + timedelta(minutes=2))
    lines.append(json.dumps(odd, separators=(",", ":")))  # imported with zone Unknown
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"{path.name}: {len(lines)} lines")


def main() -> None:
    rng = random.Random(2017)
    mon = datetime(2017, 7, 3, tzinfo=timezone.utc)
    tue = datetime(2017, 7, 4, tzinfo=timezone.utc)
    fri = datetime(2017, 7, 7, tzinfo=timezone.utc)
    week = day(rng, mon, [(16, 30, "tls", WEB), (17, 18, "top", DNS)], 3, 1_000_000_000_000_000) + \
        day(rng, tue, [(0, 25, "ftp", WEB), (1, 14, "ftp", WEB), (9, 40, "ftp", WEB), (14, 45, "ssh", WEB), (15, 20, "ssh", WEB)],
            3, 1_200_000_000_000_000)
    friday = day(rng, fri, [(9, 60, "nmap", WEB), (10, 20, "vnc", SRV2), (13, 55, "nmap", SRV2), (13, 12, "mssql", SRV2),
                            (15, 40, "loic", WEB), (16, 18, "loic", WEB)], 3, 1_500_000_000_000_000)
    write(OUT / "eve-sample-week.json", week, noise(rng, mon), mon)
    write(OUT / "eve-sample-b2.json", friday, noise(rng, fri), fri)


if __name__ == "__main__":
    main()
