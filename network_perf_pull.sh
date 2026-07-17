#!/usr/bin/env bash
set -euo pipefail

: "${BEACONCHAIN_API_KEY:?Set BEACONCHAIN_API_KEY in your shell first}"

OUTPUT="${1:-data/network_performance.csv}"
CHAIN="${CHAIN:-mainnet}"
URL="https://beaconcha.in/api/v2/ethereum/performance-aggregate"
WINDOWS=("7d" "30d" "90d" "all_time")

HEADER="window,beaconscore_total,beaconscore_attestation,beaconscore_proposal,beaconscore_sync_committee,att_assigned,att_included,att_missed,att_correct_head,att_correct_source,att_correct_target,att_valuable_correct_head,att_valuable_correct_source,att_valuable_correct_target,att_avg_inclusion_delay,att_avg_inclusion_delay_ex_missed,sync_assigned,sync_successful,sync_missed,prop_assigned,prop_successful,prop_missed,prop_included_slashings,finality,slot_start,slot_end,epoch_start,epoch_end,ts_start,ts_end,error"

mkdir -p "$(dirname "$OUTPUT")"
echo "$HEADER" > "$OUTPUT"

echo "Pulling network-wide performance for chain=$CHAIN over ${WINDOWS[*]}..."

for win in "${WINDOWS[@]}"; do
  printf "  %-4s " "$win"

  body=$(jq -nc --arg chain "$CHAIN" --arg win "$win" \
    '{chain: $chain, range: {evaluation_window: $win}}')

  resp=$(curl -sS -X POST "$URL" \
    -H "Authorization: Bearer $BEACONCHAIN_API_KEY" \
    -H 'Content-Type: application/json' \
    -d "$body" || echo '{"error":"curl_failed"}')

  err=$(echo "$resp" | jq -r '.error // empty')
  if [ -n "$err" ]; then
    echo "ERROR: $err"
  else
    echo "ok"
  fi

  echo "$resp" | jq -r --arg win "$win" \
    '[
      $win,
      (.data.beaconscore.total              // null),
      (.data.beaconscore.attestation        // null),
      (.data.beaconscore.proposal           // null),
      (.data.beaconscore.sync_committee     // null),
      (.data.duties.attestation.assigned    // null),
      (.data.duties.attestation.included    // null),
      (.data.duties.attestation.missed      // null),
      (.data.duties.attestation.correct_head    // null),
      (.data.duties.attestation.correct_source  // null),
      (.data.duties.attestation.correct_target  // null),
      (.data.duties.attestation.valuable_correct_head    // null),
      (.data.duties.attestation.valuable_correct_source  // null),
      (.data.duties.attestation.valuable_correct_target  // null),
      (.data.duties.attestation.avg_inclusion_delay                       // null),
      (.data.duties.attestation.avg_inclusion_delay_excluding_missed_slots // null),
      (.data.duties.sync_committee.assigned    // null),
      (.data.duties.sync_committee.successful  // null),
      (.data.duties.sync_committee.missed      // null),
      (.data.duties.proposal.assigned          // null),
      (.data.duties.proposal.successful        // null),
      (.data.duties.proposal.missed            // null),
      (.data.duties.proposal.included_slashings // null),
      (.data.finality                          // null),
      (.range.slot.start                       // null),
      (.range.slot.end                         // null),
      (.range.epoch.start                      // null),
      (.range.epoch.end                        // null),
      (.range.timestamp.start                  // null),
      (.range.timestamp.end                    // null),
      (.error                                  // null)
    ] | @csv' >> "$OUTPUT"

  sleep 0.3
done

echo
echo "Wrote $OUTPUT (${#WINDOWS[@]} rows)"
