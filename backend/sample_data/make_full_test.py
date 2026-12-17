"""Write a test set that exercises every Data Import outcome and every review classification.

    python sample_data/make_full_test.py

Files (synthetic, CIC-IDS2017-style, Friday 07 Jul 2017, UTC):
  triagekite-full-test-eve.json          EVE JSON for Data Import
  triagekite-full-test-decisions.csv     decisions for Review Rounds → Import decisions (dev accounts analyst01 / analyst02)
  triagekite-full-test-decisions-docker.csv   same decisions for the Docker accounts analyst / lead

What the EVE file contains (expected import result):
  * 300 alerts: severities 1–3 (1 High, 2 Medium, 3 Low), 9 signatures, 7 categories, TCP/UDP/ICMP, IPv4 and IPv6
  * zones: Clients, Servers, Internal LAN, External, and 2 Unknown values (still imported)
  * a PortScan burst at 17:09–17:11 (red bars on the result chart) and a busy external source
  * 6 duplicates, 14 non-alert events (flow, dns, http, tls, fileinfo, stats, anomaly), 3 blank lines
  * 14 rejected lines (12 different reasons; the three timestamp problems share "Missing or invalid timestamp")
Every imported alert starts Unreviewed; statuses and classifications come from reviews (CSV or UI).
"""
from __future__ import annotations

import csv
import json
import random
from datetime import datetime, timedelta
from pathlib import Path

HERE = Path(__file__).resolve().parent
DAY = datetime(2017, 7, 7)
SIGS = {  # name: (sid, signature, category, severity, proto, app_proto, dest_port)
    "sqli": (2006446, "ET WEB_SERVER SQL Injection Attempt SELECT FROM", "Web Application Attack", 1, "TCP", "http", 80),
    "eternal": (2024218, "ET EXPLOIT Possible ETERNALBLUE MS17-010 Echo Request", "Attempted Administrator Privilege Gain", 1, "TCP", "smb", 445),
    "botnet": (2018959, "ET TROJAN Possible Bot Checkin", "A Network Trojan was detected", 1, "TCP", "http", 8080),
    "nmap": (2009582, "ET SCAN NMAP -sS window 1024", "Attempted Information Leak", 2, "TCP", None, 445),
    "ssh": (2001219, "ET SCAN Potential SSH Scan", "Attempted Information Leak", 2, "TCP", "ssh", 22),
    "dos": (2000006, "ET DOS Possible HTTP Slowloris Attempt", "Attempted Denial of Service", 2, "TCP", "http", 80),
    "selfsigned": (2013659, "ET POLICY Self Signed SSL Certificate", "Potential Corporate Privacy Violation", 3, "TCP", "tls", 443),
    "curl": (2013028, "ET POLICY curl User-Agent Outbound", "Attempted Information Leak", 3, "TCP", "http", 80),
    "ping": (2100384, "GPL ICMP_INFO PING", "Misc activity", 3, "ICMP", None, None),
}
EXTERNAL = ["172.16.0.1", "205.174.165.73", "52.115.167.40", "2001:db8:5::7"]
CLIENTS = [f"192.168.10.{n}" for n in (5, 8, 9, 14, 15, 19, 25)]
SERVERS = ["192.168.10.50", "192.168.10.51"]
LAN = ["192.168.10.100", "192.168.10.120"]


def alert(flow: int, when: datetime, key: str, src: str, dest: str, src_port: int | None = None) -> dict:
    sid, signature, category, severity, proto, app, dport = SIGS[key]
    record = {"timestamp": when.strftime("%Y-%m-%dT%H:%M:%S.%f") + "+0000", "flow_id": flow, "in_iface": "ens33",
              "event_type": "alert", "src_ip": src, "dest_ip": dest, "proto": proto,
              "alert": {"action": "allowed", "gid": 1, "signature_id": sid, "rev": 3, "signature": signature,
                        "category": category, "severity": severity}}
    if proto != "ICMP":
        record["src_port"], record["dest_port"] = src_port or 40000 + flow % 20000, dport
    if app:
        record["app_proto"] = app
    return record


