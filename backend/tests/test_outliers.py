"""P-29: one activity-outlier rule (median + k × max(MAD, min MAD)) from params.yaml for every activity chart."""
from app import outliers
from app.config import settings


def test_rule_comes_from_params_and_floors_mad():
    assert outliers.rule() == {"mad_multiplier": 3.0, "min_mad": 1.0}
    flat = outliers.threshold([0, 0, 0, 0, 5])          # MAD 0 counts as 1: 0 + 3 × 1
    assert flat == {"median": 0, "mad": 0, "threshold": 3.0}
    spread = outliers.threshold([2, 4, 6, 8, 30])       # median 6, MAD 2: 6 + 3 × 2
    assert spread["threshold"] == 12.0


def test_changing_the_parameter_changes_every_chart(monkeypatch):
    monkeypatch.setitem(settings.params["activity_outlier"], "mad_multiplier", 2)
    assert outliers.threshold([2, 4, 6, 8, 30])["threshold"] == 10.0


def test_signed_in_user_receives_the_rule(api):
    me = api("analyst01").get("/api/auth/me").json()
    assert me["outlier_rule"] == {"mad_multiplier": 3.0, "min_mad": 1.0}
