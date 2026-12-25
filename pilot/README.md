# Tuesday pilot on the TriageKite branch

Use an empty local demo database with the app running as described in the [project README](../README.md). Existing installations keep their data. Check Overview before importing. If it already has the pilot, skip the upload.

## Prepare the input

Get the original TriageKite-CIC2017-EVE-and-Timing.zip from the team privately. From the repository root in Windows CMD run

```cmd
python pilot\prepare.py "%USERPROFILE%\Downloads\TriageKite-CIC2017-EVE-and-Timing.zip"
```

The script reads original-prefix-eve/Tuesday/eve.json in order and retains the first 10,000 complete alert lines with distinct flow ID, signature ID and timestamp keys. It skips 407 incomplete alerts and three repeated keys during selection. It verifies the exact bytes against the SHA-256 in the [live receipt](live-tuesday-10k-result.json). Keep the generated JSONL and ZIP out of Git.

## Import once

1. Sign in as System Admin and open Data Import. On a fresh demo, set the approved source to CIC-IDS2017 Tuesday prefix, standalone Suricata 8.0.8, ET Open. Leave Security Onion version empty. Record offline Docker replay followed by the selection above. Save the source before uploading.
2. Select Tuesday-10000.jsonl from the repository root and choose B0 (pilot). Import once. Expect 10,000 accepted, zero rejected and zero duplicates on an empty database.
3. Check Overview and the analyst and lead queues. Each should total 10,000. The detailed chart uses 85 ten-second intervals on 4 July 2017 UTC. Select the hourly view to see the original breakdown. Other datasets spanning 30 minutes or longer retain the hourly view.

## What was measured

The original local Docker/PostgreSQL run took 4.004 seconds for the upload API and 4.205 seconds from starting the upload through both authenticated reviewer queue responses. Each returned the first 25 records and a total of 10,000. The 60-second ingestion target was met in this run. Detection, selection, login and browser rendering were excluded. This is historical evidence and individual installations may vary.

Of the selected alerts, 9,759 flag invalid TCPv4 checksums. This pilot measures ingestion. It does not establish 10,000 attacks, Security Onion performance or model accuracy. Keep B0 separate from formal evaluation.
