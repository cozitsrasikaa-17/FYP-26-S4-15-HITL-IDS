# Update 22: TriageKite branding and review round labels

| Request | What changed |
| --- | --- |
| Keep the original dashboard design | Restored the white kite logo, TriageKite name and original layout for System Admin, Security Analyst and Senior Analyst. |
| Show the round numbers before reviews start | Batches with alerts show their planned round number until a round opens. B5 displays R5 (holdout) and stays reserved for final evaluation. |
| Remove the green message after splitting batches | Review Rounds shows the updated batch counts without the extra success banner. |

---

# Update 21: Admin review batch split for the existing 10,000 alerts

| Request | What changed |
| --- | --- |
| Keep the Overview total at 10,000 | In Review Rounds, an Admin can choose **Split into six batches** once for the open 5,000 + 5,000 pilot. B0 gets 1,000 for the pilot, B1 through B4 get 2,000 each and B5 gets 1,000 for final evaluation. No additional import is needed. |
| Preserve work already done | Keep alerts with decisions or reviews in progress in their original rounds. Back up the existing assignments and record any changes to the double-review samples. |
| Protect the final evaluation | Keep B5 out of review and training. Check for prior reviewer exposure and overlapping flows before treating the holdout as independent. |

Pause reviews before confirming. The split saves the old assignments and samples in system_state under pilot_split_v1. Existing double-review lists retain only members still in that batch (200 for B0 and 400 for B1). Download fresh CSV templates and open B2–B4 separately. B5 uses separate flow IDs but may have been visible before the split. Moving alerts between batches keeps the original Suricata severities and signatures.

---

# Update 20: capture charts, import timing and review progress

| Request | What changed |
| --- | --- |
| See one capture day at a time | On Overview, choose a UTC day to see one full-width chart and that day's alert count. Short captures use 10-second intervals so bursts are easier to see. “Show hourly view” returns to the hourly chart. |
| Find the alerts behind a spike | In the Alert Queue, click a 10-second interval or an hour to filter the list. The time filter shows the exact UTC range. Remove it to return to the other active filters. |
| Check how long an import took | Data Import shows how many new alerts the file added and the time from upload to receipt. If the outcome is unclear, the page asks you to check import history before retrying. |
| Keep each alert's history separate | The importer creates an initial “Unreviewed” entry and a priority record for each new alert. Importing a second batch leaves the first batch's history intact. |
| See how much review work remains | Review Rounds separates alerts selected for double review from completed second reviews. For example, 5,000 alerts with a 20% sample require 5,000 first reviews and 1,000 independent second reviews, or 6,000 decisions in total. |

Tests: `test_import_history.py` checks the initial status and priority records across two batches. The [Tuesday pilot](pilot/README.md) includes steps to reproduce the import.

[Recorded pilot result](pilot/live-tuesday-10k-result.json): local Docker and PostgreSQL imported 10,000 prepared Tuesday alerts with no duplicates or rejections. Both authenticated queues reported 10,000 alerts within 4.21 seconds of starting the upload. The timer excluded Suricata detection and browser rendering. The full PCAP-to-dashboard target of 60 seconds still needs a separate test.

---

# Update 19: Analyst search and suggestions

| Request | What changed |
| --- | --- |
| Find alerts by attack name | Search checks signatures and categories. Typing `SQLi` also finds “SQL injection”, `XSS` finds “cross-site scripting” and `Port Scan` finds “portscan”. The search also recognises DoS, DDoS, brute force, malware, ransomware and botnet. |
| Find SSH traffic | `SSH` finds alerts tagged with the SSH application protocol even when the signature says “stream warning”. Use `port:22` to find alerts with source or destination port 22. An SSH match alone does not establish a brute-force attack. |
| Find alerts by severity or review status | Type `High`, `Medium` or `Low` for the original severity, or `Unreviewed`, `In Review` or `Reviewed` for the current status. Existing queue filters still apply. |
| Suggest search terms as I type | The top bar and Alert Queue suggest example searches. A suggestion can return zero results. For example, searching for `DDoS` returns no rows when the current queue has no matching detections. |

API: The existing `q` search parameter accepts the new terms. No migration. No alerts were added or reclassified.

Tests: 18 search cases in `test_queue_terms.py` and the existing queue paging, sorting and search test passed on SQLite. Frontend build passed.

---

# Update 18: activity-outlier rule as parameter P-29; back links in one style

| Request | What changed |
| --- | --- |
| P-29 in the parameter file | The rule that circles unusually busy hours, minutes or days is now one parameter, `activity_outlier` (P-29) in `backend/config/params.yaml`: a count above median + `mad_multiplier` × max(MAD, `min_mad`), set to 3 and 1. It was written out separately in six places (three backend, three frontend). The backend uses `app/outliers.py`; the browser gets the same rule with the signed-in user (`/api/auth/me` → `outlier_rule`) and uses `outlierThreshold()` in `api.js`. Display only: never used for scoring or learning. **To do for the team:** add P-29 to the URS parameter register (Section 6.11.5); the file marks it TEAM TO CONFIRM. |
| Same rule everywhere | Analytics → Reviews per day did not count MAD as at least 1, so with mostly empty days its threshold was 0 and no line was drawn. It now uses the shared rule like the other charts (for example "Busy-day threshold: 3 reviews"). Thresholds are rounded to one decimal everywhere. |
| Back links | On the Adjudicate page, "← Back to Analyst View" (or Round Quality, or Conflicts) is the same blue link as "← Back to Heatmap" in the queue, on the right of the tab row. Alert Details keeps its "‹ Back to queue" button (wireframes 17 and 23). |

API: `/api/auth/me` adds `outlier_rule`. No migration.

Tests: new `test_outliers.py` (rule read from the parameter file, MAD floor, a changed parameter changes the threshold, the rule reaches the signed-in user). 83 backend tests pass on SQLite and PostgreSQL 16; lint 0 warnings; build OK; the browser path passes.

---

# Update 17: plain wording, chart keys, return paths, corrected sample ground truth

