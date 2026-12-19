from datetime import timedelta

from sqlalchemy import select

from app.db import SessionLocal
from app.models import AuditEvent, User, UserSession


def events(name):
    with SessionLocal() as db:
        return list(db.scalars(select(AuditEvent).where(AuditEvent.event == name)))


def test_sign_in_and_me(api):
    a = api("analyst01")
    me = a.get("/api/auth/me").json()
    assert me["username"] == "analyst01" and me["role"] == "analyst"
    assert me["security"]["idle_timeout_minutes"] == 30
    assert events("Signed in")


def test_wrong_password_and_unknown_user_give_the_same_message(api):
    a = api()
    r1 = a.login("analyst01", "wrong-password-123")
    r2 = a.login("nobody", "wrong-password-123")
    assert r1.status_code == r2.status_code == 401
    assert r1.json()["message"] == r2.json()["message"] == "Incorrect username or password."
    assert len(events("Sign-in failed")) == 2


def test_lockout_after_five_failures_even_with_right_password(api):
    a = api()
    for _ in range(4):
        assert a.login("analyst01", "wrong-password-123").status_code == 401
    fifth = a.login("analyst01", "wrong-password-123")
    assert fifth.status_code == 403 and fifth.json()["code"] == "account_locked"
    assert fifth.json()["retry_after_seconds"] == 15 * 60
    still = a.login("analyst01")  # correct password while locked
    assert still.status_code == 403 and still.json()["code"] == "account_locked"
    assert events("Account locked")
    # Lockout is per account and lives on the server: another browser is locked out too.
    assert api().login("analyst01").status_code == 403


def test_lock_expires(api):
    a = api()
    for _ in range(5):
        a.login("analyst01", "wrong-password-123")
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == "analyst01"))
        user.locked_until = user.locked_until - timedelta(minutes=16)
        db.commit()
    assert a.login("analyst01").status_code == 200


def test_session_cookie_is_httponly_and_protected_by_csrf(api):
    a = api()
    response = a.login("analyst01")
    session_header = next(h for h in response.headers.get_list("set-cookie") if h.startswith("tk_session="))
    assert "HttpOnly" in session_header and "SameSite=strict" in session_header and "Path=/api" in session_header
    r = a.client.post("/api/alerts/1/status", json={"status": "In Review"})  # no CSRF header
    assert r.status_code == 403 and r.json()["code"] == "csrf_failed"


def test_idle_timeout_ends_the_session(api):
    a = api("analyst01")
    with SessionLocal() as db:
        session = db.scalar(select(UserSession))
        session.last_activity_at -= timedelta(minutes=31)
        db.commit()
    r = a.get("/api/auth/me")
    assert r.status_code == 401 and r.json()["code"] == "session_expired"
    assert events("Session expired")
    assert a.get("/api/auth/me").status_code == 401  # stays ended


def test_session_check_is_quiet_when_signed_out(api):
    assert api().get("/api/auth/session").json() == {"user": None, "reason": None}
    a = api("analyst01")
    assert a.get("/api/auth/session").json()["user"]["username"] == "analyst01"
    a.post("/api/auth/logout")
    assert a.get("/api/auth/session").json()["user"] is None


def test_logout_ends_the_session(api):
    a = api("analyst01")
    assert a.post("/api/auth/logout").status_code == 200
    assert a.get("/api/auth/me").status_code == 401


def test_password_change_rules_and_forced_change(api):
    admin = api("admin01")
    created = admin.post("/api/users", json={"username": "newbie", "display_name": "New Analyst", "role": "analyst"})
    assert created.status_code == 201
    temp = created.json()["temporary_password"]
    assert len(temp) >= 12

    n = api("newbie", temp)
    assert n.get("/api/auth/me").json()["must_change_password"] is True
    blocked = n.get("/api/overview")
    assert blocked.status_code == 403 and blocked.json()["code"] == "password_change_required"
    short = n.post("/api/auth/password", json={"current_password": temp, "new_password": "short"})
    assert short.status_code == 400 and "12" in short.json()["message"]
    wrong = n.post("/api/auth/password", json={"current_password": "nope-nope-nope", "new_password": "a-much-longer-pass"})
    assert wrong.status_code == 400
    ok = n.post("/api/auth/password", json={"current_password": temp, "new_password": "a-much-longer-pass"})
    assert ok.status_code == 200 and ok.json()["must_change_password"] is False
    assert n.get("/api/overview").status_code == 200
    assert api().login("newbie", "a-much-longer-pass").status_code == 200


