#!/usr/bin/env bash
# Pull Lido sub-entity performance-aggregate in weekly Unix-timestamp buckets,
# 2025-01-01 through 2026-06-30 (78 weeks), for every sub-entity in lido.txt.
# Resumable: re-running skips (week, sub_entity) rows already present in OUTPUT.
set -euo pipefail

: "${BEACONCHAIN_API_KEY:?Set BEACONCHAIN_API_KEY in your shell first}"

INPUT="${1:-lido.txt}"
OUTPUT="${2:-data/lido_performance_weekly_2025_H1_2026.csv}"
ENTITY="${ENTITY:-Lido}"
SLEEP_SEC="${SLEEP_SEC:-0.3}"
URL="https://beaconcha.in/api/v2/ethereum/validators/performance-aggregate"

HEADER="week_start,week_end,sub_entity,validator_count,beaconscore_total,beaconscore_attestation,beaconscore_proposal,beaconscore_sync_committee,att_assigned,att_included,att_missed,att_correct_head,att_correct_source,att_correct_target,att_valuable_correct_head,att_valuable_correct_source,att_valuable_correct_target,att_avg_inclusion_delay,att_avg_inclusion_delay_ex_missed,sync_assigned,sync_successful,sync_missed,prop_assigned,prop_successful,prop_missed,prop_included_slashings,finality,ts_start,ts_end,error"

mkdir -p "$(dirname "$OUTPUT")"
if [ ! -f "$OUTPUT" ]; then
  echo "$HEADER" > "$OUTPUT"
fi

BASE_TS=1735689600   # 2025-01-01T00:00:00Z
WEEK_SEC=604800
TOTAL_WEEKS="${TOTAL_WEEKS:-78}"

mapfile -t OPS < <(jq -sr '
  [.[].data[]]
  | unique_by(.sub_entity)
  | sort_by(.net_share) | reverse
  | .[] | [.sub_entity, .validator_count] | @tsv
' "$INPUT")
TOTAL_OPS=${#OPS[@]}

# Precompute the set of (week_start, week_end, sub_entity) rows already in
# OUTPUT, quote-stripped so this is robust regardless of how the file was
# last quoted/rewritten. Built once here instead of grep-per-row against a
# growing file, which is both slow and was previously broken by a dedup pass
# that changed the quoting style out from under it.
declare -A DONE
while IFS=',' read -r ws we sub _rest; do
  ws="${ws%\"}"; ws="${ws#\"}"
  we="${we%\"}"; we="${we#\"}"
  sub="${sub%\"}"; sub="${sub#\"}"
  DONE["${ws}|${we}|${sub}"]=1
done < <(tail -n +2 "$OUTPUT")

echo "Pulling $TOTAL_OPS sub-entities x $TOTAL_WEEKS weeks (2025-01-01 .. 2026-06-30) into $OUTPUT"
echo "Resuming — ${#DONE[@]} (week, operator) rows already present, will be skipped."

for ((week = 0; week < TOTAL_WEEKS; week++)); do
  ts_start=$((BASE_TS + week * WEEK_SEC))
  ts_end=$((ts_start + WEEK_SEC - 1))
  week_start_date=$(date -u -r "$ts_start" +%Y-%m-%d)
  week_end_date=$(date -u -r "$ts_end" +%Y-%m-%d)

  echo "--- Week $((week + 1))/$TOTAL_WEEKS: $week_start_date .. $week_end_date ---"
  i=0
  for row in "${OPS[@]}"; do
    i=$((i + 1))
    sub="${row%%$'\t'*}"
    vcount="${row##*$'\t'}"

    if [ -n "${DONE["${week_start_date}|${week_end_date}|${sub}"]:-}" ]; then
      continue
    fi

    printf "  [%2d/%d] %-32s " "$i" "$TOTAL_OPS" "$sub"

    body=$(jq -nc \
      --arg entity "$ENTITY" --arg sub "$sub" \
      --argjson ts_start "$ts_start" --argjson ts_end "$ts_end" \
      '{validator: {entity: $entity, sub_entity: $sub}, range: {timestamp: {start: $ts_start, end: $ts_end}}}')

    resp=$(curl -sS -X POST "$URL" \
      -H "Authorization: Bearer $BEACONCHAIN_API_KEY" \
      -H 'Content-Type: application/json' \
      -d "$body" || echo '{"error":"curl_failed"}')

    err=$(echo "$resp" | jq -r '.error // empty')
    if [ -n "$err" ]; then echo "ERROR: $err"; else echo "ok"; fi

    echo "$resp" | jq -r \
      --arg ws "$week_start_date" --arg we "$week_end_date" --arg sub "$sub" --argjson vc "${vcount:-null}" \
      '[
        $ws, $we, $sub, $vc,
        (.data.beaconscore.total // null),
        (.data.beaconscore.attestation // null),
        (.data.beaconscore.proposal // null),
        (.data.beaconscore.sync_committee // null),
        (.data.duties.attestation.assigned // null),
        (.data.duties.attestation.included // null),
        (.data.duties.attestation.missed // null),
        (.data.duties.attestation.correct_head // null),
        (.data.duties.attestation.correct_source // null),
        (.data.duties.attestation.correct_target // null),
        (.data.duties.attestation.valuable_correct_head // null),
        (.data.duties.attestation.valuable_correct_source // null),
        (.data.duties.attestation.valuable_correct_target // null),
        (.data.duties.attestation.avg_inclusion_delay // null),
        (.data.duties.attestation.avg_inclusion_delay_excluding_missed_slots // null),
        (.data.duties.sync_committee.assigned // null),
        (.data.duties.sync_committee.successful // null),
        (.data.duties.sync_committee.missed // null),
        (.data.duties.proposal.assigned // null),
        (.data.duties.proposal.successful // null),
        (.data.duties.proposal.missed // null),
        (.data.duties.proposal.included_slashings // null),
        (.data.finality // null),
        (.range.timestamp.start // null),
        (.range.timestamp.end // null),
        (.error // null)
      ] | @csv' >> "$OUTPUT"

    sleep "$SLEEP_SEC"
  done
done

echo
echo "Done. Wrote $OUTPUT"
