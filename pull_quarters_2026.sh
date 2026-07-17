#!/usr/bin/env bash
# Pull Lido sub-entity performance for Q1 2026, Q2 2026, and Q1+Q2 2026 combined
# (Unix timestamp range selector) into a single CSV with a `period` column.
set -euo pipefail

: "${BEACONCHAIN_API_KEY:?Set BEACONCHAIN_API_KEY in your shell first}"

cd "$(dirname "$0")"
mkdir -p data

INPUT="${1:-lido.txt}"
OUTPUT="${2:-data/lido_performance_quarters_2026.csv}"

rm -f "$OUTPUT"

# Q1 2026: 2026-01-01T00:00:00Z .. 2026-03-31T23:59:59Z
Q1_START=1767225600
Q1_END=1775001599

# Q2 2026: 2026-04-01T00:00:00Z .. 2026-06-30T23:59:59Z
Q2_START=1775001600
Q2_END=1782863999

# Q1+Q2 2026: 2026-01-01T00:00:00Z .. 2026-06-30T23:59:59Z
H1_START=$Q1_START
H1_END=$Q2_END

echo "============================================================"
echo "Lido sub-entity performance — Q1 2026 / Q2 2026 / Q1+Q2 2026"
echo "============================================================"

echo
echo "--- Q1 2026 ---"
./lido_perf_pull_range.sh "$INPUT" "$OUTPUT" "Q1_2026" "$Q1_START" "$Q1_END"

echo
echo "--- Q2 2026 ---"
./lido_perf_pull_range.sh "$INPUT" "$OUTPUT" "Q2_2026" "$Q2_START" "$Q2_END"

echo
echo "--- Q1+Q2 2026 ---"
./lido_perf_pull_range.sh "$INPUT" "$OUTPUT" "Q1_Q2_2026" "$H1_START" "$H1_END"

echo
echo "============================================================"
echo "Done. Combined CSV: $OUTPUT"
echo "============================================================"
