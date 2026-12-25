"""Exercise the actual queue predicate against isolated SQLite rows."""
import pytest
from sqlalchemy import create_engine, select
from app.models import Alert
from app.routers.alerts import filtered


@pytest.mark.parametrize("query,value,expected", [
    ("DoS", "denial of service", True), ("DoS", "DDoS", False),
    ("DDoS", "ET DDoS test", True), ("Brute Force", "brute-force", True),
    ("Port Scan", "portscan", True), ("SQL Injection", "SQLi", True),
    ("XSS", "cross-site scripting", True), ("Malware", "Malware", True),
    ("Ransomware", "Ransomware", True), ("Botnet", "Botnet", True),
    ("SSH", "stream warning", True), ("port:22", "stream warning", True),
    ("port:80", "stream warning", False), ("High", "high", False),
    ("Low", "warning", True), ("Reviewed", "warning", False),
    ("In Review", "warning", True), ("Traffic", "warning", True),
])
def test_search(query, value, expected):
    with create_engine("sqlite://").connect() as db:
        db.exec_driver_sql("""CREATE TABLE %s (id, signature, signature_id, category,
            protocol, app_proto, src_ip, dest_ip, src_port, dest_port, severity, review_status)"""
                           % Alert.__tablename__)
        db.exec_driver_sql("INSERT INTO %s VALUES (1, ?, 12, 'Traffic', 'TCP', 'ssh', 'a', 'b', 123, 22, 3, 'In Review')"
                           % Alert.__tablename__, (value,))
        condition = filtered(query, None, None, None, None, None)
        assert bool(db.scalar(select(Alert.id).where(condition))) == expected