| Request | What changed |
| --- | --- |
| 1 Fallback banner | "Priority uses the base score until a model passes validation…" (the queue column is Base; PUM 4.4.5). The reason keeps its URS wording ("No validated model yet"). S_base stays in Why this priority? and on admin pages, next to a plain name. |
| 2 Threshold labels | On five charts (Alert Queue, Overview, Alert Details source chart, Data Import, Analytics Reviews per day) the dashed red line has no label inside the plot any more, so nothing covers the curve. A key above the chart says what it is: "Burst threshold: 6 alerts/hour (median + 3×MAD)". |
| 3 Double-review note | The note in the review panel is blue information, like the blind-round line, and shorter: "Double review: this alert is in the 20% sample of round R1. Decide it on your own." |
| 4 Sample ground truth | `make_ground_truth.py` labels the LOIC HTTP flood malicious (it is the CIC-IDS2017 Friday DDoS); exactly those 58 rows change, the other labels stay as they were. B2 now has 67 malicious alerts. The Evaluation page says "ground-truth label" instead of "LYCOS label", and the ground-truth card says the sample file is synthetic; the CSV export's label source is "ground truth (independent of analyst feedback)". README step 11 is optional and explains what the sample numbers do and do not show. |
| 5 Adjudication return | Opened from Analyst View (Adjudication work) or the Round Quality report, the Adjudicate page shows "‹ Back to Analyst View" (or Round Quality), and Cancel and Save return there. From Conflicts it returns to Conflicts as before. |
| 6 Heatmap → queue | The Heatmap keeps the checkpoint and the chosen cell in the address. "Open these alerts in the queue" shows "← Back to Heatmap", which reopens the same cell; the browser's Back does the same. |
| Found while testing | The queue's hourly chart now uses the same filters as the rows (including source zone) and opens on the newest day with a matching alert. Before, a filtered queue (e.g. from the Heatmap) could open on an empty day. |
| 7 Formula names | Checked: analysts see formula symbols only in Why this priority? and Priority History, each beside a plain name. Two labels tidied (conflicts-per-day subtitle, Model Versions note). |

API: `GET /api/alerts/histogram` accepts `src_zone`. Fallback `message` reads "the base score (S_base)". No migration.

Checks: 80 backend tests pass on SQLite and PostgreSQL 16 (new: the hourly chart follows the queue filters); lint 0 warnings; build OK; the browser path passes. Full demo run on a fresh database: B2 Precision@20 1.00 for severity, baseline and adaptive; effort to 90% recall 67 / 196 / 196.

---

# Update 16: round scope in the queue (B-SF-01), Double review badge, up-to-date alert status, README demo steps

