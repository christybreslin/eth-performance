# Bitwise · Ethereum Validator Performance Dashboard

Self-contained static site + data-pull scripts. Drop this directory anywhere, serve it
with any static file server, and refresh the data with one shell command.

---

## 1. Contents

```
.
├── index.html                   ← single-page app, hash-routed tabs
├── site.css                     ← all UI styles (no external CSS deps)
├── app.js                       ← loads CSVs, renders charts/tables
├── styles/fonts.css             ← @font-face rules
├── assets/fonts/                ← 4 woff2 files (Items, Neue Montreal, NM Mono)
├── data/                        ← 5 CSVs the app fetches at runtime
│   ├── lido_performance_7d.csv
│   ├── lido_performance_30d.csv
│   ├── lido_performance_90d.csv
│   ├── lido_performance_all_time.csv
│   └── network_performance.csv
├── pull_all.sh                  ← one-shot: refresh every CSV
├── lido_perf_pull.sh            ← per-operator Lido sub-entity pull
├── network_perf_pull.sh         ← network-wide baseline pull
└── lido.txt                     ← input list of Lido sub-entity operators (JSON)
```

The Bitwise wordmark is inlined in `index.html` as SVG — no external logo asset.

---

## 2. Run the site

The app fetches CSVs via `fetch()`, so you must serve over HTTP (file:// will fail
on CORS). Any static server works:

```bash
# python (no deps)
python3 -m http.server 8000

# node
npx --yes http-server -p 8000 -c-1

# caddy / nginx / etc — just point document root at this directory
```

Open <http://localhost:8000>. Use the `7d / 30d / 90d` switch in the nav to change
the active window; the URL hash drives tab routing (`#home`, `#dashboard`,
`#compare`, `#operators`, `#methodology`).

---

## 3. Refresh data from beaconcha.in

### 3.1 Prerequisites

- `bash`, `curl`, `jq` (install jq via `brew install jq` on macOS)
- A beaconcha.in v2 API key, exported as `BEACONCHAIN_API_KEY`

```bash
export BEACONCHAIN_API_KEY="bc_xxxxxxxxxxxxxxxxxxxxxxxx"
```

### 3.2 One-shot refresh

From this directory:

```bash
./pull_all.sh
```

This pulls 7d / 30d / 90d / all_time Lido per-operator data, plus the
4-window network baseline, into `./data/`. ~40 sub-entities × 4 windows =
~160 calls + 4 baseline calls; budget ~1.5 minutes total at the default 0.3s
pacing.

### 3.3 Endpoints used

| Purpose | Endpoint | Script |
| --- | --- | --- |
| Lido sub-entity rollup | `POST https://beaconcha.in/api/v2/ethereum/validators/performance-aggregate` | `lido_perf_pull.sh` |
| Network-wide baseline | `POST https://beaconcha.in/api/v2/ethereum/performance-aggregate` | `network_perf_pull.sh` |

Both accept `range.evaluation_window ∈ {"24h", "7d", "30d", "90d", "all_time"}`
— all rolling except `all_time`, which is since validator activation. This
dashboard pulls 7d/30d/90d/all_time (not 24h).

beaconcha.in's docs also describe fixed calendar/epoch/slot ranges under the
same `range` field (`range.timestamp`, `range.epoch`, `range.slot`) — as of
2026-07, these are explicitly documented as "coming soon, exclusively for
Scale and Enterprise plans" and return `HTTP 400` on every plan tier today,
confirmed via live test calls with the exact schema. Not usable yet.

### 3.4 Per-operator request shape

`lido_perf_pull.sh` POSTs once per sub-entity:

```json
{
  "validator": { "entity": "Lido", "sub_entity": "Attestant (BVI) Limited" },
  "range":     { "evaluation_window": "90d" }
}
```

Response is flattened into one CSV row per operator with these columns
(see header in `lido_perf_pull.sh:13`):

```
sub_entity, validator_count,
beaconscore_total, beaconscore_attestation, beaconscore_proposal, beaconscore_sync_committee,
att_assigned, att_included, att_missed,
att_correct_head, att_correct_source, att_correct_target,
att_valuable_correct_head, att_valuable_correct_source, att_valuable_correct_target,
att_avg_inclusion_delay, att_avg_inclusion_delay_ex_missed,
sync_assigned, sync_successful, sync_missed,
prop_assigned, prop_successful, prop_missed, prop_included_slashings,
finality, error
```

### 3.5 Network-baseline request shape

`network_perf_pull.sh` POSTs once per window (`7d`, `30d`, `90d`):

```json
{ "chain": "mainnet", "range": { "evaluation_window": "7d" } }
```

Response is flattened to one CSV row per window with the same duty/score columns
plus the slot/epoch/timestamp range bounds (see header in
`network_perf_pull.sh:11`).

### 3.6 Run scripts individually

```bash
# Lido pull (single window)
./lido_perf_pull.sh lido.txt data/lido_performance_90d.csv 90d

# Network baseline (all 3 windows)
./network_perf_pull.sh data/network_performance.csv
```

`lido_perf_pull.sh` positional args: `$1` = input JSON, `$2` = output CSV,
`$3` = window. Override entity via `ENTITY=Lido` (default) and pacing via
`SLEEP_SEC=0.3`.

---

## 4. Updating the operator list

`lido.txt` is a JSON file with the schema below — re-pull it from the
`/lido/operators` (or equivalent overview) endpoint and replace the file. The
pull script reads it via `jq` and dedupes on `sub_entity`:

```json
{
  "data": [
    {
      "sub_entity": "Attestant (BVI) Limited",
      "validator_count": 11244,
      "beaconscore": 0.99782073,
      "net_share": 0.005880628
    }
  ]
}
```

Operators with `net_share == 0` or null `beaconscore` are still pulled but
typically excluded from peer comparisons in the UI (see Methodology tab).
Currently excluded from rate/rank comparisons: **Kiln, Jump Crypto, Anyblock
Analytics** (missing duty data) and **A41** (sample size too small).
Comparable population = 35.

---

## 5. Comparator definitions (used by the UI)

- **Bitwise** = `Attestant (BVI) Limited` as registered with Lido.
- **Institutional peers** = simple mean across Blockdaemon, Galaxy, Figment,
  P2P.org, Twinstake.
- **Lido median** = cross-operator median across the 35 comparable operators.
- **Network** = mainnet aggregate over the same window
  (`network_performance.csv`).

---

## 6. Relocating

Everything the runtime needs is inside this directory. To move the bundle:

```bash
cp -R dashboard-app /wherever/you/want/
cd /wherever/you/want/dashboard-app
python3 -m http.server 8000
```

No path edits required — every reference in the HTML/CSS/JS is relative.