def build_alerts(rng: random.Random) -> list[dict]:
    plan = []  # (minute offset from 08:00, signature, src, dest)
    for i in range(163):  # steady background 08:00–18:00 (163 + 135 below = 298 alerts)
        m = i * 600 / 163
        key = rng.choice(["selfsigned", "selfsigned", "curl", "ping", "ssh", "sqli", "dos", "botnet"])
        src, dest = {
            "selfsigned": (rng.choice(CLIENTS), "52.115.167.40"), "curl": (rng.choice(CLIENTS), "205.174.165.73"),
            "ping": (rng.choice(LAN), rng.choice(SERVERS)), "ssh": ("172.16.0.1", rng.choice(SERVERS)),
            "sqli": ("172.16.0.1", "192.168.10.50"), "dos": ("205.174.165.73", "192.168.10.50"),
            "botnet": (rng.choice(CLIENTS), "205.174.165.73"),
        }[key]
        plan.append((m + rng.random(), key, src, dest))
    for m in (180, 182, 185, 190, 233, 240):  # ETERNALBLUE wave, 11:00–12:00
        plan.append((m + rng.random(), "eternal", "172.16.0.1", rng.choice(SERVERS + CLIENTS)))
    for minute, count in ((549, 40), (550, 44), (551, 38)):  # PortScan burst 17:09–17:11
        plan += [(minute + i / count, "nmap", "172.16.0.1", rng.choice(SERVERS + CLIENTS)) for i in range(count)]
    for m in (546, 547, 548, 552, 553, 554):
        plan.append((m + 0.5, "nmap", "172.16.0.1", rng.choice(CLIENTS)))
    plan.append((300.2, "curl", "2001:db8:5::7", "2001:db8:5::1"))  # IPv6, External → External
    plan.sort()
    assert len(plan) == 298, len(plan)
    records = [alert(5000 + i, DAY.replace(hour=8) + timedelta(minutes=m), key, src, dest)
               for i, (m, key, src, dest) in enumerate(plan)]
    # Two alerts whose address cannot be parsed: imported with zone Unknown and listed in the summary
    records.append(alert(5900, DAY.replace(hour=14, minute=30, second=5), "ssh", "192.168.10.256", "192.168.10.50"))
    records.append(alert(5901, DAY.replace(hour=14, minute=31, second=9), "selfsigned", "192.168.10.9", "fe80::zz1"))
    return records


def rejected_lines() -> list[str]:
    good = alert(6000, DAY.replace(hour=9), "ssh", "172.16.0.1", "192.168.10.50")
    def variant(change):
        record = json.loads(json.dumps(good))
        change(record)
        return json.dumps(record)
    return [
        '{"timestamp": "2017-07-07T09:00:00.000000+0000", "event_type": "alert", "src_ip": "172.16.0.1",',  # malformed JSON
        '["not", "an", "object"]',                                                    # not a JSON object
        variant(lambda r: r.pop("event_type")),                                       # missing event_type
        variant(lambda r: r.update(timestamp="2017-13-40T25:00:00+0000")),            # invalid timestamp
        variant(lambda r: r.update(timestamp="2017-07-07T09:00:00")),                 # no time-zone offset
        variant(lambda r: r.pop("timestamp")),                                        # missing timestamp
        variant(lambda r: r.pop("alert")),                                            # missing alert object
        variant(lambda r: r["alert"].pop("signature_id")),                            # missing signature ID
        variant(lambda r: r["alert"].update(signature_id="2001219")),                 # signature ID as text
        variant(lambda r: r["alert"].update(severity=7)),                             # severity out of range
        variant(lambda r: r["alert"].pop("signature")),                               # missing signature
        variant(lambda r: r.pop("src_ip")),                                           # missing source address
        variant(lambda r: r.pop("proto")),                                            # missing protocol
        variant(lambda r: r.update(flow_id="abc")),                                   # flow_id not an integer
    ]