| Request | What changed |
| --- | --- |
| Queue during an open round (B-SF-01) | While a review round is open, a Security Analyst's Alert Queue and its hourly chart list only that round's batch (each open round's batch if there are several), with the note "Round R1 is open: this queue lists batch B1 only". An exact alert ID (`#400`) still opens an alert from another batch; "Assigned to me" keeps assignments from earlier rounds. Senior Analysts keep the whole queue. When no round is open, every batch is listed again. |
| Double review badge (B-SF-03) | Alerts in the 20% double-review sample of an open round carry a green **Double review** badge in the queue. It says only that a second reviewer decides the alert, never what they decided. |
| Up-to-date status on Alert Details | The page reloads the alert and its decisions when the window comes back into focus and after a refused save, so the status pill and the review form match the Status History when another reviewer changed the shared status. (The form already sends a status only when the reviewer changes it, so a revision on an alert someone else marked Reviewed saves normally.) |
| README demo steps | Step 4 opens an alert with the Double review badge; step 5 says what Status History shows in a blind round; step 6 opens B2 by searching `#400`. Docker note: set `TRIAGEKITE_ANALYST_USERNAME=analyst01` and add `analyst02`, otherwise Import decisions rejects the missing analyst's rows and Round Quality shows N/A. |

API: `GET /api/alerts` adds `round_scope` (`{"rounds": [...], "batches": [...]}` or null) and `double_review` on each row; `GET /api/alerts/histogram` follows the same scope. No migration.

Tests: new `test_round_scope.py` (analyst scope and the `#ID` exception, Senior Analyst unscoped, scope ends when the round closes; double-review flag only while the round is open; revision on an alert another reviewer marked Reviewed). Three tests updated for the scope: queue paging and search now run as the Senior Analyst; the queue-refresh test closes R1 before the first visit; the override test checks the Senior Analyst's queue. 79 backend tests pass on SQLite and PostgreSQL 16; lint 0 warnings; build OK; the browser path passes.

---

# Update 15: README demo steps; sample pages and leftover demo code removed

| Request | What changed |
| --- | --- |
| README demo steps | Root `README.md` starts with **Demo (Windows, recommended)**: first-time setup that gives `admin01`, `analyst01`, `analyst02` and `senior01` the password `Demo-Pass-2026` with no forced change (`app.seed --accounts`), a reset before each demo, and the 12 demo steps from "No alerts yet" to Evaluation. Run options are now 1 `start.bat` / `start.sh`, 2 Docker, 3 Vercel. Menu paths corrected (Data Import, Analytics → Round Quality tab); test count 76. |
| Sample pages removed | **System States** and **Override Refusals** showed fixed example data with a "not connected to the backend yet" notice and had no menu item. The real pages already show these states with real data (idle sign-out, Access denied, Page not found, empty states, the Override dialog refusals). Removed with their routes, the "Sample data" notice and the `VITE_SHOW_SAMPLES` switch; the old addresses now show "Page not found". |
| Leftover demo code removed | `workspaceDemo.js` (fake rows with "A-10…" IDs, kept in browser session storage on every page load but shown nowhere), the unused in-browser Network Zones page (`AdminData.jsx`, replaced earlier by `ZonesPage.jsx`) and two unused chart files (`DailyBreakdown.jsx`, `dailyBreakdown.js`). Role labels now live in `App.jsx`. Overview props renamed (`charts`), unused `previewControl` removed. Default access-denied text: "Your role cannot open this page." |

Audit: every remaining page loads its data from the API; no page shows fixed example data; the backend has no placeholder endpoints. `/details` and `/evaluation/ranking` stay as redirects for old links.

No API or migration change. Checks: 76 backend tests pass on SQLite and PostgreSQL 16; lint 0 warnings; build OK; the browser path passes; the two old addresses show "Page not found" and leave nothing in browser storage.

---

# Update 14: `python -m app.seed --accounts` for a demo that starts from "No alerts yet"

| Request | What changed |
| --- | --- |
| Empty start | New seed option `--accounts` creates the four demo accounts (admin01, analyst01, analyst02, senior01) and imports nothing: no alerts, no round. Every page opens on its empty state, so the System Admin can import B1 and B2 and open round R1 live. With `TK_DEMO_PASSWORD` set the accounts need no password change. Running it again changes nothing. `--demo` and the start scripts are unchanged. |
| README | `backend/README.md` → "Demo: start from an empty system": delete the database, seed with `--accounts`, show the empty screens, import B1 and B2 on Data Import, open R1, then continue with the M6 demo. |

No API, UI or migration change. Checks: 76 backend tests pass on SQLite and PostgreSQL 16 (new: `--accounts` gives four accounts and no alerts, twice); importing the two sample files through the API and opening R1 gives the same alerts as `--demo` (B1 #1–#332, B2 #333–#607).

---

# Update 13: Overview "No alerts yet" box is solid

| Request | What changed |
| --- | --- |
| Solid box | The Overview "No alerts yet" box has a solid border and a white background, like the four cards above it and the Alert Queue empty state. The faint chart outline, the dashed grid lines and the text stay. |

CSS only: no API or migration change. Checks: lint 0 warnings; build OK.

---

# Update 12: empty states (wireframes 06, 12), account locked (wireframe 04), saves on the status timeline, live review line

| Request | What changed |
| --- | --- |
| 1 Overview, no alerts (wireframe 06) | The four cards show plain "0" (no "No alerts imported" lines). One dashed box with a faint chart outline and dashed grid lines, no icon: "No alerts yet · Charts appear here after alerts are imported." Analysts and Senior Analysts read "Ask a System Admin to import an EVE file."; the System Admin reads "Import an EVE file on Data Import." with a link. |
| 2 Account locked (wireframe 04) | The lock message adds "This lockout is recorded in the audit trail." (the server already records "Account locked"); the countdown stays. The username field is cleared when the account locks. Everything else is unchanged. |
| 3 Alert Queue empty states (wireframe 12) | Same white box as before (not dashed), now with a round magnifier icon and a bold title. Nothing imported: "Alerts appear here after the System Admin imports an EVE file." No match: "Try a different search or clear the filters." with a blue **Clear filters** button. |
| 4 Status History shows your own save | A saved decision that leaves the status as it was (e.g. the second reviewer on an alert already Reviewed) gets its own row: "Review saved (Needs Investigation) · status unchanged", with a hollow dot. Same blind rule as Feedback history: your own saves always; other reviewers' only when the alert is in no round or the round has closed. A Senior Analyst who reopens by saving a review now reads "Reopened by Senior Analyst · Review saved (…)". |
| 5 Live review line | Alert Details shows "Live review: this alert is not in a review round, so other reviewers see your decision right away." when the alert's batch has no round (not for the holdout batch). |

API: `GET /api/alerts/{id}/status-history` items may have `"unchanged": true` (id `d<record id>`). No migration.

Checks: 75 backend tests pass on SQLite and PostgreSQL 16 (new: status timeline with an unchanged save, before and after the round closes); `alembic check` clean; lint 0 warnings; build OK; the browser path passes.

---

# Update 11: queue table and pager to wireframes 10/14, Alert Details to wireframes 23/27, top bar follows a new model

| Request | What changed |
| --- | --- |
| 1 Top bar | The model status reloads every 30 seconds, as soon as the queue sees a newer model, and when Refresh is pressed, so "Model v1 · activated …" shows together with the "Priorities were updated" banner (wireframe 13). |
| 2 Queue table | Fixed column widths, so columns no longer move between Adaptive priority / Newest first / Original severity. The Priority cell has the score and Rose / Fell on one line, with a bar under it: red from 70 up, blue below. Rose is light blue (▲), Fell light red (▼). Low model support and Model suggests FP sit under the signature. |
| 3 One pager | Alert Queue, Feedback History, both Audit Logs and Data Import share one pager: "Page 1 of 25 ‹ Prev 1 2 … 25 Next ›", the current page as a filled box; Rows per page only on the queue. With one page it shows "Page 1 of 1". |
| 4 Heatmap cell details | Space above the buttons; the button reads "Open these alerts in the queue". |
| 5 Evaluation | The Adaptive row is shaded and bold (the main result); the run shown above is light blue with a "Shown above" label instead of grey. |
| 6 Alert Details (wireframe 23) | Title row, then one blue info line: "Blind review: another reviewer is also reviewing #… Their decision and any conflict flag stay hidden until round R2 closes." for double-reviewed alerts, or "Blind round R2 is open: …" for the others (hidden until the round closes, as PUM 3.4.3 and B-SF-03 say). "Other reviewers' decisions are hidden." beside Save review. The score is red from 70 up and blue below, Rose / Fell use the queue's pills. |
| Review against wireframes and URS | Priority History (27): whole-number baseline, event names in sentence case ("Imported and scored"), Rose / Fell on Latest from 5 points, weights effective date in the subtitle. Review Rounds (36): a closed round shows how many conflicts still need adjudication. My Profile (53): Time (UTC) column, "1 revision". Preferences (54): full-size Cancel and Save. Removed lines that repeated another line or told the user nothing to do: the second blind-round badge in the review panel, "No validated model: priority = S_base (…)" under the score, "Original Suricata severity is never changed" in Why this priority?, "one point per priority record"; shortened the Priority History, Model Versions and Review Rounds notes. |

Not built (reported): grouped recurring-alert rows in the queue (wireframe 21, C-AV-07). The URS marks it Could / conditional; approvals are recorded on Candidate Groups but the queue still lists every alert.

API: `GET /api/rounds` adds `open_conflicts` on closed rounds. No migration.

Checks: 74 backend tests pass on SQLite and PostgreSQL 16; `alembic check` clean; lint 0 warnings; build OK; the browser path, `check-stack.mjs` and the production-build demo pass.

---

# Update 10: queue Refresh and What changed (C-AV-06), Why this priority? (wireframe 26) and layout fixes

| Request | What changed |
| --- | --- |
| 1 Approved alert source | The five-row card is now one info line on the upload page (wireframe 07) with **Edit**. Missing Security Onion / Suricata versions, ruleset or replay procedure show one warning with **Record source details**. The fields open in a dialog; saving still adds a version (s1, s2 …) and earlier imports keep theirs. |
| 2 Row buttons | Network Zones Edit / Delete (Delete in red), Model Versions Restore / Activate and the Analyst View Open are small buttons instead of "[Edit]"-style links. |
| 3 System Admin search | The top search box is hidden for the System Admin (search opens the Alert Queue, an analyst function; A05-FR01, A-AC-01). `/api/alerts` still refuses the role. |
| 4 Round Quality | Same 40px row as Overview: round dropdown, an info box ("Reports cover closed rounds only · Round R2 is open …") and Export CSV. Analytics tab headings use one size. |
| 5 No requirement IDs on screen | IDs such as C-EV-01, C-SC-02, B-FH-03, P-01, P-09, P-17 are removed from page text and API messages; they stay in code comments and tests. |
| 6 Heatmap | Opens the top hot spot by default, like wireframe 47; the instruction panel is gone. Close cell details gives the heatmap the full width. |
| 7 Evaluation row | Batch and Model are bordered 40px dropdowns, Run evaluation is 40px, and the info box is one line. The Model dropdown stays (use case 9.11 step 10). |
| 8 Queue chips | Assigned to me and Source zone are chips under Active filters. The rows follow wireframe 11 (Order by, then Active filters). Back to Overview is right-aligned and only shown when the Overview opened the queue. In this view and the count line follow wireframes 11 and 15 ("assigned to me", "in this interval"). |
| 9 Why this priority? | Right-hand side panel as in wireframe 26: model, training cutoff and weights version; baseline factor bars; the decision path as boxes ending in the leaf; p(Confirmed Threat) bar and A_learned; score step by step; previous score with Rose / Fell; Checks (baseline fallback, low model support, severity-1 protection, clipping, manual override); similar-alert summary. The manual override line was hard-coded "none" before; it now shows the real override. |
| 10 Refresh and What changed (C-AV-06) | After a model activation, restore or baseline fallback, each user's queue keeps its order and scores until they press **Refresh**. The banner "Priorities were updated to model vN. The order changes only when you press Refresh." has **Refresh** and **What changed**. The queue checks every 30 seconds. What changed (wireframe 13) lists alerts that moved 5 points or more, newest first, with rose / fell counts, a diverging bar chart and the largest moves. Refresh shows "Order updated to model vN" (wireframe 14). A manual override still applies at once. A user opening the queue for the first time starts with the current scores. |

API: `GET /api/alerts/queue-state`, `GET /api/alerts/what-changed`, `POST /api/alerts/refresh`; `GET /api/alerts` adds `update`; alert details add `previous_model`, `weights_saved_at`, `a_max`, `min_support`; `/api/insights/heatmap` takes `default_cell`. Migration `0009` adds `users.queue_seen_at` and an index on priority records (event, time).

Checks: 74 backend tests pass on SQLite and PostgreSQL 16 (2 new in `tests/test_queue_refresh.py`); upgrade 0008 → 0009 tested on an existing database, downgrade / upgrade cycle on both databases, `alembic check` clean; lint 0 warnings; build OK; the browser path (now with the banner, What changed, Refresh, chips, the Why panel and the admin upload line), `check-stack.mjs` and the production-build demo pass.

---

# Update 9: one date pattern, Analytics to C-AN-01 / C-AN-03, Evaluation layout, Assigned to me (on top of Update 8)

| Request | What changed |
| --- | --- |
| 1 v8 files | Restored `eve-sample-week.json` and `eve-sample-b2.json` (missing from v8: 35 tests and the `start.bat` seed failed without them). `.env` is not in the package. `run-docker.bat` checks that `.env` exists and no longer prints a password. README: sample-page list and test count corrected. |
| 2 One date pattern | Every date filter uses the same control: a bordered button showing the range in UTC ("10–16 Dec 2026"), with From / To, Last 7 days, All dates, Cancel and Apply. Used on Analytics Overview, Analyst View, Feedback History, both Audit Logs and Status History. Dates and times on these pages (and Alert Details, Model Versions, Rounds, Users) follow the user's date-format preference; tables show Time (UTC). |
| 3 Overview and Analyst View (C-AN-01) | One date range now drives all figures: alert timestamps for the four classification counts, save times for review activity. With a range set, cards count only alerts timestamped in it ("Alerts in range: n of 607"). With no feedback in the range, figures show 0 and "No feedback in this period". Analyst View shows the same four counts as Overview (Conflicting counts as Needs Investigation, with a note), uses the same filter row (Simulated / Real / All, date range, info) and keeps the filters in the URL. |
| 4 Heatmap (C-AN-03) | Rows are the top 20 signatures by number of alerts at the checkpoint cutoff (was top 8 by labels); each alert counted once. Every zone of the zone map is a column, plus External and Unknown; a zone without labels shows "—". Narrower signature column with the alert count. Before a cell is chosen, a Cell details panel says what clicking a cell shows. |
| 5 Evaluation (49–51) | The latest run opens by default (no empty placeholder). The run and view are in the URL (`/evaluation?run=3&tab=ranking`), so going to another page and back keeps them. Tab bar: Results · Run details · Ranking changes & learning curve. Each run row has Results · Details · Ranking changes · CSV. The ground-truth row no longer overlaps "Load another file". Old links `/evaluation/runs/:id` and `/evaluation/ranking?run=` still open the same run. |
| 6 Alert Queue | **Assigned to me** is shown only to Security Analysts, with a dark label (it looked disabled); for any other role `assigned=me` is refused (403, recorded) because only Security Analysts receive assignments (B-FH-03, A-AC-01). The chart day is chosen with ‹ › arrows beside the title instead of a dropdown. |

API: `/api/analytics/overview` adds `range_set`, `all_alerts`, `reviews_in_window`; `/api/insights/analysts` takes `from` / `to` as UTC days, returns four counts plus `conflicting` and `decisions`; `/api/insights/heatmap` rows carry `alerts`. No migration.

Checks: 72 backend tests pass on SQLite and PostgreSQL 16 (assertions added for the range rules, the heatmap order and the 403); `alembic check` clean; lint 0 warnings; build OK; the browser path (now with the date control, empty range, Evaluation tabs and the queue rule), `check-stack.mjs` and the production-build demo pass.

---

# Update 8: approved alert source and provenance (URS A01-FR07, A01-FR08, NFR-INT-06), override in Priority History

| Request | What changed |
| --- | --- |
| 1 Approved source (A01-FR07) | Data Import (System Admin) has an **Approved alert source** card: source name, Security Onion version, Suricata version, ruleset, replay procedure. **Edit source details** saves a new version (s1, s2 …) with an audit entry (before → after); a page that is out of date is refused (409); an unchanged save and an empty source name are refused. Only the System Admin can read or change it. The free-text `source` field on upload is no longer used. |
| 2 Provenance (A01-FR08, NFR-INT-06) | Every import copies the version in force onto its own record (source version, Security Onion, Suricata, ruleset, replay procedure). A later change never rewrites earlier imports; imports before the first save show "not recorded". Shown in the import result, `GET /api/imports` and the alert provenance. |
| 3 Priority History | The Override column now shows the manual priority and who set it (it always showed "—"), the Priority record dialog shows the override with its reason, and the old "not built yet" footer is replaced with an accurate note. |

New API: `GET/POST /api/import-source`. Migration `0008` adds `import_sources` (append-only) and five provenance columns on `imports`.

Checks: 72 backend tests pass (4 new in `tests/test_import_source.py`); `alembic check` clean; lint 0 warnings; build OK; browser walk: save source, import, provenance in the result, override in Priority History.

---

# Update 7: Senior Analyst pages (wireframes 24, 28–30, 37, 39–42, 45–52) and training on checkpoint

| Request | What changed |
| --- | --- |
| 1 Training | **Create checkpoint** now snapshots the eligible labels and trains a candidate on them in the same admin action (C-LN-01 "when the System Admin runs training", C04-FR01 "at an authorised checkpoint"; wireframes 33 and 36 show training as part of the checkpoint). Below 60 labels or with one class, the result says "No model trained" with the reason (C04-FR06). The new model is never activated automatically. The "Train a candidate" and "Rank a batch before review" cards are removed from Model Versions; ranking now belongs to Evaluation (C-EV-01). |
| 2 Sidebar | Senior Analyst: Overview, Alert Queue, Feedback History, Analytics, Evaluation, ML Insights, Review Management ▾ (Conflicts, Needs Investigation, Candidate Groups, Flagged Feedback), Audit Log, My Profile, Preferences. |
| 3 Priority override (28–30) | Senior Analyst only, on Alert Details: **Set override** (value 0–100 and a required reason; "Nothing was saved." with the field message for each refusal of wireframe 29) and **Remove override** (the latest calculated priority applies again). The queue orders by the override and shows an Overridden badge; S_final is kept for evaluation (C-RP-04). Each change is a priority record with the reason and user, and an audit entry with before → after. |
| 4 Feedback History (24) | Time (UTC) as MM-DD HH:MM, and a Flagged tag on records left out of learning. The rest already matched. |
| 5 Analytics (45–48) | Live data instead of samples. **Before / After**: Rose / Fell / Stayed the same, score-change histogram, rank before vs after with outliers, top 20, badges per activation, CSV export. **Analyst View**: Simulated / Real / All, date range, classification share, decisions per analyst, conflicting alerts per day with the median + 3×MAD threshold, adjudication work. **Heatmap**: signatures × source zones from a checkpoint snapshot, FP rate · labels, Low label count under 10, cell details (FP rate by round, resolved / Needs Investigation / Conflicting), Open in queue, hot spots. **Round Quality**: round picker, kappa scale, agreement matrix, agreement by round, conflicts with Adjudicated / Needs adjudication, CSV export kept. |
| 6 Evaluation (49–51) | Live. Load a ground-truth CSV (label + flow_id or 5-tuple; kept apart from analyst feedback, never used for training). **Run evaluation** ranks the batch by original severity, S_base and S_final under the chosen validated model (overrides ignored, ties newest first) and scores matched alerts only: recall curve, Precision@20, effort to 90% recall, top-20 gain / loss, other demotions, severity-1 demotions, fallback events, model errors against ground truth and agreement with analyst labels (N/A with a reason). B0, batches inside the model's snapshot, and B5 before the freeze are refused. Runs are recorded and export as CSV. Learning curve on B5 with a bootstrap band. |
| 7 ML Insights (52) | Live from the active (or chosen) validated model: the tree, feature importance for the eight features, calibration on the validation set, leaves with rule path, n, p and A_learned (0 under 10 examples). |
| 8 Review Management (39–42) | **Conflicts** list and **Adjudicate** page (both decisions, similar alerts, why this priority, round agreement, required note). **Needs Investigation**: oldest first, Assign / Reassign to an active Security Analyst, by-age and workload charts; the alert appears in that analyst's **Assigned to me** queue filter until they resolve it (B-FH-03). **Candidate Groups**: same signature, source zone and protocol, ≥ 20 alerts, ≥ 10 FP labels across ≥ 2 checkpoints, no Confirmed Threat, never severity 1; approve or reject with a required reason (C-AV-08). **Flagged Feedback**: three rules (many severity-1 alerts marked FP in a short time, many decisions faster than normal, many Confirmed Threat → FP revisions); flagged records are left out of checkpoints until the Senior Analyst clears the flag or keeps them excluded, with a reason (NFR-SEC-13, B-RP-02). |
| 9 Audit Log (37) | Read-only banner, events per day stacked by type (all types, counts only), filters by event, user, alert and date, Export CSV, Time / User / Event / Alert / Before → after / Details. Status-change details now say the step ("Opened for review", "Review saved (False Positive)", "Reopened by Senior Analyst / SOC Lead"). |

New API: `POST/DELETE /api/alerts/{id}/override`; `GET /api/review/summary`, `/needs-investigation` (+ `/{id}/assign`),
`/groups` (+ POST), `/flags`, `/flags/{id}` (+ POST); `GET /api/insights/model`, `/before-after` (+ CSV), `/analysts`,
`/heatmap`; `GET /api/evaluation`, `POST /api/evaluation/ground-truth`, `POST/GET /api/evaluation/runs`, run CSV,
`/learning-curve`; queue filters `assigned=me` and `src_zone`. `POST /api/checkpoints` returns the trained `model`;
`POST /api/models/train` is removed. Migration `0007` adds override columns, append-only `assignments`,
`group_decisions`, `feedback_flags`, `flag_decisions`, `ground_truth_files`, `ground_truth`, `evaluation_runs`.
Sample `backend/sample_data/eve-sample-ground-truth.csv` (`make_ground_truth.py`) is a synthetic stand-in for the
LYCOS-IDS2017 labels, for the demo only. Old sample-data pages for these screens were removed.

Checks: 68 backend tests pass on SQLite and PostgreSQL 16; `alembic check` clean; upgrade from 0006 tested on an
existing database; lint 0 warnings; build OK; the M6 browser path (now through every Senior Analyst page),
`check-stack.mjs` and the production-build demo pass.

---

# Update 6: batch required, severity 1–3, admin pages (wireframes 31–38)

| Request | What changed |
| --- | --- |
| 1 Batch | Every EVE file is imported into a batch of the manifest (URS 6.11.4, 2.4.3, C-EV-01). The "No batch (live review)" option is gone: the Batch column starts at "Choose batch", Start import stays disabled until one is chosen, and the API refuses an empty batch (`batch_required`). Alerts imported earlier without a batch are counted as "outside any batch" and never train. |
| 2 Severity | Only 1 High, 2 Medium, 3 Low (PUM 3.5.1). A record with severity 4 or more is rejected ("alert.severity is out of range"); the queue filter and the API accept 1–3; severity 4 removed from the scoring map. The full test file now sends the ping as severity 3 and keeps one severity-7 record as a rejection. |
| 3 Scoring Weights (31) | Now live (was sample data). Three inputs showing the saved values, Reset / Save, weight split bar, S_base distribution of the last import (bars = saved weights, dark line = unsaved preview), version history with alerts per version. Each weight 0–1, sum 1.0, each save a new append-only version (w2, w3, …) used only by later imports; earlier alerts keep their S_base and are explained with their own weights. Refused if someone saved in between, and locked when the evaluation configuration is frozen (`evaluation.config_frozen` in params.yaml or `TK_CONFIG_FROZEN=1`, C-SC-02). |
| 3 Model Versions (32) | Table Version / Trained / Cutoff / Eligible labels / Balanced acc. / Recall CT/FP / Integrity / Status with Restore or Activate; failed and not-validated runs say why. Charts: validation gate of the active model with checks, predicted vs actual classes, validation by version with the 0.60 gate. "Open candidate vN". Train from a checkpoint, model details (feature importances, file download) and batch ranking kept. |
| 3 Model Candidate (33) | New page `/admin/models/candidate?id=`: four steps, validation gate active vs candidate, confusion matrix with the balanced-accuracy sum, checks (snapshot, training, validation, integrity), predicted class distribution, number of alerts re-scored, Cancel / Activate (or Restore). |
| 3 Review Rounds (36) | "+ New round", one row per batch B0–B5 (B5 "Reserved for final evaluation · never reviewed"), progress bars, round details (opened/closed by, reviewers, sample and seed, decisions, late decisions refused), decisions per reviewer, checkpoints chart with the 60 minimum and model labels, Create checkpoint with the open-conflicts tip. CSV template, decision import and Close round kept. A decision sent after a round closes is now refused and recorded. |
| 3 Users and Roles (34) | Stat cards, search / role / status filters, wireframe table with status pills, Edit role · Deactivate / Reactivate (and Reset password), deactivation note, decisions per user chart, capability table. |
| 3 Add User (35) | Separate page `/admin/users/new`: username rules, display name, role radios, generated 16-character temporary password shown once with Copy / Show / Generate another, forced change at first sign-in, duplicate username message. |
| 3 Audit Log admin view (38) | Read-only banner; Event (default "All except status changes"), User and date-range filters that apply at once; Export CSV; Time / User / Event / Before → after / Details; refused attempts shaded; empty state with the filter summary ("No status changes found"). The admin view lists configuration and sign-in events and status changes; analysts' review decisions stay in the Senior Analyst view. |

New API: `GET/POST /api/weights`, `GET /api/models/{id}`; `/api/rounds` returns one entry per batch and round details;
`/api/checkpoints` returns the runs of each checkpoint and what a checkpoint taken now would leave out; `/api/models`
returns integrity and the confusion matrix; audit entries return `before`, `after` and `refused`, and the CSV export
has both columns. Before → after is recorded for status changes, round open/close, checkpoints, model activation and
restore, weights, network zones, user creation, role changes, deactivation, reactivation and account locks.
Migration `0006` adds the append-only `weight_versions` table (seeded as w1 from params.yaml) and the `before` / `after`
columns of `audit_events`.

Checks: 63 backend tests pass on SQLite and PostgreSQL 16; `alembic check` clean; upgrade from 0005 tested on an
existing database; lint 0 warnings; build OK; `check-stack.mjs`, the M6 browser path and the production-build demo pass.

---

# Update 5.1: review status in test data

* Decisions CSV (Review Rounds → Import decisions) accepts an optional `status` column: Unreviewed, In Review or
  Reviewed. It is saved as that analyst's status change with the same rules and audit record as the review panel
  (Reviewed needs a decision; only a Senior Analyst / SOC Lead can reopen a Reviewed alert). The round template has the column.
* Full test set `backend/sample_data/triagekite-full-test-*` (generator `make_full_test.py`): EVE file covering every
  import outcome, and decision CSVs covering every classification, reason code, confidence and review status,
  a revision, agreement, 2 conflicts, a Senior Analyst reopen, and 8 rows the importer refuses.
* Alert Queue and Overview charts: the burst line uses MAD of at least 1, like the other charts, so a few alerts
  in an otherwise quiet day are no longer all circled as bursts.
* 57 backend tests.

---

# Update 5: wireframe pass (07–09, 17–20, 24–25, 27) and sidebar

| Request | What changed |
| --- | --- |
| 1 Feedback History (24, 25) | "Decisions per day" chart (Threat / False Pos. / Needs Inv. stacked, red line = decisions on alerts that are Conflicting now). One-line filters that apply at once (classification, analyst, round, date range, Conflicting only for leads). Wireframe table: Time, Alert, Analyst + Simulated chip, Classification, Reason code (notes underneath), confidence dots, Type, Round; adjudications shaded; "kept records" note; "Page 1 of N ‹ Prev 1 2 … Next ›"; types legend. The three states of wireframe 25: no decisions, could not load (Retry), simulated record. |
| 2 Data Import (07, 08) | Upload step: approved-source banner, drag-and-drop area with Browse files, Selected file table (name, size, format, batch, status), Cancel / Start import. Result: four coloured counters, outcome donut, alert records per minute with the median + 3×MAD burst line, Rejected records (Line, Reason, Field, Excerpt) with paging, provenance box, unknown-zone values box, Import another file / Open Overview, and a picker for earlier imports. |
| 3 Network Zones (09) | Now live (was sample data). Table with alerts per zone and the automatic External / Unknown rows, Edit / Delete, Add a range, Change history, Alerts per zone chart, Save changes. Each save is a new append-only map version (z2, z3, …) used only by later imports; recorded in the Audit Log. Checks: valid CIDR without host bits, no duplicates, label rules, External/Unknown reserved, refused if someone saved in between. |
| 4 Sidebar | One flat menu per role in the wireframe order. Analyst: Overview, Alert Queue, Feedback History, Analytics, My Profile, Preferences. Lead: … Evaluation, ML Insights, Review Management ▸ Conflicts, Audit Log … Admin: Overview, Data Import, Network Zones, Scoring Weights, Model Versions, Review Rounds, Users and Roles, Audit Log, My Profile, Preferences. Round Quality Report stays an Analytics tab; Status History is per alert. |
| 5 Alert Details (17, 18) | "Alert Details" title, "Alert #id · signature" with status and Back to queue; segmented tabs. Left: Original IDS fields (read-only) rows, "Alerts from <source> · <day>" hourly chart with burst line, Similar Alerts as bars with "(less common)" and "View the N less common alerts", plus the empty / failed / low-history states of wireframe 18. Right: Priority score card (score, Rose/Fell, bar with baseline marker, versions, Why this priority?) and the Review panel (status, inline classification, reason code, notes, confidence, Cancel / Save review). Feedback history, blind-round, double-review, holdout and adjudication features kept. |
| 6 Raw EVE (19) | "Read-only · exactly as imported" bar, light record box, Copy record (copies the original line unchanged). |
| 7 Status History (20) | Timeline, oldest first, with coloured dots and named steps: Imported, Opened for review, Review saved (classification), Reopened by Senior Analyst, Adjudication saved. A classification is named only if the viewer may see it (blind rounds). |
| 8 Priority History (27) | "Priority over time" chart (priority vs dashed baseline, event markers), table Time / Event / Model / Weights / Baseline / Priority / Override, Previous and Latest cards with Rose/Fell; selecting a row opens that record's calculation. |

New API: `GET/POST /api/zones`, `GET /api/alerts/{id}/source-activity`; Feedback History returns `daily`; the import
result returns `activity`, `unknown_zone_values` and per-rejection `field` / `excerpt`; the status history returns `event`.
Migration `0005` adds the append-only `zone_maps` table, seeded from `config/zones.yaml` as z1.

Checks: 55 backend tests pass on SQLite and PostgreSQL 16; `alembic check` clean; lint 0 warnings; build OK;
`check-stack.mjs` and the browser walkthroughs (M6 path on the dev setup, live demo path on the production build) pass.

---

# Update 4: v3 merged with `feat/pj-live-alerts`

Base: backend v3 (URS features, wireframe layouts). Added from `feat/pj-live-alerts`, adapted to v3:

| From live-alerts | In the merged version |
| --- | --- |
| Docker Compose + Caddy on `127.0.0.1:8080` | `compose.yaml` (PostgreSQL 16, API, Caddy), `Caddyfile` (now with CSP and other headers for the dashboard), `backend/Dockerfile` (Python 3.13, pinned packages, non-root user), root `.env.example` |
| Vercel + Neon | `vercel.json` (Services: `/api` → FastAPI, rest → Vite). Neon `postgres://` URLs accepted; no in-process pool on Vercel; Secure cookies on Vercel; 4 MB upload limit there |
| Safe start on shared databases | Migrations run under a PostgreSQL advisory lock, so parallel cold starts do not collide |
| Accounts from environment variables | `TRIAGEKITE_{ADMIN,LEAD,ANALYST}_{USERNAME,PASSWORD}` create ready-to-use accounts once (no console needed). The SQLite seed with temporary passwords still works for development |
| `/api/health/db` | Kept (answers 503 without details when the database is down) |
| Review report + CSV | Live **Round Quality Report** (URS B-SF-03 / PUM 4.9.5: agreement, Fleiss' kappa, matrix, class balance, eligibility, conflicts) plus the live-alerts **review coverage** panel; one CSV export |
| Live Conflicts and Status History | Both pages now read real data. Conflicts lists open and adjudicated conflicts; adjudication stays on Alert Details |
| Stale-save check | Saving a review from an outdated tab is refused (409, "changed in another tab"); clicking Save twice adds no duplicate |
| Production build shows only real data | Sample pages and Analytics tabs are hidden in `npm run build` (shown in development with a notice; `VITE_SHOW_SAMPLES=true` to include) |
| Working top-bar search | Search by IP, signature or alert ID (`#308`) from any page; `%` and `_` are searched literally |
| `check-dashboard.mjs` | Ported as `check-stack.mjs` for the merged API |

Not taken from live-alerts, because v3 already meets the URS there: scrypt (v3 uses Argon2id), Origin-only
CSRF (v3 uses a CSRF token), Admin reviewing alerts (URS: analysts and leads review), the plain live queue
and details pages (v3 follows wireframes 10, 16 and the Alert Details wireframe), and its unpinned packages.

Other fixes found while merging:
* Sign-out with a wrong CSRF token used to clear the browser cookies but leave the server session open. It is now refused.
* Trained models are stored in the database (append-only table with SHA-256) instead of `backend/data/models`, so a
  hosted instance can load them; existing model files are copied in by migration `0004`.

Checks: 50 backend tests pass on SQLite and PostgreSQL 16; `alembic check` clean; lint 0 warnings; build OK;
`check-stack.mjs` passes against PostgreSQL + the production build on port 8080; browser walkthroughs of the
live-alerts demo path and the M6 path pass. Docker images could not be pulled in this test environment, so the
stack was run from the same files and settings without Docker.

---

# Update 3: learning core for milestone M6 (URS items 2–6)

| Request | What changed |
| --- | --- |
| 1 Spaces in the password | No change. Passwords are compared exactly, as in real products; a trailing space is a different password. Usernames were already trimmed. |
| 2 Session message | "Your session ended after 30 minutes of inactivity. Sign in again." |
| 3 Analyst View | Hidden from Security Analysts. Opening `/analytics?view=analyst` (or any non-Overview view) as an analyst shows Access denied and is written to the Audit Log. |
| 4a CSV feedback import (B-SF) | Review Rounds → **Import decisions…** on an open round. Rows are checked against the URS reason codes, analyst accounts and the round's batch; accepted rows become attributed, simulated records (Original / Revision / Independent review, source `csv`); rejected rows are listed with the reason. **Template CSV** download per round. Sample file `backend/sample_data/b1-feedback-sample.csv`. |
| 4b Checkpoints and eligibility (B-RP-02/03) | **Create checkpoint** freezes eligible labels. Excluded and counted: open-round decisions, Needs Investigation, unresolved conflicts, B0 and B5. Shows whether P-01 (≥ 60 labels, both classes) is met. Checkpoint tables are append-only. |
| 4c Model v1 (C-AN, P-01 to P-06) | New **Model Versions** page (replaces the demo). Decision tree (depth 4, leaf ≥ 5, balanced, seed 42) trained on a checkpoint; latest 20% by event time validates it; gate: balanced accuracy ≥ 0.60, both classes predicted, ≥ 5 validation labels per class. Saved as JSON with SHA-256 (no pickle). **Activate** / **Restore** check the hash, re-score every alert and write priority records. `S_final = clip(S_base + A_learned, 0, 100)`, `A_learned = 20(2p − 1)` when leaf support ≥ 10, never negative for Severity 1. Missing or altered file → baseline fallback with the reason. |
| 4c UI | Top bar shows `Model v1 · activated hh:mm` or `Baseline fallback · no model`. Queue: badges Rose/Fell, Low model support, Model suggests FP (hidden during fallback). **Why this priority?** shows baseline factors, the decision path, leaf support, p, A_learned, Severity-1 protection, clipping and previous value. |
| 4d Rank B2 before review | Model Versions → **Record ranking** stores the batch order under the active model (CSV export); refused once the batch has decisions. |
| 4e 20% double review (B-SF-03) | Opening a round picks 20% of the batch at random for independent double review and records the seed. Rounds table shows "x of n done"; Alert Details shows a double-review notice to reviewers. |
| Demo seed | Week file is now batch B1 with blind round R1 open; B2 is imported without a round so it can be ranked by v1 first. Steps in `backend/README.md` → "Demo: from feedback to model v1". |

New migration `0003` (columns added in place, so the append-only triggers stay). New dependency: scikit-learn (training only; scoring reads the JSON tree).

Checks: 44 backend tests pass on SQLite and PostgreSQL 16; `alembic check` clean; lint 0 warnings; build OK;
browser walkthrough of the full M6 path passes (CSV import → close R1 → checkpoint → train v1 (Validated,
balanced accuracy 0.97 on the sample) → activate → rank B2 → open R2 → adjudicate → queue badges).

Still for the team: real CIC-IDS2017 alerts through Security Onion (URS item 1, the sample is synthetic),
and merging with the team's `feature/backend-setup` branch.

---

# Update 2: wireframe layouts and password page

| Request | What changed |
| --- | --- |
| 1, 2 Set a new password page | Input boxes were invisible (their border colour was only defined inside the dashboard). Now visible on every page, with proper spacing and a full-width button. |
| 3 Overview (wireframe 05) | Trend line and "▲/▼ % vs last import" on each card; Alert Volume Over Time across capture days with outliers; click an hour for its count, difference from the median and **View alerts in this interval**; severity, category, top signatures and review status in one row. All live from `/api/overview`. |
| 4 Alert Queue (wireframes 10, 16) | Compact fallback banner, "to review / high severity" counts for the whole view, one-line filter bar, Order by segment, severity-coloured rows, priority bar, **signature count last hour** sparkline (red on a burst), "Page 1 of N ‹ Prev [1] 2 3 … Next ›" with **Rows per page**. "Assigned to me" is shown but disabled until assignment (B-FH-03) is built. |
| 5 Analytics (wireframe 44) | Live `/api/analytics/overview`: Simulated / Real / All, review date range, cards that count each alert once with sparklines, reviews per day with 7-day average and median + 3×MAD, time to review (10-minute bins, > 90 min red), classifications per day, reviews per analyst. Decisions in an open round are left out (B-SF-03). Other tabs still sample data. |
| 6 My Profile (wireframe 53) | Account, 5-week activity calendar, weekly average confidence, my classifications, recent decisions with confidence dots and round. Own decisions only. |
| 7 Preferences (wireframe 54) | Time zone, rows per page and date format saved on the server per user (new migration `0002`); used for times, the queue, Feedback History and the Audit Log. Idle timeout, password length and lockout shown locked. |

Checks: 38 backend tests pass on SQLite and PostgreSQL 16; lint 0 warnings; build OK; browser walkthrough passes.
Time to review = from the analyst setting the alert to In Review until they save the decision; reviews saved without In Review are not timed.

---

# Backend sign-in, alerts and reviews API (on top of the PR #4 roles zip)

Separate from the team repository: apply `TriageKite-backend-api.patch` on a new branch, or use this
folder as it is. Nothing was pushed anywhere.

Run: `start.bat` (Windows) or `./start.sh` (macOS/Linux). Needs Python 3.11+ and Node.js 22+.
Open http://localhost:5180 and sign in with an account printed by the first run.

## Fixed

| Review item | What changed |
| --- | --- |
| 1 No backend | New `backend/` (FastAPI, SQLAlchemy 2, Alembic, SQLite or PostgreSQL). The dashboard calls `/api` through the Vite proxy. |
| 4 Browser-only sign-in | Passwords removed from the browser. Argon2id hashes, HttpOnly session cookie, server-side 30-minute idle timeout, per-account lockout (5 failures, 15 minutes), CSRF token, forced password change at first sign-in, deactivation ends sessions, users created in Users and Roles can sign in. Old builds' plaintext passwords are wiped from localStorage on load. |
| 5 UI-only role checks | Every API route checks the role. Refusals, and pages opened by URL that the role cannot use, are written to the Audit Log. |

Pages now connected to the API: Login, first-sign-in password change, Logout, Overview, Alert Queue,
Alert Details (fields, raw EVE, status history, priority history, review form, feedback history,
similar alerts, Why this priority?), Feedback History, My Profile, Users and Roles, Data Import,
Review Rounds, Audit Log (Senior and Admin views).

Also fixed because the connected pages needed it: alert IDs in the URL (`/alerts/:id`), append-only
revisions, URS reason codes, blind rounds that analysts cannot open or close, attribution to the
signed-in user, status separate from classification, queue sort, filters, paging and search on the
server, Overview chart clicks open the filtered queue, an honest "Baseline fallback · No validated
model yet" banner instead of fixed model numbers, a Not found page, lint warnings (now 0).

## Still sample data (yellow banner on the page)

Evaluation, Analytics, Round Quality Report, ML Insights, Conflicts page, Status History page,
Override Refusals, Scoring Weights, Model Versions, Network Zones, System States. Their APIs are next.
Not built yet in the API: priority overrides, model training and activation, checkpoints, 20%
double-review sampling, Needs Investigation assignment, flagged feedback.

## Check it

* `cd backend && python -m pytest -q` → 32 passed (SQLite and PostgreSQL 16).
* `cd frontend && npm run lint && npm run build` → 0 warnings, build OK.
* A 10,000-alert import takes about 3 s (SQLite) / 5 s (PostgreSQL); P-20 allows 60 s.

---

# Changes on top of PR #4 (feat/pj-evaluation)

Frontend only. Demo data, no backend yet. Run: double-click `start.bat` (needs Node.js 22+), open http://localhost:5180

## Login and roles (wireframe 01 "Navigation and Roles")
- Demo accounts: `analyst01`, `senior01`, `admin01` (starting password `abcdefg123456`, each account has its own password).
- Not signed in -> redirected to /login. Sign out button replaces the Preview role menu.
- Menu shows only the pages of the signed-in role; a page the role cannot open shows Access denied (403).
- Change password (My Profile) now works and is used at the next sign-in (saved in this browser only).
- Passwords are checked in the browser for the demo only. Real checking belongs to the backend.
- Analyst menu has no Review group and no System States; Override Refusals and System States are no longer menu items for any role.

## Set priority override (wireframes 28, 29)
- Dialog is centred over the page. Four refusals: reason missing, value out of range, role not permitted (button hidden for Analyst), saving fails (demo checkbox).

## Alert Queue (wireframes 10, 11)
- Same page layout as the other pages. Real pagination (25 per page, pages appear only when needed).
- Hourly line chart with median + 3xMAD line; click an hour to filter; Active filters, Clear all, Back to Overview.
- What changed button moved next to Refresh. Unused Apply button removed. Row click uses in-app navigation.
- Left sidebar round progress box removed.

## Demo data
- A page refresh resets Alert Details / review / admin demo data (see main.jsx).

## Files changed
New: src/auth.js
Changed: App.jsx, Login.jsx, main.jsx, workspaceDemo.js (usernames), AccountWorkspace.jsx, AlertDetails.jsx, AlertDetails.css, AlertQueue.jsx, AlertQueue.css, Overview.css
