"""The queue order changes only when the analyst presses Refresh (C-AV-06, PUM 4.4.3, wireframes 13 and 14)."""
from .test_learning import b1, trained  # noqa: F401  (b1 is a fixture)


def test_queue_keeps_its_order_until_refresh(b1, api):
    admin, r1, _ = b1
    analyst, lead = api("analyst01"), api("senior01")
    # Close R1 first: while it is open the analyst sees only B1 (B-SF-01), and closing it adds B2 to the queue.
    assert admin.post(f"/api/rounds/{r1['id']}/close").status_code == 200
    first = analyst.get("/api/alerts?page_size=100").json()  # the first visit fixes this user's scoring time
    assert first["update"]["pending"] is False
    order_before = [i["id"] for i in first["items"]]
    scores_before = {i["id"]: i["s_final"] for i in first["items"]}

    run = trained(admin, r1)
    assert admin.post(f"/api/models/{run['id']}/activate").status_code == 200
    state = analyst.get("/api/alerts/queue-state").json()
    assert state["pending"] and state["to_version"] == "v1" and state["from"] == "the baseline score"
    assert state["message"] == "Priorities were updated to model v1. The order changes only when you press Refresh."

    # same order and same numbers until Refresh
    waiting = analyst.get("/api/alerts?page_size=100").json()
    assert waiting["update"]["pending"]
    assert [i["id"] for i in waiting["items"]] == order_before
    assert all(i["s_final"] == scores_before[i["id"]] for i in waiting["items"])
    # What changed: alerts that moved 5 points or more, newest first, with rose and fell counts
    changed = analyst.get("/api/alerts/what-changed").json()
    assert changed["moved"] > 0 and changed["moved"] == changed["rose"] + changed["fell"]
    assert all(abs(c["change"]) >= 5 and c["after"] - c["before"] == c["change"] for c in changed["items"])
    times = [c["event_time"] for c in changed["items"]]
    assert times == sorted(times, reverse=True)
    assert changed["largest_rise"] is None or changed["largest_rise"] >= 5

    # a manual override is its own trigger and applies at once (C-AV-06, C-RP-04)
    last = order_before[-1]
    assert lead.post(f"/api/alerts/{last}/override", json={"priority": 100, "reason": "Vendor advisory received."}).status_code == 200
    assert analyst.get("/api/alerts?page_size=100").json()["items"][0]["id"] == last

    # Refresh applies the new scoring (wireframe 14)
    done = analyst.post("/api/alerts/refresh").json()
    assert done["message"] == "Order updated to model v1" and not done["pending"]
    after = analyst.get("/api/alerts?page_size=100").json()
    assert not after["update"]["pending"]
    priorities = [i["priority"] for i in after["items"]]
    assert priorities == sorted(priorities, reverse=True)
    assert [i["id"] for i in after["items"]] != order_before
    assert analyst.get("/api/alerts/what-changed").json()["moved"] == 0


def test_a_first_visit_after_an_update_starts_with_the_new_order(b1, api):
    admin, r1, _ = b1
    run = trained(admin, r1)
    admin.post(f"/api/models/{run['id']}/activate")
    analyst = api("analyst02")
    assert analyst.get("/api/alerts/queue-state").json()["pending"] is False
    assert api("admin01").get("/api/alerts/queue-state").status_code == 403  # the queue is not an admin function
    r1 = next(r for r in admin.get("/api/rounds").json()["items"] if r["label"] == "R1")
    assert r1["status"] == "Closed" and isinstance(r1["open_conflicts"], int)  # wireframe 36 status note