def non_alert_lines() -> list[str]:
    base = {"timestamp": "2017-07-07T10:15:00.000000+0000", "flow_id": 7000, "src_ip": "192.168.10.5", "dest_ip": "8.8.8.8", "proto": "UDP"}
    kinds = ["flow", "dns", "dns", "http", "http", "tls", "tls", "fileinfo", "stats", "anomaly", "flow", "dns", "netflow", "smb"]
    return [json.dumps({**base, "flow_id": 7000 + i, "event_type": kind}) for i, kind in enumerate(kinds)]


def build_decisions(alerts: list[dict], first: str, second: str, lead: str) -> list[dict]:
    """Decisions covering every classification, reason code and confidence, every review status, revisions,
    agreement, conflicts, a Senior Analyst reopen, and some rows the importer must refuse.
    Keyed by flow_id + signature_id + timestamp. The optional status column is the review status the analyst
    set with that decision; a blank status leaves it unchanged (Unreviewed after import)."""
    by_sig: dict[int, list[dict]] = {}
    for record in alerts:
        if record["src_ip"] != "192.168.10.256":
            by_sig.setdefault(record["alert"]["signature_id"], []).append(record)
    def key(record): return {"flow_id": record["flow_id"], "signature_id": record["alert"]["signature_id"], "timestamp": record["timestamp"]}
    def row(record, analyst, classification, reason, confidence="", notes="", status=None):
        if status is None:  # by default: resolved decisions → Reviewed, Needs Investigation → In Review
            status = "In Review" if classification == "Needs Investigation" else "Reviewed"
        return {**key(record), "analyst": analyst, "classification": classification, "reason_code": reason,
                "confidence": confidence, "notes": notes, "status": status}
    s = lambda name, i: by_sig[SIGS[name][0]][i]  # noqa: E731
    rows = [
        # Confirmed Threat, every reason code and confidence
        row(s("sqli", 0), first, "Confirmed Threat", "Confirmed malicious", "High", "UNION SELECT in the URI from 172.16.0.1"),
        row(s("eternal", 0), first, "Confirmed Threat", "Confirmed malicious", "High"),
        row(s("botnet", 0), first, "Confirmed Threat", "Policy violation", "Medium", "Unapproved remote access tool"),
        row(s("dos", 0), first, "Confirmed Threat", "Other", "Low", "Slow HTTP headers; matches the Slowloris run"),
        # False Positive, every reason code
        row(s("selfsigned", 0), first, "False Positive", "Internal admin tool", "Medium"),
        row(s("curl", 0), first, "False Positive", "Authorised test", "High", "Scheduled health check", "In Review"),
        row(s("ping", 0), first, "False Positive", "Known scanner", ""),
        row(s("selfsigned", 1), first, "False Positive", "Other", "Low", "Lab device with its own certificate"),
        # Needs Investigation, both reason codes
        row(s("curl", 1), first, "Needs Investigation", "Insufficient context", "Low"),
        row(s("ssh", 0), first, "Needs Investigation", "Other", "Medium", "Need the auth logs from the server"),
        # Revision: the same analyst changes their own decision (Needs Investigation → Confirmed Threat)
        row(s("ssh", 1), first, "Needs Investigation", "Insufficient context", "Low"),
        row(s("ssh", 1), first, "Confirmed Threat", "Confirmed malicious", "High", "Auth log shows 400 failed logins"),
        # Independent review that agrees
        row(s("nmap", 0), first, "Confirmed Threat", "Confirmed malicious", "High"),
        row(s("nmap", 0), second, "Confirmed Threat", "Confirmed malicious", "Medium", status=""),
        # Conflict: Confirmed Threat against False Positive (a Senior Analyst can adjudicate after the round closes)
        row(s("eternal", 1), first, "Confirmed Threat", "Confirmed malicious", "High"),
        row(s("eternal", 1), second, "False Positive", "Authorised test", "Medium", "Patch-check scanner from IT", ""),
        row(s("selfsigned", 2), first, "False Positive", "Internal admin tool", "Medium"),
        row(s("selfsigned", 2), second, "Confirmed Threat", "Policy violation", "Low", "Certificate not in the inventory", ""),
        # Needs Investigation from one reviewer, resolved by the other: not a conflict
        row(s("curl", 2), first, "Needs Investigation", "Insufficient context", "Low"),
        row(s("curl", 2), second, "False Positive", "Authorised test", "High"),
    ]
    # A larger block of ordinary decisions, so Analytics and the round report have volume
    rng = random.Random(11)
    simple = {"sqli": ("Confirmed Threat", "Confirmed malicious"), "botnet": ("Confirmed Threat", "Confirmed malicious"),
              "dos": ("Confirmed Threat", "Confirmed malicious"), "selfsigned": ("False Positive", "Internal admin tool"),
              "ping": ("False Positive", "Known scanner"), "curl": ("False Positive", "Authorised test"),
              "nmap": ("Confirmed Threat", "Confirmed malicious")}
    for name, (classification, reason) in simple.items():
        for record in by_sig[SIGS[name][0]][3:9]:
            rows.append(row(record, rng.choice([first, second]), classification, reason, rng.choice(["Low", "Medium", "High", ""]),
                            status=rng.choice(["Reviewed", "Reviewed", "In Review", ""])))
    # Status rules: an analyst cannot reopen a Reviewed alert (refused); a Senior Analyst can (→ In Review)
    rows.append(row(s("sqli", 0), first, "Confirmed Threat", "Confirmed malicious", "Medium", status="In Review"))
    rows.append(row(s("sqli", 0), lead, "Confirmed Threat", "Confirmed malicious", "High", "Reopened to check the WAF logs", "In Review"))
    # Rows the importer must refuse, each listed with its reason
    bad = s("ping", 1)
    rows += [
        row(bad, "nobody", "False Positive", "Known scanner"),                         # unknown analyst
        row(bad, first, "Malicious", "Confirmed malicious"),                           # not a classification
        row(bad, first, "False Positive", "Confirmed malicious"),                      # reason does not fit
        row(bad, first, "Confirmed Threat", "Other"),                                  # Other without a note
        row(bad, first, "False Positive", "Known scanner", "Very high"),               # bad confidence
        {**row(bad, first, "False Positive", "Known scanner"), "flow_id": 999999},      # alert not in this batch
        row(bad, first, "False Positive", "Known scanner", status="Done"),             # not a review status
    ]
    return rows