def test_passwords_are_argon2id_hashes(api):
    with SessionLocal() as db:
        for user in db.scalars(select(User)):
            assert user.password_hash.startswith("$argon2id$")


def test_deactivation_ends_sessions_and_blocks_sign_in(api):
    a = api("analyst01")
    admin = api("admin01")
    assert admin.post("/api/users/analyst01/deactivate").status_code == 200
    assert a.get("/api/auth/me").status_code == 401
    r = api().login("analyst01")
    assert r.status_code == 401 and r.json()["message"] == "Incorrect username or password."
    assert admin.post("/api/users/analyst01/reactivate").status_code == 200
    assert api().login("analyst01").status_code == 200


def test_user_admin_guards(api):
    admin = api("admin01")
    dup = admin.post("/api/users", json={"username": "Analyst01", "display_name": "x", "role": "analyst"})
    assert dup.status_code == 409
    bad = admin.post("/api/users", json={"username": "x1y", "display_name": "x", "role": "root"})
    assert bad.status_code == 400
    assert admin.post("/api/users/admin01/deactivate").json()["code"] == "self_deactivate"
    assert admin.patch("/api/users/admin01/role", json={"role": "analyst"}).json()["code"] == "last_admin"
    users = admin.get("/api/users").json()["items"]
    assert {u["username"] for u in users} >= {"admin01", "analyst01", "senior01"}


def test_roles_are_enforced_by_the_api_and_refusals_are_audited(api):
    analyst = api("analyst01")
    assert analyst.get("/api/users").status_code == 403
    assert analyst.get("/api/imports").status_code == 403
    admin = api("admin01")
    assert admin.get("/api/alerts").status_code == 403  # the admin has no access to the queue
    assert admin.get("/api/feedback").status_code == 403
    assert api().get("/api/alerts").status_code == 401  # not signed in
    assert len(events("Access denied")) == 4


def test_frontend_reports_a_denied_page(api):
    analyst = api("analyst01")
    assert analyst.post("/api/audit-log/access-denied", json={"path": "/admin/users"}).status_code == 204
    denied = events("Access denied")
    assert denied[-1].target == "/admin/users"


def test_security_headers(api):
    r = api().get("/api/health")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert "frame-ancestors 'none'" in r.headers["Content-Security-Policy"]
    assert api().get("/api/health/db").json() == {"database": "ok"}


def test_logout_needs_the_csrf_token(api):
    a = api("analyst01")
    refused = a.post("/api/auth/logout", headers={"X-CSRF-Token": "wrong"})
    assert refused.status_code == 403 and a.get("/api/auth/me").status_code == 200
    assert a.post("/api/auth/logout").status_code == 200 and a.get("/api/auth/me").status_code == 401


def test_accounts_from_environment_variables(api, monkeypatch):
    """Docker / Vercel: TRIAGEKITE_*_PASSWORD creates ready-to-use accounts once; later values do not reset them."""
    import pytest

    from app.bootstrap import bootstrap_accounts
    monkeypatch.setenv("TRIAGEKITE_ANALYST_USERNAME", "envanalyst")
    monkeypatch.setenv("TRIAGEKITE_ANALYST_PASSWORD", "Env-Analyst-Pass-1")
    with SessionLocal() as db:
        assert bootstrap_accounts(db) == ["envanalyst"]
    me = api("envanalyst", "Env-Analyst-Pass-1").get("/api/auth/me").json()
    assert me["role"] == "analyst" and me["must_change_password"] is False
    monkeypatch.setenv("TRIAGEKITE_ANALYST_PASSWORD", "Another-Pass-2222")
    with SessionLocal() as db:
        assert bootstrap_accounts(db) == []
    assert api().login("envanalyst", "Another-Pass-2222").status_code == 401
    monkeypatch.setenv("TRIAGEKITE_LEAD_PASSWORD", "short")
    with SessionLocal() as db, pytest.raises(RuntimeError, match="TRIAGEKITE_LEAD_PASSWORD"):
        bootstrap_accounts(db)
