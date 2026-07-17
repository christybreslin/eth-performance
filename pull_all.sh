#!/usr/bin/env bash
# Pull every dataset the site needs, for 7d / 30d / 90d / all_time windows.
# Output goes to ./data/.
set -euo pipefail

: "${BEACONCHAIN_API_KEY:?Set BEACONCHAIN_API_KEY in your shell first}"

cd "$(dirname "$0")"
mkdir -p data

WINDOWS=("7d" "30d" "90d" "all_time")

echo "============================================================"
echo "Lido sub-entity performance — 35+ operators × 4 windows"
echo "============================================================"
for win in "${WINDOWS[@]}"; do
  echo
  echo "--- WINDOW=$win ---"
  ./lido_perf_pull.sh lido.txt "data/lido_performance_${win}.csv" "$win"
done

echo
echo "============================================================"
echo "Network-wide baseline — 4 windows in one file"
echo "============================================================"
./network_perf_pull.sh data/network_performance.csv

echo
echo "============================================================"
echo "Done. Files written to data/:"
echo "============================================================"
ls -la data/