def main() -> None:
    rng = random.Random(2017)
    alerts = build_alerts(rng)
    lines = [json.dumps(a) for a in alerts]
    for index, line in enumerate(rejected_lines()):  # spread problems through the file
        lines.insert(20 + index * 19, line)
    for index, line in enumerate(non_alert_lines()):
        lines.insert(10 + index * 21, line)
    for record in (alerts[3], alerts[40], alerts[41], alerts[120], alerts[200], alerts[250]):  # exact duplicates
        lines.insert(len(lines) - 5, json.dumps(record))
    for position in (60, 140, 230):
        lines.insert(position, "")
    (HERE / "triagekite-full-test-eve.json").write_text("\n".join(lines) + "\n", encoding="utf-8")
    columns = ["flow_id", "signature_id", "timestamp", "analyst", "classification", "reason_code", "confidence", "notes", "status"]
    for suffix, first, second, lead in (("", "analyst01", "analyst02", "senior01"), ("-docker", "analyst", "lead", "lead")):
        with open(HERE / f"triagekite-full-test-decisions{suffix}.csv", "w", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=columns)
            writer.writeheader()
            writer.writerows(build_decisions(alerts, first, second, lead))
    print(f"{len(alerts)} alerts, {len(lines)} lines written")


if __name__ == "__main__":
    main()
