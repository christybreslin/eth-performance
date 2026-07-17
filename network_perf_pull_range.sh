#!/usr/bin/env bash
# Pull network-wide (all Ethereum validators) performance-aggregate for an explicit
# Unix timestamp range. Appends rows (no header) so multiple periods share one CSV.
set -euo pipefail

: "${BEACONCHAIN_API_KEY:?Set BEACONCHAIN_API_KEY in your shell first}"

OUTPUT="${1:?Usage: $0 <output.csv> <period_label> <ts_start> <ts_end>}"
PERIOD="${2:?Usage: $0 <output.csv> <period_label> <ts_start> <ts_end>}"
TS_START="${3:?Usage: $0 <output.csv> <period_label> <ts_start> <ts_end>}"
TS_END="${4:?Usage: $0 <output.csv> <period_label> <ts_start> <ts_end>}"
CHAIN="${CHAIN:-mainnet}"
URL="https://beaconcha.in/api/v2/ethereum/performance-aggregate"

HEADER="period,beaconscore_total,beaconscore_attestation,beaconscore_proposal,beaconscore_sync_committee,att_assigned,att_included,att_missed,att_correct_head,att_correct_source,att_correct_target,att_valuable_correct_head,att_valuable_correct_source,att_valuable_correct_target,att_avg_inclusion_delay,att_avg_inclusion_delay_ex_missed,sync_assigned,sync_successful,sync_missed,prop_assigned,prop_successful,prop_missed,prop_included_slashings,finality,ts_start,ts_end,error"

mkdir -p "$(dirname "$OUTPUT")"
if [ ! -f "$OUTPUT" ]; then
  echo "$HEADER" > "$OUTPUT"
fi

printf "  network period=%-12s " "$PERIOD"

body=$(jq -nc --arg chain "$CHAIN" --argjson ts_start "$TS_START" --argjson ts_end "$TS_END" \
  '{chain: $chain, range: {timestamp: {start: $ts_start, end: $ts_end}}}')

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

echo "$resp" | jq -r --arg period "$PERIOD" \
  '[
    $period,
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
    (.range.timestamp.start                  // null),
    (.range.timestamp.end                    // null),
    (.error                                  // null)
  ] | @csv' >> "$OUTPUT"
