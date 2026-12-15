# December 17 demonstration readiness

Verification performed on December 16, 2026. The local demonstration uses three small sets of alerts derived from CIC-IDS2017 captures and a PostgreSQL database. The Security Onion deployment and the adaptive model have separate acceptance criteria.

## Verified for the demonstration

| Check | Result |
| --- | --- |
| Local browser and PostgreSQL | The Docker Compose regression passed with three roles, import permissions, read permissions, revisions, conflicts, UTC grouping, pagination and aggregation. It imported 353 synthetic records in the disposable regression database. |
| CIC alert compatibility | 20 EVE records each from Tuesday, Monday and Friday imported successfully. No rows were rejected. |
| Overview after further imports | The Overview stayed open in a second tab. Its count changed from 0 to 20, 40 and 60 as consecutive imports finished, without reloading the page. The update reaches tabs of the same origin and browser profile. Returning to a visible Overview also fetches current counts. |
| Alert search and review flow | A browser walkthrough searched a Suricata signature and verified Alert Details, one original review plus one revision, Feedback History, Analytics and CSV export. The reviewer decision is a workflow demonstration. |
| Historical lab capture | `lab2.pcap` contains 199 packets dated 2018-08-09 from 14:24:17.100664 UTC to 14:24:34.541507 UTC. Use that absolute window when checking Hunt. The local `lab2-eve.json` file was empty. |
| Local Suricata comparison | Standalone Suricata 8.0.8 with ET Open read all 199 lab packets and wrote 107 alert events, with checksum warnings. These results only establish behavior for this local analyzer configuration. |

## Source and processing

Suricata 8.0.8 ran offline with ET Open and read complete packet blocks from each capture prefix. Export files contain selected alert fields for display, with packet payloads omitted. The original packet timestamps are retained. Informational signatures and decoder events can occur in the samples. The detector totals do not establish attack counts or model accuracy.

| Day | Prefix size in bytes | Packets read | Suricata alert events observed | Dashboard sample |
| --- | ---: | ---: | ---: | ---: |
| Monday | 67,108,800 | 109,931 | 9,651 | 20 |
| Tuesday | 268,434,740 | 338,599 | 46,198 | 20 |
| Friday | 67,108,016 | 87,081 | 10,864 | 20 |

The dataset overview includes the research paper citation. The public mirror was pinned to revision `e810c1c`. Capture and rule fingerprints are included with the local evidence. [UNB CIC-IDS2017](https://www.unb.ca/cic/datasets/ids-2017.html) · [Monday](https://huggingface.co/datasets/bvsam/cic-ids-2017/blob/e810c1c/pcap/Monday-WorkingHours.pcap) · [Tuesday](https://huggingface.co/datasets/bvsam/cic-ids-2017/blob/e810c1c/pcap/Tuesday-WorkingHours.pcap) · [Friday](https://huggingface.co/datasets/bvsam/cic-ids-2017/blob/e810c1c/pcap/Friday-WorkingHours.pcap)

## Remaining acceptance work

| Work | Status and next verification |
| --- | --- |
| Security Onion Import Node | The known VM SSH connection timed out. VM role and configuration, Zeek ingestion into Elasticsearch and Hunt, the node's Suricata rule issue, its generated EVE output, and Security Onion dashboard screenshots still need verification on the VM. The captured lab timestamps are ready for the Hunt check. |
| Full CIC exports | The three prefix samples are ready for the dashboard demonstration. Selection and processing of the full team-approved corpus still need the original pipeline. |
| Mock and partial pages | Evaluation, ML Insights, before/after ranking, round management, Override Refusals, zone configuration, scoring weights, model version and candidate activation screens use demonstration data. The live Conflicts page can list disagreements. Formal conflict adjudication and blind rounds remain pending. The exported live report covers saved decisions and review coverage. |
| Baseline, explanations and priority history | Original severity and current live queue behavior are implemented. The live baseline score requires the team's approved severity/category mappings and recurrence normalization from the Parameter Register. Score explanations, versioned Priority History and fallback then require live integration. Prototype screens are available as design references. |
| B0–B5 and model validation | The planning template is available. Actual batch membership requires an approved corpus, stable event and flow IDs, timestamps, hashes, and matched evaluation labels with ambiguous/unmatched outcomes recorded separately. Preserve flow groups across splits. Keep B0 for calibration and seal B5 until model and metric rules are frozen. |
| Feedback training and re-ranking | Structured analyst feedback, revisions and role controls are implemented in the live workspace. Eligible snapshots, blinded review cycles, training, validation, ranking updates and evaluation remain pending. The URS calls for at least 60 eligible resolved labels across both classes and at least five labels per class in the chronological validation split. At least two cycles must pass validation before reporting validated adaptive learning. |
| Hosted deployment | Vercel and Neon verification belongs to the deployment workstream. The results here came from local Docker. |
