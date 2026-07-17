// ============================================================
//  Bitwise · Ethereum Validator Performance — site app
// ============================================================
//  Loads three Lido per-window CSVs + the network baseline CSV,
//  then renders: hero KPIs, ranked bar chart with hover, four
//  component cards, dark feature stat row, and a sortable full
//  operator table. Window switching, theme toggle, scroll-spy,
//  and search are all client-side.
// ============================================================

const ATTESTANT_KEY = "Attestant (BVI) Limited";   // beaconcha.in raw key
const BITWISE_LABEL = "Bitwise";                    // user-facing label
const EXCLUDED = new Set(["Kiln", "Jump Crypto", "Anyblock Analytics", "A41"]);
const INSTITUTIONAL_PEERS = ["Blockdaemon", "Galaxy", "Figment", "P2P.org", "Twinstake"];
const INSTITUTIONAL_SET = new Set(INSTITUTIONAL_PEERS);
const WINDOW_LABEL = {
  "7d": "7d", "30d": "30d", "90d": "90d", "all_time": "all-time",
  "2025": "2025", "Q1_2026": "Q1 2026", "Q2_2026": "Q2 2026",
  "H1_2026": "H1 2026", "2025_H1_2026": "2025–H1 2026",
};
const windowLabel = w => WINDOW_LABEL[w] || w;

// Calendar-range windows (Unix-timestamp selector) — as opposed to the
// original rolling windows (7d/30d/90d/all_time). The network-wide
// performance-aggregate endpoint doesn't support custom timestamp ranges yet
// (only evaluation_window), so these borrow the all-time network aggregate
// as an approximate baseline — see loadAll() and the custom-range callout.
const CUSTOM_RANGE_WINDOWS = new Set(["2025", "Q1_2026", "Q2_2026", "H1_2026", "2025_H1_2026"]);
const isCustomRange = w => CUSTOM_RANGE_WINDOWS.has(w);

// ----- Trends tab — weekly time series, 2025 through H1 2026 -----
// Each file is wide-format: week_start,week_end,Bitwise,Lido_mean,Lido_median,Institutional_mean,Institutional_median
// beaconscore_* values are 0-1 fractions; *_rate values are already 0-100 percentages; avg_inclusion_delay is in slots.
const TRENDS_METRICS = [
  { key: "beaconscore_total",       file: "data/weekly_bitwise_vs_averages_beaconscore_total.csv",       label: "BeaconScore total",             unit: "score · higher is better",        fmt: v => (v * 100).toFixed(3) + "%", hero: true },
  { key: "beaconscore_attestation", file: "data/weekly_bitwise_vs_averages_beaconscore_attestation.csv", label: "BeaconScore · attestation",     unit: "score · higher is better",        fmt: v => (v * 100).toFixed(3) + "%" },
  { key: "beaconscore_proposal",    file: "data/weekly_bitwise_vs_averages_beaconscore_proposal.csv",    label: "BeaconScore · proposal",        unit: "score · higher is better",        fmt: v => (v * 100).toFixed(3) + "%" },
  { key: "beaconscore_sync",        file: "data/weekly_bitwise_vs_averages_beaconscore_sync.csv",        label: "BeaconScore · sync committee",  unit: "score · higher is better",        fmt: v => (v * 100).toFixed(3) + "%" },
  { key: "att_missed_rate",         file: "data/weekly_bitwise_vs_averages_att_missed_rate.csv",         label: "Missed attestations",           unit: "% of assigned · lower is better", fmt: v => v.toFixed(3) + "%" },
  { key: "prop_missed_rate",        file: "data/weekly_bitwise_vs_averages_prop_missed_rate.csv",        label: "Missed proposals",              unit: "% of assigned · lower is better", fmt: v => v.toFixed(2) + "%" },
  { key: "sync_success_rate",       file: "data/weekly_bitwise_vs_averages_sync_success_rate.csv",       label: "Sync committee success",        unit: "% of assigned · higher is better",fmt: v => v.toFixed(2) + "%" },
  { key: "avg_inclusion_delay",     file: "data/weekly_bitwise_vs_averages_avg_inclusion_delay.csv",     label: "Avg inclusion delay",           unit: "slots · lower is better",         fmt: v => v.toFixed(4) },
];
const TRENDS_SERIES = [
  { key: "Bitwise",            label: "Bitwise",             color: "var(--chart-bar-accent)", emphasize: true },
  { key: "Lido_mean",          label: "Lido mean",           color: "var(--chart-axis)" },
  { key: "Institutional_mean", label: "Institutional mean",  color: "var(--peer-deep)" },
];

const COUNTER_FIELDS = [
  "validator_count",
  "att_assigned", "att_included", "att_missed",
  "att_correct_head", "att_correct_source", "att_correct_target",
  "att_valuable_correct_head", "att_valuable_correct_source", "att_valuable_correct_target",
  "sync_assigned", "sync_successful", "sync_missed",
  "prop_assigned", "prop_successful", "prop_missed", "prop_included_slashings",
];
const MEAN_FIELDS = [
  "beaconscore_total", "beaconscore_attestation",
  "beaconscore_proposal", "beaconscore_sync_committee",
  "att_avg_inclusion_delay", "att_avg_inclusion_delay_ex_missed",
];

const STATE = {
  window: "2025_H1_2026",
  tab: "home",
  lido:    { "7d": null, "30d": null, "90d": null, "all_time": null,
             "2025": null, "Q1_2026": null, "Q2_2026": null, "H1_2026": null, "2025_H1_2026": null },
  network: { "7d": null, "30d": null, "90d": null, "all_time": null,
             "2025": null, "Q1_2026": null, "Q2_2026": null, "H1_2026": null, "2025_H1_2026": null },
  trends: {},        // metric key -> parsed weekly rows (Bitwise vs Lido mean vs Institutional mean)
  sortKey: "beaconscore_total",
  sortDir: "desc",
  showExcluded: false,
  searchTerm: "",
  theme: "light",
  selectedOperator: ATTESTANT_KEY,
  compareMode: "value",        // "value" | "rank" | "delta"
  compareSort: "beaconscore_total",
  compareSortDir: "desc",
  compareAnchor: ATTESTANT_KEY, // which operator is the "Δ vs" anchor
};

// ----- Performance metrics — used by rank-density and spider perf axes
const PERF_METRICS = [
  { key: "BS·TOTAL",     label: "BS · TOTAL",     getter: r => r.beaconscore_total },
  { key: "BS·ATT",       label: "BS · ATT",       getter: r => r.beaconscore_attestation },
  { key: "ATT·SUCCESS",  label: "ATT · SUCCESS",  getter: r => r.att_assigned ? r.att_included / r.att_assigned : null },
  { key: "ATT·HEAD",     label: "ATT · HEAD",     getter: r => r.att_assigned ? r.att_correct_head / r.att_assigned : null },
  { key: "ATT·TARGET",   label: "ATT · TARGET",   getter: r => r.att_assigned ? r.att_correct_target / r.att_assigned : null },
  { key: "ATT·EARNED",   label: "ATT · EARNED",   getter: r => r.att_assigned ? r.att_valuable_correct_target / r.att_assigned : null },
  { key: "BS·SYNC",      label: "BS · SYNC",      getter: r => r.beaconscore_sync_committee },
  { key: "SYNC·SUCCESS", label: "SYNC · SUCCESS", getter: r => r.sync_assigned ? r.sync_successful / r.sync_assigned : null },
  { key: "BS·PROP",      label: "BS · PROP",      getter: r => r.beaconscore_proposal },
  { key: "PROP·SUCCESS", label: "PROP · SUCCESS", getter: r => r.prop_assigned ? r.prop_successful / r.prop_assigned : null },
];

// ----- CSV ---------------------------------------------------
function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = splitRow(lines[0]);
  return lines.slice(1).map(line => {
    const cells = splitRow(line);
    const row = {};
    header.forEach((h, i) => { row[h] = coerce(cells[i]); });
    return row;
  });
}
function splitRow(line) {
  const out = []; let cur = ""; let inQ = false;
  for (const c of line) {
    if (c === '"') inQ = !inQ;
    else if (c === ',' && !inQ) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
function coerce(v) {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : v;
}

// ----- Domain ------------------------------------------------
function comparable(rows) {
  return rows.filter(r => !EXCLUDED.has(r.sub_entity) && r.beaconscore_total != null);
}
function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) >> 1] : 0.5 * (s[n / 2 - 1] + s[n / 2]);
}
function summarize(rows, getVal) {
  const vals = rows.map(getVal).filter(v => v != null);
  return { min: Math.min(...vals), median: median(vals), max: Math.max(...vals) };
}
function bitwiseRow(rows) { return rows.find(r => r.sub_entity === ATTESTANT_KEY); }
function display(name)    { return name === ATTESTANT_KEY ? BITWISE_LABEL : name; }
function instPeerRows(rows) { return rows.filter(r => INSTITUTIONAL_SET.has(r.sub_entity)); }

// Aggregate a list of rows into a single synthetic row.
// Counters sum, score/timing fields are simple-mean (per spec — "Institutional peer MEAN").
// For the *derived* rate fields used elsewhere (att_included/assigned etc.), the rate helpers
// will compute correctly from the summed counters.
function meanRow(rows, label) {
  if (!rows.length) return null;
  const out = { sub_entity: label };
  for (const f of COUNTER_FIELDS) out[f] = rows.reduce((s, r) => s + (r[f] || 0), 0);
  for (const f of MEAN_FIELDS) {
    const vals = rows.map(r => r[f]).filter(v => v != null);
    out[f] = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  }
  return out;
}

// All four comparators for a given window — Bitwise, Institutional peers (mean), Lido median, Network.
function comparators(window) {
  const rows = STATE.lido[window];
  const peers = comparable(rows);
  const bitwise = bitwiseRow(rows);
  const inst    = meanRow(instPeerRows(rows), "Institutional peers");
  const lidoMed = lidoMedianRow(peers);
  const net     = STATE.network[window];
  return { bitwise, inst, lidoMed, net };
}

// Rank position of `value` if inserted into a sorted-descending list of peer values.
// Returns 1 = best, n = worst. Treats null/missing as worst.
function rankPosition(value, peerValues) {
  if (value == null) return Infinity;
  let beaten = 0;
  for (const v of peerValues) {
    if (v == null) continue;
    if (v > value) beaten += 1;
  }
  return beaten + 1;
}

// For a candidate row, compute its rank in each performance metric within the
// comparable Lido peer population. Returns array of {metric, rank}.
function rankProfile(candidate, peers) {
  return PERF_METRICS.map(m => {
    const peerVals = peers.map(m.getter);
    const cv = m.getter(candidate);
    return { metric: m, rank: rankPosition(cv, peerVals), value: cv };
  });
}

// Rank-density at threshold N — fraction of metrics where rank ≤ N.
function rankDensity(profile, threshold) {
  const wins = profile.filter(p => p.rank <= threshold).length;
  return wins / profile.length;
}

// Build a synthetic row carrying per-metric medians across comparable Lido peers.
// Counters are not meaningful; we only fill the score/timing/rate-source fields the renderers use.
function lidoMedianRow(peers) {
  const out = { sub_entity: "Lido median" };
  for (const f of MEAN_FIELDS) {
    const vals = peers.map(r => r[f]).filter(v => v != null);
    out[f] = vals.length ? median(vals) : null;
  }
  // Median rates (computed per-row, then median across rows)
  const rateMedians = {
    att_included_rate: median(peers.map(rateAttIncluded).filter(v => v != null)),
    sync_rate:         median(peers.map(rateSync).filter(v => v != null)),
    prop_rate:         median(peers.map(rateProp).filter(v => v != null)),
  };
  out.__rates = rateMedians;
  // Counters left null — the spider chart prefers explicit getters so this is fine.
  return out;
}

const rateAttIncluded = r => r?.__rates?.att_included_rate ?? (r.att_assigned ? r.att_included    / r.att_assigned : null);
const rateAttMissed   = r => r.att_assigned ? r.att_missed      / r.att_assigned : null;
const rateSync        = r => r?.__rates?.sync_rate           ?? (r.sync_assigned ? r.sync_successful / r.sync_assigned : null);
const rateProp        = r => r?.__rates?.prop_rate           ?? (r.prop_assigned ? r.prop_successful / r.prop_assigned : null);

// ----- Format -----------------------------------------------
const pct  = x => x == null ? "—" : (x * 100).toFixed(2) + "%";
const pct3 = x => x == null ? "—" : (x * 100).toFixed(3) + "%";
const num  = x => x == null ? "—" : Number(x).toLocaleString();
const slot = x => x == null ? "—" : x.toFixed(4);
const fmtDate = ts => ts == null ? "—" : new Date(ts * 1000).toISOString().slice(0, 10);

// Signed-percent formatter for performance-rate deltas. The underlying values
// are percentages; the delta uses the same unit (%) — no separate "bps"/"pp"
// suffix. Reads naturally next to the values themselves.
const signedPct = x => {
  if (x == null) return "—";
  const v = x * 100;
  if (Math.abs(v) < 0.005) return "0.00%";
  const sign = v > 0 ? "+" : "−";
  return sign + Math.abs(v).toFixed(2) + "%";
};
// Legacy aliases — keep call-sites working until they're renamed.
const signedPp  = signedPct;
const signedBps = signedPct;
const deltaCls  = x => x == null ? "neutral" : (x >= 0 ? "" : "neg");

const escapeHtml = s => String(s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// ----- Theme -------------------------------------------------
function applyTheme(t) {
  STATE.theme = t;
  document.body.classList.toggle("theme-dark", t === "dark");
  document.body.classList.toggle("theme-light", t === "light");
  try { localStorage.setItem("bw_theme", t); } catch {}
}
function initTheme() {
  let t = "light";
  try { t = localStorage.getItem("bw_theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch {}
  applyTheme(t);
}

// ----- Loader ------------------------------------------------
async function fetchCsv(path) {
  const res = await fetch(path, { cache: "no-cache" });
  if (!res.ok) throw new Error(`fetch ${path}: ${res.status}`);
  return parseCsv(await res.text());
}
async function loadAll() {
  const [d7, d30, d90, dAll, d2025, dQ1, dQ2, dH1, d25H1, net] = await Promise.all([
    fetchCsv("data/lido_performance_7d.csv"),
    fetchCsv("data/lido_performance_30d.csv"),
    fetchCsv("data/lido_performance_90d.csv"),
    fetchCsv("data/lido_performance_all_time.csv"),
    fetchCsv("data/lido_performance_2025.csv"),
    fetchCsv("data/lido_performance_Q1_2026.csv"),
    fetchCsv("data/lido_performance_Q2_2026.csv"),
    fetchCsv("data/lido_performance_H1_2026.csv"),
    fetchCsv("data/lido_performance_2025_H1_2026.csv"),
    fetchCsv("data/network_performance.csv"),
  ]);
  STATE.lido["7d"]  = d7;
  STATE.lido["30d"] = d30;
  STATE.lido["90d"] = d90;
  STATE.lido["all_time"] = dAll;
  STATE.lido["2025"] = d2025;
  STATE.lido["Q1_2026"] = dQ1;
  STATE.lido["Q2_2026"] = dQ2;
  STATE.lido["H1_2026"] = dH1;
  STATE.lido["2025_H1_2026"] = d25H1;
  for (const r of net) STATE.network[r.window] = r;
  // Custom calendar ranges have no matching network-wide snapshot (see
  // CUSTOM_RANGE_WINDOWS comment) — approximate with the all-time network row.
  for (const w of CUSTOM_RANGE_WINDOWS) STATE.network[w] = STATE.network["all_time"];

  const trendsRows = await Promise.all(TRENDS_METRICS.map(m => fetchCsv(m.file)));
  TRENDS_METRICS.forEach((m, i) => { STATE.trends[m.key] = trendsRows[i]; });

  const tsEnd = STATE.network["90d"]?.ts_end;
  if (tsEnd) {
    const d = new Date(tsEnd * 1000);
    const s = d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    document.querySelectorAll(".pulled-stamp").forEach(el => el.textContent = s);
  }
}

// ============================================================
//  Render — entry points
// ============================================================
function render() {
  renderCustomRangeCaveat();
  // Hero & at-a-glance band live on the Home tab.
  renderHero();
  renderStatRow();
  // Dashboard renderers — they no-op safely if their nodes don't exist
  renderDashHead();
  renderOperatorSelector();
  renderDashKpis();
  renderMainSpider();
  renderDutyScorecard();
  renderHeatmap();
  renderRankChart();
  renderRankingFocus();
  renderDistribution();
  renderDeck();
  renderTrends();
  renderRecommendedCharts();
  // Compare tab — multi-panel dashboard
  renderCompareKpis();
  renderCompareDutyCards();
  renderTopN();
  // Operators tab
  renderFullTable();
  pulseUpdate();
}

function renderDashHead() {
  const w = STATE.window;
  const el = document.getElementById("dash-window");
  if (el) el.textContent = windowLabel(w);
}

function renderCustomRangeCaveat() {
  const el = document.getElementById("custom-range-caveat");
  if (!el) return;
  el.hidden = !isCustomRange(STATE.window);
}

function renderDashKpis() {
  const w = STATE.window;
  const host = document.getElementById("dash-kpis");
  if (!host) return;
  const { inst, lidoMed, net } = comparators(w);
  const peers = comparable(STATE.lido[w]);
  const sel = selectedOperatorRow();
  const sorted = [...peers].sort((a, b) => b.beaconscore_total - a.beaconscore_total);
  const rank = sorted.findIndex(r => r === sel) + 1;
  const profile = rankProfile(sel, peers);
  const top1 = profile.filter(p => p.rank === 1).length;
  const meanRank = profile.reduce((s, p) => s + p.rank, 0) / profile.length;

  const tiles = [
    { label: "BeaconScore total", value: pct(sel.beaconscore_total), foot: `Lido rank ${rank} of ${peers.length}`, cls: "neutral" },
    { label: "vs Institutional peers", value: signedBps(sel.beaconscore_total - inst.beaconscore_total), foot: `inst. mean ${pct(inst.beaconscore_total)}`, cls: deltaCls(sel.beaconscore_total - inst.beaconscore_total) },
    { label: "vs Lido median", value: signedBps(sel.beaconscore_total - lidoMed.beaconscore_total), foot: `peer median ${pct(lidoMed.beaconscore_total)}`, cls: deltaCls(sel.beaconscore_total - lidoMed.beaconscore_total) },
    { label: "vs Network", value: signedBps(sel.beaconscore_total - net.beaconscore_total), foot: `mainnet ${pct(net.beaconscore_total)}`, cls: deltaCls(sel.beaconscore_total - net.beaconscore_total) },
    { label: "Mean rank · 10 metrics", value: meanRank.toFixed(1), foot: `${top1} at #1`, cls: "neutral" },
    { label: "Validators", value: num(sel.validator_count), foot: `${pct(sel.validator_count / peers.reduce((s, r) => s + r.validator_count, 0))} of comparable Lido`, cls: "neutral" },
  ];

  host.innerHTML = tiles.map(t => `
    <div class="dash-kpi" data-pulse>
      <div class="label">${t.label}</div>
      <div class="value">${t.value}</div>
      <div class="foot ${t.cls}">${t.foot}</div>
    </div>
  `).join("");
}

// ----- Operator selector ------------------------------------
function renderOperatorSelector() {
  const w = STATE.window;
  const sel = document.getElementById("operator-select");
  if (!sel) return;
  const peers = comparable(STATE.lido[w]);
  const sorted = [...peers].sort((a, b) => b.beaconscore_total - a.beaconscore_total);
  const current = STATE.selectedOperator || ATTESTANT_KEY;
  sel.innerHTML = sorted.map(r => {
    const isBw = r.sub_entity === ATTESTANT_KEY;
    const lbl = display(r.sub_entity) + (isBw ? "  (default)" : "");
    return `<option value="${escapeHtml(r.sub_entity)}" ${r.sub_entity === current ? 'selected' : ''}>${escapeHtml(lbl)}</option>`;
  }).join("");
}

// ----- Heatmap — operators × 10 metrics, color by rank tier -------
function renderHeatmap() {
  // Render to both tabs' hosts (Dashboard + Compare). Same data, same wiring.
  renderHeatmapInto("heatmap-host");
  renderHeatmapInto("compare-heatmap-host");
}
function renderHeatmapInto(hostId) {
  const w = STATE.window;
  const host = document.getElementById(hostId);
  if (!host) return;
  const peers = comparable(STATE.lido[w]);

  // Pre-compute every operator's rank on every metric.
  const profiles = peers.map(r => ({
    row: r,
    profile: rankProfile(r, peers),
  }));
  // Sort operators by mean rank (best at top).
  profiles.sort((a, b) => {
    const ma = a.profile.reduce((s, p) => s + p.rank, 0) / a.profile.length;
    const mb = b.profile.reduce((s, p) => s + p.rank, 0) / b.profile.length;
    return ma - mb;
  });

  const tierClass = rk =>
    rk === 1 ? "t1" :
    rk <= 3  ? "t2" :
    rk <= 5  ? "t3" :
    rk <= 10 ? "t4" :
    rk <= 20 ? "t5" : "t6";

  const headerCells = `
    <div class="hm-cell hm-th hm-th-row">Operator</div>
    <div class="hm-cell hm-th hm-th-mean">Mean rk</div>
    ${PERF_METRICS.map(m => `<div class="hm-cell hm-th">${m.label}</div>`).join("")}
  `;

  const rowsHtml = profiles.map(({ row, profile }) => {
    const isBw = row.sub_entity === ATTESTANT_KEY;
    const isIp = INSTITUTIONAL_SET.has(row.sub_entity);
    const meanRk = profile.reduce((s, p) => s + p.rank, 0) / profile.length;
    const rowCls = isBw ? "hm-row hm-bw" : isIp ? "hm-row hm-ip" : "hm-row";

    const cells = profile.map(p => {
      const cls = tierClass(p.rank);
      const tt = `${p.metric.label} · #${p.rank} of ${peers.length} · ${pct3(p.value)}`;
      return `<div class="hm-cell hm-data ${cls}" title="${escapeHtml(tt)}" data-operator="${escapeHtml(row.sub_entity)}" data-metric="${p.metric.key}">${p.rank}</div>`;
    }).join("");

    return `
      <div class="${rowCls}" data-operator="${escapeHtml(row.sub_entity)}">
        <button class="hm-cell hm-name" data-select-op="${escapeHtml(row.sub_entity)}" title="Select ${escapeHtml(display(row.sub_entity))}">
          ${escapeHtml(display(row.sub_entity))}${isIp ? `<span class="hm-tag">IP</span>` : ""}
        </button>
        <div class="hm-cell hm-mean">${meanRk.toFixed(1)}</div>
        ${cells}
      </div>
    `;
  }).join("");

  host.innerHTML = `
    <div class="hm-grid">
      <div class="hm-row hm-header">${headerCells}</div>
      ${rowsHtml}
    </div>
    <div class="hm-legend">
      <span class="hm-cell hm-data t1">#1</span>
      <span class="hm-cell hm-data t2">2–3</span>
      <span class="hm-cell hm-data t3">4–5</span>
      <span class="hm-cell hm-data t4">6–10</span>
      <span class="hm-cell hm-data t5">11–20</span>
      <span class="hm-cell hm-data t6">21+</span>
    </div>
  `;

  // Click any row name → set as selected operator
  host.querySelectorAll("[data-select-op]").forEach(btn => {
    btn.addEventListener("click", () => {
      STATE.selectedOperator = btn.dataset.selectOp;
      const sel = document.getElementById("operator-select");
      if (sel) sel.value = STATE.selectedOperator;
      renderMainSpider();
      renderDutyScorecard();
      renderDashKpis();
      pulseUpdate();
      document.getElementById("spider-chart")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });
}
function pulseUpdate() {
  document.querySelectorAll("[data-pulse]").forEach(el => {
    el.style.transition = "none";
    el.style.opacity = "0";
    requestAnimationFrame(() => {
      el.style.transition = "opacity 400ms ease-out";
      el.style.opacity = "1";
    });
  });
}

// ----- Hero --------------------------------------------------
function renderHero() {
  const w = STATE.window;
  const { bitwise, inst, lidoMed, net } = comparators(w);
  const peers = comparable(STATE.lido[w]);
  const sorted = [...peers].sort((a, b) => b.beaconscore_total - a.beaconscore_total);
  const rank = sorted.findIndex(r => r === bitwise) + 1;

  const stats = [
    {
      label: "BeaconScore total",
      value: pct(bitwise.beaconscore_total),
      delta: `Lido rank ${rank} of ${peers.length}`,
      cls:   "neutral",
    },
    {
      label: "vs Institutional peers",
      value: signedBps(bitwise.beaconscore_total - inst.beaconscore_total),
      delta: `inst. mean ${pct(inst.beaconscore_total)}`,
      cls:   deltaCls(bitwise.beaconscore_total - inst.beaconscore_total),
    },
    {
      label: "vs Lido median",
      value: signedBps(bitwise.beaconscore_total - lidoMed.beaconscore_total),
      delta: `peer median ${pct(lidoMed.beaconscore_total)}`,
      cls:   deltaCls(bitwise.beaconscore_total - lidoMed.beaconscore_total),
    },
    {
      label: "vs Network",
      value: signedBps(bitwise.beaconscore_total - net.beaconscore_total),
      delta: `mainnet ${pct(net.beaconscore_total)}`,
      cls:   deltaCls(bitwise.beaconscore_total - net.beaconscore_total),
    },
  ];

  document.getElementById("hero-kpis").innerHTML = stats.map(s => `
    <div class="kpi" data-pulse>
      <div class="label">${s.label}</div>
      <div class="value">${s.value}</div>
      <div class="delta ${s.cls}">${s.delta}</div>
    </div>
  `).join("");

  // Validator count line under the lede
  const totalLido = peers.reduce((s, r) => s + r.validator_count, 0);
  const vEl = document.getElementById("hero-validator-line");
  if (vEl) {
    vEl.innerHTML = `<span class="mono">${num(bitwise.validator_count)}</span> Bitwise validators · <span class="mono">${pct(bitwise.validator_count / totalLido)}</span> of the comparable Lido pool · evaluation window <span class="mono">${windowLabel(w)}</span>`;
  }
}

// ----- §01 Ranked chart -------------------------------------
function buildRankSvg(svgId, opts = {}) {
  const svg = document.getElementById(svgId);
  if (!svg) return;

  const o = {
    ticks: 'all',
    heavyZero: false,
    separators: 'none',
    barRadius: 1,
    refsPosition: 'top',
    labelContrast: false,
    rankGutter: false,         // left rank-number gutter
    rankInLabel: false,        // prepend rank inline inside operator label
    valuePosition: 'float',    // 'float' | 'column'
    deltaFrom: 'none',         // 'none' | 'leader' | 'bitwise'
    quartileBands: false,
    labelWithValidators: false,
    density: 'normal',         // 'normal' | 'compact'
    ...opts
  };

  const w = STATE.window;
  const rows = STATE.lido[w];
  const peers = comparable(rows);
  const net = STATE.network[w];
  const sorted = [...peers].sort((a, b) => b.beaconscore_total - a.beaconscore_total);
  const med = median(peers.map(r => r.beaconscore_total));
  const minV = Math.min(...peers.map(r => r.beaconscore_total));
  const axisLo = Math.floor(minV * 200) / 200;
  const axisHi = 1.0;
  const range = axisHi - axisLo;

  const isCompact = o.density === 'compact';
  const rowH = isCompact ? 14 : 20;
  const barH = isCompact ? 8 : 10;
  const barYOff = (rowH - barH) / 2;
  const textY = isCompact ? 10 : 13;

  const top = 78;
  const rankW = o.rankGutter ? 36 : 0;
  const rankGap = o.rankGutter ? 8 : 0;
  const labelW = o.labelWithValidators ? 240 : 200;
  const valueGap = 8;
  const valueColW = o.valuePosition === 'column' ? 60 : 0;
  const valueRoom = o.valuePosition === 'float' ? 64 : 0;
  const deltaW = o.deltaFrom !== 'none' ? 80 : 0;
  const barLeft = rankW + rankGap + labelW + 24;
  const width = 1100;
  const barRight = width - 32 - valueRoom - valueColW - deltaW;
  const barW = barRight - barLeft;
  const yChartBottom = top + sorted.length * rowH + 6;
  const baseTotalH = top + sorted.length * rowH + 56;
  const totalH = o.refsPosition === 'axis' ? baseTotalH + 24 : baseTotalH;
  const valueColRightX = barRight + valueColW;
  const deltaRightX = width - 16;

  const x = v => barLeft + ((v - axisLo) / range) * barW;

  let ticks;
  if (o.ticks === 'sparse') {
    const mid = (axisLo + axisHi) / 2;
    ticks = [axisLo, mid, axisHi].map(v => Math.round(v * 1e6) / 1e6);
  } else {
    const tickStep = range >= 0.04 ? 0.01 : 0.005;
    ticks = [];
    for (let v = axisLo; v <= axisHi + 1e-9; v += tickStep) ticks.push(Math.round(v * 1e6) / 1e6);
  }

  const tickGrid = ticks.map(v => {
    const isZero = Math.abs(v - 1.0) < 1e-9;
    if (isZero) return ""; // no vertical rule at 100% — keeps the right edge clean
    const xx = x(v);
    return `<line class="grid-line" x1="${xx}" y1="${top - 12}" x2="${xx}" y2="${yChartBottom}" />`;
  }).join("") +
  ticks.map(v => {
    const xx = x(v);
    return `<text class="axis-label" x="${xx}" y="${yChartBottom + 20}" text-anchor="middle">${(v * 100).toFixed(2)}%</text>`;
  }).join("");

  const xMed = x(med);
  const xNet = x(net.beaconscore_total);
  const inst = meanRow(instPeerRows(rows), "Institutional peers");
  const xInst = x(inst.beaconscore_total);

  const attRow = sorted.find(r => r.sub_entity === ATTESTANT_KEY);
  const bwScore = attRow ? attRow.beaconscore_total : null;
  const leaderScore = sorted[0].beaconscore_total;

  const decorXLeft = rankW + rankGap + 8;
  const decorWidth = width - decorXLeft - 16;

  let rowDecor = "";
  if (o.quartileBands) {
    const N = sorted.length;
    const q1End = Math.floor(N / 4);
    const q4Start = Math.ceil(N * 3 / 4);
    if (q1End > 0) {
      rowDecor += `<rect class="band-top" x="${decorXLeft}" y="${top - 1}" width="${decorWidth}" height="${q1End * rowH}" />`;
    }
    if (q4Start < N) {
      rowDecor += `<rect class="band-bot" x="${decorXLeft}" y="${top + q4Start * rowH - 1}" width="${decorWidth}" height="${(N - q4Start) * rowH}" />`;
    }
  }
  if (o.separators === 'hairlines') {
    rowDecor += sorted.map((_, i) => {
      if (i === sorted.length - 1) return "";
      const yy = top + (i + 1) * rowH;
      return `<line class="row-sep" x1="${decorXLeft}" x2="${decorXLeft + decorWidth}" y1="${yy}" y2="${yy}" />`;
    }).join("");
  } else if (o.separators === 'zebra') {
    rowDecor += sorted.map((_, i) => {
      if (i % 2 !== 0) return "";
      const y = top + i * rowH;
      return `<rect class="row-zebra" x="${decorXLeft}" y="${y - 1}" width="${decorWidth}" height="${rowH - 2}" />`;
    }).join("");
  }

  const fmtCount = n => {
    const v = Number(n);
    if (v >= 1000) return (v / 1000).toFixed(1) + "k";
    return String(v);
  };

  const bars = sorted.map((r, i) => {
    const isAtt = r.sub_entity === ATTESTANT_KEY;
    const isInst = INSTITUTIONAL_SET.has(r.sub_entity);
    const y = top + i * rowH;
    const ty = y + textY;
    const barCls = isAtt  ? "bar-accent" :
                   isInst ? "bar-inst"   :
                            "bar-mid";
    const labelBase = isAtt ? "accent" : (isInst ? "inst" : "");
    const labelMute = (o.labelContrast && !isAtt && !isInst) ? "muted" : "";
    const labelCls = `${labelBase} ${labelMute}`.trim();
    const barEnd = x(r.beaconscore_total);

    const namePart = escapeHtml(display(r.sub_entity));
    const rankTail = o.rankInLabel ? `<tspan class="rank-suffix"> · ${i + 1}</tspan>` : "";
    const valTail = o.labelWithValidators ? `<tspan class="vc-extra"> · ${fmtCount(r.validator_count)}</tspan>` : "";
    const labelInner = `${namePart}${rankTail}${valTail}`;

    const valueSvg = o.valuePosition === 'column'
      ? `<text class="row-value ${labelCls}" x="${valueColRightX}" y="${ty}" text-anchor="end">${pct(r.beaconscore_total)}</text>`
      : `<text class="row-value ${labelCls}" x="${barEnd + valueGap}" y="${ty}" text-anchor="start">${pct(r.beaconscore_total)}</text>`;

    const rankSvg = o.rankGutter
      ? `<text class="rank-num ${labelCls}" x="${rankW}" y="${ty}" text-anchor="end">${i + 1}</text>`
      : "";

    let deltaSvg = "";
    if (o.deltaFrom === 'leader') {
      const bps = (leaderScore - r.beaconscore_total) * 10000;
      const txt = i === 0 ? "leader" : `−${bps.toFixed(0)} bps`;
      const dCls = i === 0 ? "leader" : "muted";
      deltaSvg = `<text class="row-delta ${dCls}" x="${deltaRightX}" y="${ty}" text-anchor="end">${txt}</text>`;
    } else if (o.deltaFrom === 'bitwise' && bwScore !== null) {
      const bps = (r.beaconscore_total - bwScore) * 10000;
      const txt = isAtt ? "Bitwise" : `${bps >= 0 ? "+" : "−"}${Math.abs(bps).toFixed(0)} bps`;
      const dCls = isAtt ? "leader" : (bps >= 0 ? "ahead" : "behind");
      deltaSvg = `<text class="row-delta ${dCls}" x="${deltaRightX}" y="${ty}" text-anchor="end">${txt}</text>`;
    }

    return `
      ${isAtt ? `<rect class="bar-spotlight" x="${decorXLeft}" y="${y - 1}" width="${decorWidth}" height="${rowH - 2}" />` : ""}
      ${rankSvg}
      <rect class="bar ${barCls}" data-name="${escapeHtml(display(r.sub_entity))}" data-value="${pct3(r.beaconscore_total)}" data-rank="${i + 1}" data-validators="${num(r.validator_count)}"
            x="${barLeft}" y="${y + barYOff}" width="${Math.max(2, barEnd - barLeft)}" height="${barH}" rx="${o.barRadius}" />
      <text class="row-label ${labelCls}" x="${barLeft - 10}" y="${ty}" text-anchor="end">${labelInner}</text>
      ${valueSvg}
      ${deltaSvg}
    `;
  }).join("");

  let refs = "";
  const refList = [
    { cls: "network-rule", txtCls: "accent", label: `Network ${pct(net.beaconscore_total)}`,      x: xNet  },
    { cls: "median-rule",  txtCls: "",       label: `Lido median ${pct(med)}`,                    x: xMed  },
    { cls: "inst-rule",    txtCls: "inst",   label: `Inst. peers ${pct(inst.beaconscore_total)}`, x: xInst },
  ];
  if (o.refsPosition === 'top') {
    const sortedRefs = [...refList].sort((a, b) => a.x - b.x);
    const ROW_H = 18;
    const labelY0 = top - 8 - (sortedRefs.length - 1) * ROW_H;
    const ruleTop = labelY0 + (sortedRefs.length - 1) * ROW_H + 4;

    // Label x-dodging: when two refs sit close (e.g., Lido median 99.64% and Inst peers
    // 99.67% are 3 bps apart), their labels would visually crowd each other. Compute
    // shifted label x positions with a minimum gap, then draw a diagonal leader line
    // from each label back down to its rule's actual x.
    const minLabelGap = 120;
    const labelXs = sortedRefs.map(r => r.x);
    for (let i = 1; i < labelXs.length; i++) {
      if (labelXs[i] - labelXs[i - 1] < minLabelGap) {
        labelXs[i] = labelXs[i - 1] + minLabelGap;
      }
    }
    const maxX = barRight - 8;
    for (let i = labelXs.length - 1; i >= 0; i--) {
      if (labelXs[i] > maxX) {
        labelXs[i] = maxX;
        if (i > 0 && labelXs[i] - labelXs[i - 1] < minLabelGap) {
          labelXs[i - 1] = labelXs[i] - minLabelGap;
        }
      }
    }

    refs = sortedRefs.map((r, i) => {
      const labelY = labelY0 + i * ROW_H;
      const labelX = labelXs[i];
      return `
        <line class="ref-leader" x1="${labelX}" y1="${labelY + 4}" x2="${r.x}" y2="${ruleTop}" />
        <line class="${r.cls}"   x1="${r.x}"   y1="${ruleTop}"     x2="${r.x}" y2="${yChartBottom}" />
        <text class="micro-tick ${r.txtCls}" x="${labelX}" y="${labelY}" text-anchor="middle">${r.label}</text>
      `;
    }).join("");
  } else if (o.refsPosition === 'axis') {
    const labelY = yChartBottom + 44;
    refs = refList.map(r => `
      <line class="${r.cls}" x1="${r.x}" y1="${top - 12}" x2="${r.x}" y2="${yChartBottom}" />
      <text class="micro-tick ${r.txtCls}" x="${r.x}" y="${labelY}" text-anchor="middle">${r.label}</text>
    `).join("");
  }

  svg.setAttribute("viewBox", `0 0 ${width} ${totalH}`);
  svg.setAttribute("class", `chart-svg${isCompact ? ' compact' : ''}`);
  svg.innerHTML = `
    ${rowDecor}
    <line class="axis-line" x1="${barLeft}" y1="${top - 12}" x2="${barLeft}" y2="${yChartBottom}" />
    ${tickGrid}
    ${refs}
    ${bars}
  `;

  attachChartHover(svg);
}

function renderRankChart() {
  const w = STATE.window;
  const rows = STATE.lido[w];
  const peers = comparable(rows);
  const sorted = [...peers].sort((a, b) => b.beaconscore_total - a.beaconscore_total);
  const minV = Math.min(...peers.map(r => r.beaconscore_total));
  const axisLo = Math.floor(minV * 200) / 200;

  buildRankSvg('rank-chart', { rankInLabel: true });

  const attRow = sorted.find(r => r.sub_entity === ATTESTANT_KEY);
  const attRank = sorted.indexOf(attRow);
  const leadGap = (sorted[0].beaconscore_total - sorted[1].beaconscore_total) * 10000;
  const totalSpread = (sorted[0].beaconscore_total - sorted[sorted.length - 1].beaconscore_total) * 10000;
  const isLeader = attRank === 0;
  document.getElementById("rank-headline").innerHTML = isLeader
    ? `Bitwise leads ${sorted.length} comparable Lido operators by <em>${leadGap.toFixed(0)} bps</em>.`
    : `Bitwise ranks <em>#${attRank + 1}</em> of ${sorted.length} on the <em>${windowLabel(w)}</em> BeaconScore.`;
  document.getElementById("rank-deck").textContent =
    `${sorted.length} fully-active Lido sub-entity operators ranked by ${windowLabel(w)} BeaconScore total. Axis truncated at ${(axisLo * 100).toFixed(2)}% to make the ${totalSpread.toFixed(0)}-bps spread legible.`;
  document.getElementById("rank-source").innerHTML =
    `Source · beaconcha.in v2 · <code>POST /api/v2/ethereum/validators/performance-aggregate</code> · evaluation window <span class="mono">${windowLabel(w)}</span>.` +
    (w === "all_time"
      ? ` <strong>All-time is "since validator activation," not a shared window</strong> — each operator's all-time span starts on a different date (some 2+ years apart), so this ranking isn't comparing identical periods.`
      : "");
}


// ----- Ranking focus — 3 bar treatments comparing Bitwise to references -----
function renderRankingFocus() {
  const hostA = document.getElementById("focus-A");
  const hostB = document.getElementById("focus-B");
  const hostC = document.getElementById("focus-C");
  const hostD = document.getElementById("focus-D");
  if (!hostA && !hostB && !hostC && !hostD) return;

  const w = STATE.window;
  const rows = STATE.lido[w];
  const peers = comparable(rows);
  const net = STATE.network[w];
  const med = median(peers.map(r => r.beaconscore_total));
  const inst = meanRow(instPeerRows(rows), "Institutional peers");
  const bw = peers.find(r => r.sub_entity === ATTESTANT_KEY);

  const series = [
    { key: "bw",   label: "Bitwise",            short: "Bitwise",   value: bw.beaconscore_total,   cls: "bw"   },
    { key: "inst", label: "Institutional mean", short: "Inst peers", value: inst.beaconscore_total, cls: "inst" },
    { key: "med",  label: "Lido median",        short: "Lido median", value: med,                  cls: ""     },
    { key: "net",  label: "Mainnet network",    short: "Network",   value: net.beaconscore_total,  cls: ""     },
  ];

  // shared truncated axis: 0.005 below min comparator, snapped down to 0.5%
  const minV = Math.min(...series.map(s => s.value));
  const axisLo = Math.floor((minV - 0.001) * 200) / 200;
  const axisHi = 1.0;
  const range = axisHi - axisLo;
  const pctOf = v => ((v - axisLo) / range) * 100;
  const fmtPct = v => (v * 100).toFixed(2) + "%";
  const fmtBps = b => (b >= 0 ? "+" : "−") + Math.abs(b).toFixed(0) + " bps";

  // ---- Option A: Same-scale 4-bar trio ----
  if (hostA) {
    hostA.innerHTML = `
      <div class="focus-trio" role="img" aria-label="Bitwise vs comparators on shared axis">
        ${series.map(s => `
          <div class="ft-label ${s.cls}">${s.label}</div>
          <div class="ft-track"><div class="ft-bar ${s.cls}" style="width: ${pctOf(s.value).toFixed(2)}%"></div></div>
          <div class="ft-value">${fmtPct(s.value)}</div>
        `).join("")}
        <div class="ft-axis">
          <span>${(axisLo * 100).toFixed(2)}%</span>
          <span>${(((axisLo + axisHi) / 2) * 100).toFixed(2)}%</span>
          <span>${(axisHi * 100).toFixed(2)}%</span>
        </div>
      </div>
    `;
  }

  // ---- Option B: Bullet — Bitwise as hero bar; comparators as inline reference rules ----
  if (hostB) {
    const refs = series.filter(s => s.key !== "bw");
    // Stagger labels: sort by x, then alternate row 0 / row 1 so close pairs never overlap.
    const sortedRefs = [...refs].sort((a, b) => a.value - b.value);
    sortedRefs.forEach((r, idx) => { r._row = idx % 2; });
    hostB.innerHTML = `
      <div class="focus-bullet">
        <div class="bullet-header">
          <span class="bullet-name">Bitwise</span>
          <span class="bullet-value">${fmtPct(bw.beaconscore_total)}</span>
        </div>
        <div class="bullet-marks">
          ${sortedRefs.map(r => `
            <span class="bullet-mark-label ${r.cls} row-${r._row}" style="left: ${pctOf(r.value).toFixed(2)}%">${r.short} ${fmtPct(r.value)}</span>
          `).join("")}
        </div>
        <div class="bullet-track">
          <div class="bullet-bar" style="width: ${pctOf(bw.beaconscore_total).toFixed(2)}%"></div>
          ${sortedRefs.map(r => `<span class="bullet-mark ${r.cls}" style="left: ${pctOf(r.value).toFixed(2)}%"></span>`).join("")}
        </div>
        <div class="bullet-axis">
          <span>${(axisLo * 100).toFixed(2)}%</span>
          <span>${(((axisLo + axisHi) / 2) * 100).toFixed(2)}%</span>
          <span>${(axisHi * 100).toFixed(2)}%</span>
        </div>
      </div>
    `;
  }

  // ---- Option C: Dot plot — comparators on a shared number line, no bars ----
  if (hostC) {
    const sortedByValue = [...series].sort((a, b) => a.value - b.value);
    sortedByValue.forEach((s, idx) => {
      s._side = (idx % 2 === 0) ? 'below' : 'above';
    });
    hostC.innerHTML = `
      <div class="focus-dotplot">
        <div class="dot-area">
          <div class="dot-line"></div>
          ${sortedByValue.map(s => `
            <span class="dot ${s.cls}" style="left: ${pctOf(s.value).toFixed(2)}%" aria-label="${s.short} ${fmtPct(s.value)}"></span>
            <div class="dot-label side-${s._side} ${s.cls}" style="left: ${pctOf(s.value).toFixed(2)}%">
              <div class="dl-name">${s.short}</div>
              <div class="dl-value">${fmtPct(s.value)}</div>
            </div>
          `).join("")}
        </div>
        <div class="dot-axis">
          <span>${(axisLo * 100).toFixed(2)}%</span>
          <span>${(((axisLo + axisHi) / 2) * 100).toFixed(2)}%</span>
          <span>${(axisHi * 100).toFixed(2)}%</span>
        </div>
      </div>
    `;
  }

  // ---- Option D: Stacked tile cards (one per comparator) ----
  if (hostD) {
    const refs = series.filter(s => s.key !== "bw");
    hostD.innerHTML = `
      <div class="focus-stack">
        ${refs.map(r => {
          const bps = (bw.beaconscore_total - r.value) * 10000;
          return `
            <div class="fs-card">
              <div class="fs-name">vs ${r.label}</div>
              <div class="fs-row">
                <div class="fs-who bw">Bitwise</div>
                <div class="fs-track"><div class="fs-bar bw" style="width: ${pctOf(bw.beaconscore_total).toFixed(2)}%"></div></div>
                <div class="fs-val">${fmtPct(bw.beaconscore_total)}</div>
              </div>
              <div class="fs-row">
                <div class="fs-who ${r.cls}">${r.short}</div>
                <div class="fs-track"><div class="fs-bar ${r.cls}" style="width: ${pctOf(r.value).toFixed(2)}%"></div></div>
                <div class="fs-val">${fmtPct(r.value)}</div>
              </div>
              <div class="fs-delta">Bitwise leads by ${fmtBps(bps).replace("+", "")}</div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }
}

function attachChartHover(svg) {
  const tt = document.getElementById("chart-tooltip");
  const host = svg.closest(".chart-host");
  svg.querySelectorAll("rect.bar").forEach(rect => {
    rect.addEventListener("mouseenter", e => {
      svg.classList.add("dim-others");
      rect.classList.add("hover");
      const name = rect.dataset.name;
      const val = rect.dataset.value;
      const rk = rect.dataset.rank;
      const vc = rect.dataset.validators;
      tt.innerHTML = `<span class="name">${name}</span><span class="v">${val} · rank ${rk} · ${vc} validators</span>`;
    });
    rect.addEventListener("mousemove", e => {
      const r = host.getBoundingClientRect();
      tt.style.left = (e.clientX - r.left) + "px";
      tt.style.top  = (e.clientY - r.top) + "px";
      tt.classList.add("visible");
    });
    rect.addEventListener("mouseleave", () => {
      svg.classList.remove("dim-others");
      rect.classList.remove("hover");
      tt.classList.remove("visible");
    });
  });
}

// ----- Duty scorecard ----------------------------------------
// Three duty mega-cards full-width: Attestation / Sync / Proposal. Each card has
// a hero metric (huge italic-stretch numeral), sample-size context, three stacked
// comparator rows (vs Inst / Lido / Network), and a secondary metrics list.
// Direction-aware coloring — miss rate and inclusion delay are "lower is better,"
// so a negative delta is good (green).
function renderDutyScorecard() {
  const w = STATE.window;
  const sel = selectedOperatorRow();
  const { inst, lidoMed, net } = comparators(w);
  const host = document.getElementById("duty-scorecard-host");
  if (!host || !sel) return;

  const fmtBps  = signedPct;   // legacy local name; signed percent
  const fmtSlot = x => x == null ? "—" : (x === 0 ? "0 sl" : (x > 0 ? "+" : "−") + Math.abs(x).toFixed(4) + " sl");
  const dirCls = (diff, direction) => {
    if (diff == null) return "neutral";
    if (diff === 0) return "neutral";
    const good = direction === "lower" ? diff < 0 : diff > 0;
    return good ? "" : "neg";
  };

  const renderCompareRows = (metric, sv) => {
    const refs = [
      { tag: "inst", label: "vs Institutional peers", row: inst,    refLabel: "inst. mean"   },
      { tag: "lido", label: "vs Lido median",         row: lidoMed, refLabel: "peer median" },
      { tag: "net",  label: "vs Network",             row: net,     refLabel: "mainnet"     },
    ];
    return refs.map(r => {
      const rv = metric.get(r.row);
      const diff = (sv != null && rv != null) ? sv - rv : null;
      return `
        <div class="duty-cmp">
          <span class="duty-cmp-tag ${r.tag}">${r.label}</span>
          <span class="duty-cmp-delta ${dirCls(diff, metric.dir)}">${metric.dfmt(diff)}</span>
          <span class="duty-cmp-ref">${r.refLabel} ${metric.fmt(rv)}</span>
        </div>`;
    }).join("");
  };

  const groups = [
    {
      key: "attestation",
      eyebrow: "Attestation",
      hero: { label: "Inclusion rate",
              get: r => r.att_assigned ? r.att_included / r.att_assigned : null,
              fmt: pct3, dfmt: fmtBps, dir: "higher" },
      contextText: r => `Across <span class="mono">${num(r.att_assigned)}</span> assigned attestations · <span class="mono">${num(r.att_missed)}</span> missed`,
      secondary: [
        { label: "Correct head",         get: r => r.att_assigned ? r.att_correct_head    / r.att_assigned : null,         fmt: pct3, dfmt: fmtBps,  dir: "higher" },
        { label: "Correct target",       get: r => r.att_assigned ? r.att_correct_target  / r.att_assigned : null,         fmt: pct3, dfmt: fmtBps,  dir: "higher" },
        { label: "Earned (val. target)", get: r => r.att_assigned ? r.att_valuable_correct_target / r.att_assigned : null, fmt: pct3, dfmt: fmtBps,  dir: "higher" },
        { label: "Avg inclusion delay",  get: r => r.att_avg_inclusion_delay,                                              fmt: v => v == null ? "—" : v.toFixed(4) + " sl", dfmt: fmtSlot, dir: "lower" },
      ],
    },
    {
      key: "sync",
      eyebrow: "Sync committee",
      hero: { label: "Success rate",
              get: r => rateSync(r),
              fmt: pct3, dfmt: fmtBps, dir: "higher" },
      contextText: r => `<span class="mono">${num(r.sync_assigned)}</span> sync-slot duties assigned · <span class="mono">${num(r.sync_missed)}</span> missed`,
      secondary: [
        { label: "Miss rate", get: r => r.sync_assigned ? r.sync_missed / r.sync_assigned : null, fmt: pct3, dfmt: fmtBps, dir: "lower" },
      ],
    },
    {
      key: "proposal",
      eyebrow: "Proposal",
      hero: { label: "Success rate",
              get: r => rateProp(r),
              fmt: pct3, dfmt: fmtBps, dir: "higher" },
      contextText: r => `<span class="mono">${num(r.prop_assigned)}</span> blocks assigned · <span class="mono">${num(r.prop_missed)}</span> missed`,
      secondary: [
        { label: "Missed proposals",    get: r => r.prop_missed,             fmt: v => num(v), dfmt: x => x == null ? "—" : (x > 0 ? "+" : "") + Math.round(x), dir: "lower" },
        { label: "Slashings included",  get: r => r.prop_included_slashings, fmt: v => num(v), dfmt: x => x == null ? "—" : (x > 0 ? "+" : "") + Math.round(x), dir: "lower" },
      ],
    },
  ];

  host.innerHTML = groups.map(g => {
    const sv = g.hero.get(sel);
    return `
      <article class="duty-card duty-card-${g.key}" data-pulse>
        <header class="duty-card-head">
          <span class="duty-eyebrow">${g.eyebrow}</span>
          <span class="duty-metric-name">${g.hero.label}</span>
        </header>

        <div class="duty-hero">
          <div class="duty-hero-value">${g.hero.fmt(sv)}</div>
          <p class="duty-hero-context">${g.contextText(sel)}</p>
        </div>

        <div class="duty-compare">
          ${renderCompareRows(g.hero, sv)}
        </div>

        ${g.secondary.length ? `
          <div class="duty-secondary">
            <div class="duty-secondary-head">Sub-metrics</div>
            ${g.secondary.map(m => {
              const ssv = m.get(sel);
              const iv  = m.get(inst);
              const lv  = m.get(lidoMed);
              const nv  = m.get(net);
              const di  = ssv != null && iv != null ? ssv - iv : null;
              const dl  = ssv != null && lv != null ? ssv - lv : null;
              const dn  = ssv != null && nv != null ? ssv - nv : null;
              return `
                <div class="duty-sub-row">
                  <div class="duty-sub-head">
                    <span class="duty-sub-label">${m.label}</span>
                    <span class="duty-sub-value">${m.fmt(ssv)}</span>
                  </div>
                  <div class="duty-sub-deltas">
                    <span class="duty-sub-delta"><span class="tag inst">INST</span><em class="${dirCls(di, m.dir)}">${m.dfmt(di)}</em></span>
                    <span class="duty-sub-delta"><span class="tag lido">LIDO</span><em class="${dirCls(dl, m.dir)}">${m.dfmt(dl)}</em></span>
                    <span class="duty-sub-delta"><span class="tag net">NET</span><em class="${dirCls(dn, m.dir)}">${m.dfmt(dn)}</em></span>
                  </div>
                </div>`;
            }).join("")}
          </div>` : ""}
      </article>
    `;
  }).join("");

  // Section deck
  const name = display(sel.sub_entity);
  const deckEl = document.getElementById("duty-deck");
  if (deckEl) deckEl.innerHTML = `<em>${name}'s</em> success rates on the three Ethereum validator duties — with bps deltas against the institutional peer mean, the Lido cross-operator median, and the mainnet aggregate. Sub-metrics drill into the duty's components.`;

  // Headline retitle if Bitwise — keeps copy fresh per operator
  const headlineEl = document.getElementById("duty-headline");
  if (headlineEl) {
    headlineEl.innerHTML = `Three duties. <em>One scorecard.</em>`;
  }
}

// Legacy — kept as a no-op so old call sites don't break.
// (Delete after confirming nothing depends on it.)
function renderRankDensity() {
  const host = document.getElementById("rk-band");
  if (!host) return;
  const w = STATE.window;
  const peers = comparable(STATE.lido[w]);
  const sel = selectedOperatorRow();
  if (!sel) return;

  const profile = rankProfile(sel, peers);

  const thresholds = [
    { n: 1,  label: "#1",      hint: "outright leader" },
    { n: 5,  label: "Top 5",   hint: "" },
    { n: 10, label: "Top 10",  hint: "" },
    { n: 20, label: "Top 20",  hint: "" },
  ];

  const bandHtml = thresholds.map(t => {
    const wins = profile.filter(p => p.rank <= t.n).length;
    const pctV = wins / profile.length;
    return `
      <div class="rk-cell" data-pulse>
        <div class="rk-head">
          <span class="rk-label">${t.label}</span>
          <span class="rk-frac"><span class="num">${wins}</span><span class="den">/ ${profile.length}</span></span>
        </div>
        <div class="rk-bar">
          <div class="rk-bar-fill" style="width: ${pctV * 100}%"></div>
        </div>
        <div class="rk-pct">${(pctV * 100).toFixed(0)}% of perf metrics</div>
      </div>
    `;
  }).join("");
  document.getElementById("rk-band").innerHTML = bandHtml;

  // Per-metric breakdown table
  const totalRanked = peers.length;
  const tableHtml = profile.map(p => {
    const tier = p.rank === 1 ? "rank-tier-1"
              : p.rank <= 3 ? "rank-tier-2"
              : p.rank <= 5 ? "rank-tier-3"
              : p.rank <= 10 ? "rank-tier-4"
              : "rank-tier-5";
    const fmt = pct3(p.value);
    return `
      <div class="rk-row ${tier}">
        <span class="rk-metric">${p.metric.label}</span>
        <span class="rk-value">${fmt}</span>
        <span class="rk-rank-cell">#${p.rank}<span class="of">/ ${totalRanked}</span></span>
      </div>
    `;
  }).join("");
  document.getElementById("rk-table").innerHTML = tableHtml;

  // Deck
  const top1 = profile.filter(p => p.rank === 1).length;
  const top5 = profile.filter(p => p.rank <= 5).length;
  const name = display(sel.sub_entity);
  document.getElementById("rank-density-deck").innerHTML =
    `<em>${name}</em> places #1 on <em>${top1}</em> of ${profile.length} metrics, top-5 on <em>${top5}</em>.`;
}

// ----- §03 Dark feature stat row ----------------------------
function renderStatRow() {
  const w = STATE.window;
  const { bitwise, inst, lidoMed, net } = comparators(w);

  const metric = [
    { label: "BeaconScore total",         get: r => r.beaconscore_total,         fmtBw: pct3, fmtRef: pct, formatDelta: x => signedBps(x), goodIfHigher: true },
    { label: "Attestation included",      get: r => rateAttIncluded(r),          fmtBw: pct3, fmtRef: pct, formatDelta: x => signedBps(x), goodIfHigher: true },
    { label: "Sync committee success",    get: r => rateSync(r),                 fmtBw: pct3, fmtRef: pct, formatDelta: x => signedBps(x), goodIfHigher: true },
    { label: "Proposal success",          get: r => rateProp(r),                 fmtBw: pct3, fmtRef: pct, formatDelta: x => signedBps(x), goodIfHigher: true },
    { label: "Avg inclusion delay",       get: r => r.att_avg_inclusion_delay,    fmtBw: v => slot(v) + " sl", fmtRef: v => slot(v) + " sl",
      formatDelta: x => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(4) + " sl", goodIfHigher: false },
  ];

  document.getElementById("stat-row").innerHTML = metric.map(m => {
    const bw   = m.get(bitwise);
    const ip   = m.get(inst);
    const lm   = m.get(lidoMed);
    const nv   = m.get(net);
    const sign = (a, b) => m.goodIfHigher ? (a - b) : (b - a);
    const dlt  = (a, b) => m.formatDelta(a - b);

    const compareLines = [
      { tag: "Inst. peers", v: m.fmtRef(ip), d: dlt(bw, ip), s: sign(bw, ip) },
      { tag: "Lido median", v: m.fmtRef(lm), d: dlt(bw, lm), s: sign(bw, lm) },
      { tag: "Network",     v: m.fmtRef(nv), d: dlt(bw, nv), s: sign(bw, nv) },
    ];

    return `
      <div class="stat-cell" data-pulse>
        <div class="label">${m.label}</div>
        <div class="v-bitwise">${m.fmtBw(bw)}</div>
        <div class="comparator-list">
          ${compareLines.map(cl => `
            <div class="comp-line">
              <span class="tag">${cl.tag}</span>
              <span class="ref">${cl.v}</span>
              <span class="delta ${deltaCls(cl.s)}">${cl.d}</span>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }).join("");
}

// ----- §04 Full operator table ------------------------------
function renderFullTable() {
  const w = STATE.window;
  const rows = STATE.lido[w];
  const net = STATE.network[w];

  const cols = [
    { key: "rank",                       label: "Operator",       type: "text", fmt: null,
      render: (r, idx, totalRanked) => `<span class="rank-cell">${r.__rank ? r.__rank : "—"}</span>${escapeHtml(display(r.sub_entity))}` },
    { key: "validator_count",            label: "Validators",     type: "num", fmt: num },
    { key: "beaconscore_total",          label: "Score · total",  type: "num", fmt: pct3 },
    { key: "beaconscore_attestation",    label: "Attestation",    type: "num", fmt: pct3 },
    { key: "beaconscore_proposal",       label: "Proposal",       type: "num", fmt: pct3 },
    { key: "beaconscore_sync_committee", label: "Sync",           type: "num", fmt: pct3 },
    { key: "att_included_rate",          label: "Att included",   type: "num", fmt: pct3, derive: rateAttIncluded },
    { key: "sync_rate",                  label: "Sync success",   type: "num", fmt: pct3, derive: rateSync },
    { key: "prop_rate",                  label: "Prop success",   type: "num", fmt: pct3, derive: rateProp },
    { key: "att_avg_inclusion_delay",    label: "Inc. delay",     type: "num", fmt: v => v == null ? "—" : v.toFixed(4) + " sl" },
  ];

  // Enrich rows with derived fields, then assign rank by current sort.
  const enriched = rows.map(r => {
    const o = { ...r };
    for (const c of cols) if (c.derive) o[c.key] = c.derive(r);
    return o;
  });

  // Rank operators by beaconscore_total within comparable population
  const compRanked = enriched
    .filter(r => !EXCLUDED.has(r.sub_entity) && r.beaconscore_total != null)
    .sort((a, b) => b.beaconscore_total - a.beaconscore_total);
  compRanked.forEach((r, i) => { r.__rank = i + 1; });
  for (const r of enriched) if (!r.__rank) r.__rank = "—";

  // Apply current sort
  const dir = STATE.sortDir === "asc" ? 1 : -1;
  const sorted = [...enriched].sort((a, b) => {
    if (STATE.sortKey === "rank") {
      const av = typeof a.__rank === "number" ? a.__rank : Infinity;
      const bv = typeof b.__rank === "number" ? b.__rank : Infinity;
      return dir * (av - bv);
    }
    const av = a[STATE.sortKey], bv = b[STATE.sortKey];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (typeof av === "string") return dir * av.localeCompare(bv);
    return dir * (av - bv);
  });

  // Header
  const head = `<thead><tr>${cols.map(c => `
    <th class="${c.type === 'text' ? 'text' : ''}" data-key="${c.key}">
      ${c.label}${STATE.sortKey === c.key ? ` <span class="arrow">${STATE.sortDir === 'desc' ? '▼' : '▲'}</span>` : ''}
    </th>`).join("")}</tr></thead>`;

  // Synthetic comparator rows pinned at the top
  const inst = meanRow(instPeerRows(rows), "Institutional peers (mean of 5)");
  const renderSyntheticRow = (rowData, displayLabel, cls, validatorsValue) => cols.map(c => {
    if (c.key === "rank") return `<td class="text"><span class="rank-cell">—</span>${displayLabel}</td>`;
    if (c.key === "validator_count") return `<td>${validatorsValue}</td>`;
    const v = c.derive ? c.derive(rowData) : rowData[c.key];
    const formatted = c.fmt ? c.fmt(v) : (v == null ? "—" : String(v));
    return `<td>${formatted}</td>`;
  }).join("");

  const netRowCells  = renderSyntheticRow(net,  "Ethereum mainnet (network)", "network-row",  "—");
  const instRowCells = renderSyntheticRow(inst, "Institutional peers · mean of " + INSTITUTIONAL_PEERS.length, "inst-row",
    num(INSTITUTIONAL_PEERS.reduce((s, name) => {
      const r = rows.find(x => x.sub_entity === name);
      return s + (r ? r.validator_count : 0);
    }, 0)));

  // Operator rows
  const term = STATE.searchTerm.trim().toLowerCase();
  const opRows = sorted.map(r => {
    const isBitwise  = r.sub_entity === ATTESTANT_KEY;
    const isInstMember = INSTITUTIONAL_SET.has(r.sub_entity);
    const isExcluded = EXCLUDED.has(r.sub_entity);
    const name = display(r.sub_entity);
    const matchesSearch = !term || name.toLowerCase().includes(term);
    const cls = [
      isBitwise    ? "bitwise-row"  : "",
      isInstMember ? "inst-member-row" : "",
      isExcluded   ? "excluded-row" : "",
      (isExcluded && !STATE.showExcluded) ? "hidden" : "",
      !matchesSearch && !isBitwise ? "hidden" : "",
    ].filter(Boolean).join(" ");

    const tds = cols.map(c => {
      if (c.render) {
        const labelExtra = isInstMember ? `<span class="inst-tag" title="Institutional peer">IP</span>` : "";
        const html = c.render(r);
        return `<td class="text">${html}${labelExtra}</td>`;
      }
      const v = r[c.key];
      const formatted = c.fmt ? c.fmt(v) : (v == null ? "—" : String(v));
      return `<td class="${c.type === 'text' ? 'text' : ''}">${formatted}</td>`;
    }).join("");
    return `<tr class="${cls}">${tds}</tr>`;
  }).join("");

  const t = document.getElementById("full-table");
  t.innerHTML = head + `<tbody>
    <tr class="network-row">${netRowCells}</tr>
    <tr class="inst-row">${instRowCells}</tr>
    ${opRows}
  </tbody>`;

  // Column header click → sort
  t.querySelectorAll("thead th").forEach(th => {
    th.addEventListener("click", () => {
      const k = th.dataset.key;
      if (STATE.sortKey === k) {
        STATE.sortDir = STATE.sortDir === "desc" ? "asc" : "desc";
      } else {
        STATE.sortKey = k;
        STATE.sortDir = th.classList.contains("text") ? "asc" : "desc";
      }
      renderFullTable();
    });
  });
}

// ============================================================
//  Spider / radar chart
// ============================================================
//  Six-axis radar comparing Bitwise to three reference curves.
//  Each axis is normalized [0,1]; for inclusion delay (lower is
//  better) we invert. Polygons hover-isolate via the legend.
// ============================================================

// 10-spoke rank-normalized radar (matches attestant_bo.html:623).
// SPIDER_AXES are the spokes; RK_RINGS are the named concentric guide rings.
const SPIDER_AXES = PERF_METRICS;

const RK_RINGS = [
  { rank: 20, label: "rk 20" },
  { rank: 10, label: "rk 10" },
  { rank: 5,  label: "rk 5"  },
  { rank: 1,  label: "rk 1"  },
];

const SPIDER_SERIES_DEFS = [
  { key: "bitwise", label: "Bitwise",            color: "var(--brand-6)",  fill: true,  thick: 2.4, vertexR: 3.6 },
  { key: "inst",    label: "Institutional peers", color: "var(--peer-deep)", strokeColor: "var(--peer-deep)", fillColor: "var(--peer)", fill: true, thick: 2.0, vertexR: 3.0, fillOpacity: 0.18 },
  { key: "lidoMed", label: "Lido median",        color: "var(--slate-9)",  dashed: true, thick: 1.2, vertexR: 0 },
  { key: "net",     label: "Network",            color: "var(--brand-4)",  dashed: true, thick: 1.4, vertexR: 0, hiddenByDefault: true },
];

function spiderPoint(cx, cy, r, angle) {
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

// Rank-normalized radial position: rank 1 → outer ring (1.0), rank N → center (0).
function rankToRadius(rank, N) {
  if (rank == null || !Number.isFinite(rank)) return 0;
  return Math.max(0, Math.min(1, (N - rank) / (N - 1)));
}

// Compute the per-spoke rank for a candidate row inside the comparable peer set.
// For a peer (Bitwise), this is its actual rank; for synthetic comparators, it's the
// would-be rank if the synthetic value were inserted into the peer values.
function rankOnSpoke(row, axis, peers) {
  const peerVals = peers.map(axis.getter);
  const v = axis.getter(row);
  return rankPosition(v, peerVals);
}

function renderSpider(svgEl, opts) {
  const { axes, comparators: cmp, size = 540, peers } = opts;
  const cx = size / 2, cy = size / 2;
  const R = size * 0.36;
  const labelOffset = 30;
  const N = axes.length;
  const POP = peers.length;
  const angleAt = i => -Math.PI / 2 + (i / N) * 2 * Math.PI;

  const series = SPIDER_SERIES_DEFS
    .map(s => ({ ...s, row: cmp[s.key] }))
    .filter(s => s.row && !s.hiddenByDefault);

  // Concentric named rings — RK 1 is outermost (rank 1 = best), center = rank N.
  const ringSvg = RK_RINGS.map(rg => {
    const r = R * rankToRadius(rg.rank, POP);
    return `
      <circle class="spider-ring" cx="${cx}" cy="${cy}" r="${r}" />
      <text class="spider-ring-label" x="${cx + 4}" y="${cy - r + 3}">${rg.label}</text>
    `;
  }).join("");

  // Axis spokes — drawn at the outermost (rank 1) ring radius.
  const outerR = R * rankToRadius(1, POP);
  const spokes = axes.map((_, i) => {
    const [x, y] = spiderPoint(cx, cy, outerR, angleAt(i));
    return `<line class="spider-spoke" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" />`;
  }).join("");

  // Axis labels at the outer perimeter
  const labels = axes.map((a, i) => {
    const angle = angleAt(i);
    const [lx, ly] = spiderPoint(cx, cy, outerR + labelOffset, angle);
    const anchor = Math.abs(Math.cos(angle)) < 0.2 ? "middle"
      : (Math.cos(angle) > 0 ? "start" : "end");
    const dy = Math.sin(angle) > 0.3 ? 12 : (Math.sin(angle) < -0.3 ? -4 : 4);
    return `<text class="spider-axis-label" x="${lx}" y="${ly + dy}" text-anchor="${anchor}">${a.label}</text>`;
  }).join("");

  // Polygons per series — each spoke value = rank-normalized position
  const polys = series.map(s => {
    const pts = axes.map((a, i) => {
      const rank = rankOnSpoke(s.row, a, peers);
      const t = rankToRadius(rank, POP);
      return { xy: spiderPoint(cx, cy, R * t, angleAt(i)), rank, value: a.getter(s.row) };
    });
    const ptsStr = pts.map(p => p.xy.join(",")).join(" ");
    const stroke = s.strokeColor || s.color;
    const fillC  = s.fillColor   || s.color;
    const fillOp = s.fillOpacity != null ? s.fillOpacity : 0.16;
    const fillCss = s.fill ? `fill: ${fillC}; fill-opacity: ${fillOp};` : `fill: none;`;
    const strokeDash = s.dashed ? "stroke-dasharray: 6 4;" : "";
    const vertexR = s.vertexR != null ? s.vertexR : 3.5;
    const dotCircles = vertexR > 0 ? pts.map((p, i) => `
      <circle cx="${p.xy[0]}" cy="${p.xy[1]}" r="${vertexR}"
              class="spider-dot ${s.key}" data-series="${s.key}"
              data-axis="${i}" data-rank="${p.rank}" data-value="${p.value == null ? '' : pct3(p.value)}"
              style="fill: ${stroke};" />
    `).join("") : "";
    return `
      <g class="spider-series" data-series="${s.key}">
        <polygon class="spider-poly ${s.key}" points="${ptsStr}"
                 style="${fillCss} stroke: ${stroke}; stroke-width: ${s.thick}; ${strokeDash}" />
        ${dotCircles}
      </g>`;
  }).join("");

  // Invisible wedge-shaped hit areas per axis — hovering them shows the tooltip.
  // Each wedge spans angleAt(i) ± π/N around the axis spoke.
  const wedges = axes.map((a, i) => {
    const angle = angleAt(i);
    const half = Math.PI / N;
    const rOut = R * 1.05;
    const p0 = spiderPoint(cx, cy, rOut, angle - half);
    const p1 = spiderPoint(cx, cy, rOut, angle + half);
    return `<path class="spider-wedge" data-axis="${i}"
              d="M ${cx},${cy} L ${p0[0]},${p0[1]} A ${rOut},${rOut} 0 0 1 ${p1[0]},${p1[1]} Z" />`;
  }).join("");

  svgEl.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svgEl.innerHTML = `
    <g class="spider-grid">
      ${ringSvg}
      ${spokes}
    </g>
    ${labels}
    ${polys}
    <g class="spider-wedges">${wedges}</g>
  `;

  // Hover-to-isolate via legend
  const legendEl = document.getElementById(opts.legendId);
  if (legendEl) {
    // Always show all 4 entries in the legend; hidden ones are toggleable.
    legendEl.innerHTML = SPIDER_SERIES_DEFS
      .filter(s => cmp[s.key])
      .map(s => {
        const visible = !s.hiddenByDefault;
        const stroke = s.strokeColor || s.color;
        return `
          <button class="spider-legend-chip ${visible ? '' : 'is-off'}" data-series="${s.key}" aria-pressed="${visible}">
            <span class="dot" style="background: ${stroke};"></span>
            <span class="name">${s.label}</span>
          </button>
        `;
      }).join("");
    wireSpiderInteraction(svgEl, legendEl, axes, series, opts.tooltipId, peers, cmp);
  }
}

function wireSpiderInteraction(svgEl, legendEl, axes, series, tooltipId, peers, cmp) {
  const tt = tooltipId ? document.getElementById(tooltipId) : null;
  const POP = peers.length;
  const allSeries = SPIDER_SERIES_DEFS.filter(s => cmp && cmp[s.key]);

  // Hover a legend chip → isolate that series. Click → toggle visibility.
  legendEl.querySelectorAll(".spider-legend-chip").forEach(chip => {
    const k = chip.dataset.series;
    chip.addEventListener("mouseenter", () => {
      if (chip.classList.contains("is-off")) return;
      svgEl.classList.add("isolate");
      svgEl.querySelectorAll(".spider-series").forEach(g => {
        g.classList.toggle("focus", g.dataset.series === k);
      });
    });
    chip.addEventListener("mouseleave", () => {
      svgEl.classList.remove("isolate");
      svgEl.querySelectorAll(".spider-series").forEach(g => g.classList.remove("focus"));
    });
    chip.addEventListener("click", () => {
      const def = SPIDER_SERIES_DEFS.find(s => s.key === k);
      if (!def) return;
      def.hiddenByDefault = !def.hiddenByDefault;
      renderMainSpider();
    });
  });

  // Hover anywhere in an axis wedge → tooltip with every visible series at that axis.
  if (!tt) return;
  const host = svgEl.closest(".spider-host");
  svgEl.querySelectorAll(".spider-wedge").forEach(wedge => {
    const axisIdx = +wedge.dataset.axis;
    wedge.addEventListener("mouseenter", () => {
      const axis = axes[axisIdx];
      const lines = series.map(s => {
        const v = axis.getter(s.row);
        const rank = rankOnSpoke(s.row, axis, peers);
        const fmt = v == null ? "—" : pct3(v);
        const rkLbl = Number.isFinite(rank) ? `rank ${rank} / ${POP}` : "—";
        const stroke = s.strokeColor || s.color;
        return `<div class="line"><span class="dot" style="background:${stroke}"></span><span class="lbl">${s.label}</span><span class="v">${fmt} <span class="rk">· ${rkLbl}</span></span></div>`;
      }).join("");
      tt.innerHTML = `<div class="title">${axis.label}</div>${lines}`;
      tt.classList.add("visible");
    });
    wedge.addEventListener("mousemove", e => {
      const r = host.getBoundingClientRect();
      tt.style.left = (e.clientX - r.left) + "px";
      tt.style.top  = (e.clientY - r.top) + "px";
    });
    wedge.addEventListener("mouseleave", () => tt.classList.remove("visible"));
  });
}

// Rank profile for the user-selected operator (defaults to Bitwise).
function selectedOperatorRow() {
  const w = STATE.window;
  const rows = STATE.lido[w];
  const key = STATE.selectedOperator || ATTESTANT_KEY;
  return rows.find(r => r.sub_entity === key) || bitwiseRow(rows);
}

function renderMainSpider() {
  // Render the Dashboard tab's spider...
  renderSpiderInto({
    svgId: "spider-chart", legendId: "spider-legend", tooltipId: "spider-tooltip", size: 620,
    headlineId: "spider-headline",
  });
  // ...and the Compare tab's compact spider (same data + interaction).
  renderSpiderInto({
    svgId: "compare-spider", legendId: "compare-spider-legend", tooltipId: "compare-spider-tooltip", size: 460,
  });
}

function renderSpiderInto(opts) {
  const w = STATE.window;
  const cmp = comparators(w);
  const peers = comparable(STATE.lido[w]);
  const selRow = selectedOperatorRow();
  const cmpForSpider = { ...cmp, bitwise: selRow };

  const svg = document.getElementById(opts.svgId);
  if (!svg) return;
  renderSpider(svg, {
    axes: SPIDER_AXES,
    comparators: cmpForSpider,
    peers,
    legendId: opts.legendId,
    tooltipId: opts.tooltipId,
    size: opts.size,
  });

  if (opts.headlineId) {
    const headline = document.getElementById(opts.headlineId);
    if (headline) {
      const profile = rankProfile(selRow, peers);
      const top1 = profile.filter(p => p.rank === 1).length;
      const top5 = profile.filter(p => p.rank <= 5).length;
      const meanRank = profile.reduce((s, p) => s + p.rank, 0) / profile.length;
      const name = display(selRow.sub_entity);
      headline.innerHTML = `<em>${name}</em> ranks <em>#1</em> on ${top1} of ${profile.length} duties, top-5 on ${top5}, with a mean rank of <em>${meanRank.toFixed(1)}</em>.`;
    }
  }
}

// ============================================================
//  Distribution strips — one row per duty metric
// ============================================================
function renderDistribution() {
  const w = STATE.window;
  const rows = STATE.lido[w];
  const peers = comparable(rows);
  const net = STATE.network[w];
  const inst = meanRow(instPeerRows(rows), "Institutional peers");
  const lidoMed = lidoMedianRow(peers);
  const att = bitwiseRow(rows);
  const host = document.getElementById("distribution-host");
  if (!host) return;

  const metrics = [
    { key: "beaconscore_total",          label: "BeaconScore total",       fmt: pct3 },
    { key: "beaconscore_attestation",    label: "Attestation",             fmt: pct3 },
    { key: "beaconscore_proposal",       label: "Proposal",                fmt: pct3 },
    { key: "beaconscore_sync_committee", label: "Sync committee",          fmt: pct3 },
  ];

  host.innerHTML = metrics.map(m => {
    const vals = peers.map(r => r[m.key]).filter(v => v != null);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const rng = hi - lo || 1;
    const W = 100, H = 40;
    const pos = v => (v == null ? null : ((v - lo) / rng) * 100);
    const tickStems = peers.map(r => {
      const x = pos(r[m.key]);
      const isBw = r.sub_entity === ATTESTANT_KEY;
      const isIp = INSTITUTIONAL_SET.has(r.sub_entity);
      const cls = isBw ? "tick bw" : isIp ? "tick ip" : "tick";
      const tooltip = `${display(r.sub_entity)} · ${m.fmt(r[m.key])}`;
      return `<div class="${cls}" style="left:${x}%" title="${tooltip}"></div>`;
    }).join("");

    return `
      <div class="dist-row" data-pulse>
        <div class="dist-head">
          <span class="dist-label">${m.label}</span>
          <span class="dist-bw">${m.fmt(att[m.key])}<span class="micro"> · Bitwise</span></span>
        </div>
        <div class="dist-strip">
          ${tickStems}
          <div class="comp-mark median" style="left: ${pos(lidoMed[m.key])}%" title="Lido median ${m.fmt(lidoMed[m.key])}"></div>
          <div class="comp-mark inst"   style="left: ${pos(inst[m.key])}%"   title="Institutional peers ${m.fmt(inst[m.key])}"></div>
          <div class="comp-mark net"    style="left: ${pos(net[m.key])}%"    title="Network ${m.fmt(net[m.key])}"></div>
        </div>
        <div class="dist-foot">
          <span>${m.fmt(lo)}</span>
          <span class="muted">peer min → max</span>
          <span>${m.fmt(hi)}</span>
        </div>
      </div>
    `;
  }).join("");
}

// ============================================================
//  Deck — two-panel bar-chart pair styled after the printed BOS
//  deck's "Industry-Leading Performance" slide: one truncated-axis
//  chart, one zero-based chart, Bitwise picked out in green against
//  named institutional peers in purple. Population = Bitwise +
//  the site's existing "Institutional peers" group (see
//  INSTITUTIONAL_PEERS). Bars sort by value on every render, so
//  Bitwise lands wherever this dataset actually puts it — no
//  cherry-picking a flattering window or metric.
// ============================================================
function deckPool(rows) {
  return rows.filter(r => r.sub_entity === ATTESTANT_KEY || INSTITUTIONAL_SET.has(r.sub_entity));
}

// Smallest "nice" (1/2/5×10^n) quarter-step ceiling ≥ v — keeps zero-based
// axis ticks (0, ¼, ½, ¾, max) on round numbers instead of raw quarters.
function niceQuarterMax(v) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000];
  const target = Math.max(v, 1);
  for (const s of steps) { if (s * 4 >= target) return s * 4; }
  return Math.ceil(target / 4) * 4;
}

// Mean/median of `getter(r)` across `rows`, skipping nulls.
function meanOf(rows, getter) {
  const vals = rows.map(getter).filter(v => v != null);
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}
function medianOf(rows, getter) {
  const vals = rows.map(getter).filter(v => v != null);
  return vals.length ? median(vals) : null;
}

function buildDeckBarChart(svg, opts) {
  if (!svg) return;
  const {
    series, tickFmt, truncate, width = 480, height = 300,
    showValues = false, nameFontSize = 10, valueFontSize = 13,
    axisFontSize = 11, extraClass = "",
  } = opts;
  const margin = { top: showValues ? 34 : 16, right: 16, bottom: 42, left: 58 };
  const chartW = width - margin.left - margin.right;
  const chartH = height - margin.top - margin.bottom;

  const values = series.map(s => s.value);
  const maxV = Math.max(...values);
  let axisLo, axisHi;
  if (truncate) {
    const minV = Math.min(...values);
    axisLo = Math.floor((minV - 0.0005) * 2000) / 2000;
    axisHi = 1.0;
  } else {
    axisLo = 0;
    axisHi = niceQuarterMax(maxV);
  }
  const range = (axisHi - axisLo) || 1;
  const y = v => margin.top + chartH - ((v - axisLo) / range) * chartH;

  const ticks = [0, 1, 2, 3, 4].map(i => axisLo + (range * i) / 4);
  const gridSvg = ticks.map(t => {
    const ty = y(t).toFixed(1);
    return `<line class="grid-line" x1="${margin.left}" y1="${ty}" x2="${width - margin.right}" y2="${ty}" />
            <text class="axis-label" x="${margin.left - 10}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" style="font-size:${axisFontSize}px">${tickFmt(t)}</text>`;
  }).join("");

  const n = series.length;
  const slotW = chartW / n;
  const barW = Math.min(64, slotW * 0.5);

  const barsSvg = series.map((s, i) => {
    const cx = margin.left + slotW * (i + 0.5);
    const barX = cx - barW / 2;
    const barY = y(s.value);
    const barH = Math.max(1, margin.top + chartH - barY);
    const labelCls = s.cls || (s.isBw ? "accent" : "inst");
    const barCls = s.cls ? `bar-${s.cls === "accent" ? "accent" : s.cls}` : (s.isBw ? "bar-accent" : "bar-inst");
    const valueSvg = showValues
      ? `<text class="row-value ${labelCls}" x="${cx.toFixed(1)}" y="${(barY - 10).toFixed(1)}" text-anchor="middle" style="font-size:${valueFontSize}px; font-weight:600">${tickFmt(s.value)}</text>`
      : "";
    const sinceSuffix = s.sinceTs != null ? ` · since ${fmtDate(s.sinceTs)}` : "";
    return `
      <rect class="bar ${barCls}" x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="2">
        <title>${escapeHtml(s.name)} · ${tickFmt(s.value)}${sinceSuffix}</title>
      </rect>
      ${valueSvg}
      <text class="row-label ${labelCls}" x="${cx.toFixed(1)}" y="${margin.top + chartH + 20}" text-anchor="middle" style="font-size:${nameFontSize}px; font-weight:600">${escapeHtml(s.name)}</text>
    `;
  }).join("");

  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", `chart-svg${extraClass ? " " + extraClass : ""}`);
  svg.innerHTML = `
    ${gridSvg}
    <line class="axis-line" x1="${margin.left}" y1="${margin.top + chartH}" x2="${width - margin.right}" y2="${margin.top + chartH}" />
    ${barsSvg}
  `;
}

function renderDeck() {
  const hostU  = document.getElementById("deck-uptime-chart");
  const hostM  = document.getElementById("deck-missed-chart");
  const hostBS = document.getElementById("deck-beaconscore-chart");
  const hostSy = document.getElementById("deck-sync-chart");
  if (!hostU && !hostM && !hostBS && !hostSy) return;

  const w = STATE.window;
  const rows = STATE.lido[w];
  const pool = deckPool(rows);
  const peers = comparable(rows);        // full comparable Lido population — median reference
  const instRows = instPeerRows(rows);   // the five named institutional peers — mean reference

  const winEl = document.getElementById("deck-window");
  if (winEl) winEl.textContent = windowLabel(w);

  // all_time is "since validator activation," which differs per operator —
  // NOT a shared window like 7d/30d/90d. Some operators' all_time spans
  // 2+ years longer than others' (and may include pre-Merge history), so
  // head-to-head all_time comparisons here aren't apples-to-apples. Surface
  // each bar's actual start date (tooltip) and a visible caveat banner.
  const isAllTime = w === "all_time";
  const caveatEl = document.getElementById("deck-alltime-caveat");
  if (caveatEl) caveatEl.hidden = !isAllTime;

  // ----- Overall performance (BeaconScore total), descending — hero chart -----
  const beaconscoreSeries = pool
    .map(r => ({
      name: display(r.sub_entity),
      isBw: r.sub_entity === ATTESTANT_KEY,
      value: r.beaconscore_total,
      sinceTs: isAllTime ? r.ts_start : null,
    }))
    .filter(s => s.value != null)
    .sort((a, b) => b.value - a.value);

  const bsGetter = r => r.beaconscore_total;
  buildDeckBarChart(hostBS, {
    series: beaconscoreSeries,
    tickFmt: v => (v * 100).toFixed(3) + "%",
    truncate: true,
    width: 960,
    height: 300,
    showValues: true,
    nameFontSize: 13,
    valueFontSize: 15,
    axisFontSize: 12,
  });

  const bwBsRank = beaconscoreSeries.findIndex(s => s.isBw) + 1;
  const bsHead = document.getElementById("deck-beaconscore-headline");
  if (bsHead) {
    bsHead.innerHTML = bwBsRank === 1
      ? `Bitwise leads all ${beaconscoreSeries.length} named institutional peers on ${windowLabel(w)} BeaconScore total.`
      : `Bitwise ranks <em>#${bwBsRank}</em> of ${beaconscoreSeries.length} on ${windowLabel(w)} BeaconScore total among named institutional peers.`;
  }

  // ----- Missed attestations, ascending (fewer is better) -----
  const missedAttSeries = pool
    .map(r => ({
      name: display(r.sub_entity),
      isBw: r.sub_entity === ATTESTANT_KEY,
      value: r.att_missed,
      sinceTs: isAllTime ? r.ts_start : null,
    }))
    .filter(s => s.value != null)
    .sort((a, b) => a.value - b.value);

  const missedAttGetter = r => r.att_missed;
  buildDeckBarChart(hostU, {
    series: missedAttSeries,
    tickFmt: v => num(Math.round(v)),
    truncate: false,
  });

  const bwMissedAttRank = missedAttSeries.findIndex(s => s.isBw) + 1;
  const uptimeHead = document.getElementById("deck-uptime-headline");
  if (uptimeHead) {
    uptimeHead.innerHTML = bwMissedAttRank === 1
      ? `Bitwise has the fewest missed attestations of all ${missedAttSeries.length} named institutional peers over ${windowLabel(w)}.`
      : `Bitwise ranks <em>#${bwMissedAttRank}</em> of ${missedAttSeries.length} on ${windowLabel(w)} missed attestations among named institutional peers (fewer is better).`;
  }

  // ----- Missed proposals, ascending (fewer is better) -----
  const missedSeries = pool
    .map(r => ({
      name: display(r.sub_entity),
      isBw: r.sub_entity === ATTESTANT_KEY,
      value: r.prop_missed,
      sinceTs: isAllTime ? r.ts_start : null,
    }))
    .filter(s => s.value != null)
    .sort((a, b) => a.value - b.value);

  const missedGetter = r => r.prop_missed;
  buildDeckBarChart(hostM, {
    series: missedSeries,
    tickFmt: v => num(Math.round(v)),
    truncate: false,
  });

  const bwMissedRank = missedSeries.findIndex(s => s.isBw) + 1;
  const missedHead = document.getElementById("deck-missed-headline");
  if (missedHead) {
    missedHead.innerHTML = bwMissedRank === 1
      ? `Bitwise has the fewest missed proposals of all ${missedSeries.length} named institutional peers over ${windowLabel(w)}.`
      : `Bitwise ranks <em>#${bwMissedRank}</em> of ${missedSeries.length} on ${windowLabel(w)} missed proposals among named institutional peers (fewer is better).`;
  }

  // ----- Sync committee success rate, descending -----
  const syncSeries = pool
    .map(r => ({
      name: display(r.sub_entity),
      isBw: r.sub_entity === ATTESTANT_KEY,
      value: r.sync_assigned ? r.sync_successful / r.sync_assigned : null,
      sinceTs: isAllTime ? r.ts_start : null,
    }))
    .filter(s => s.value != null)
    .sort((a, b) => b.value - a.value);

  const syncGetter = r => r.sync_assigned ? r.sync_successful / r.sync_assigned : null;
  buildDeckBarChart(hostSy, {
    series: syncSeries,
    tickFmt: v => (v * 100).toFixed(2) + "%",
    truncate: true,
  });

  const bwSyncRank = syncSeries.findIndex(s => s.isBw) + 1;
  const syncHead = document.getElementById("deck-sync-headline");
  if (syncHead) {
    syncHead.innerHTML = bwSyncRank === 1
      ? `Bitwise leads all ${syncSeries.length} named institutional peers on ${windowLabel(w)} sync committee success.`
      : `Bitwise ranks <em>#${bwSyncRank}</em> of ${syncSeries.length} on ${windowLabel(w)} sync committee success among named institutional peers.`;
  }

  // ----- Comparison charts — Bitwise vs Institutional mean vs Lido median -----
  // Three-bar charts, one per metric, distinct from the per-operator ranked
  // bars above: institutional peers collapse to their mean (small curated
  // set), the full comparable-Lido population collapses to its median
  // (resists skew from long-tail operators) — same convention as the
  // Ranking tab's reference lines.
  function cmpSeries(getter, bwVal) {
    return [
      { name: "Bitwise", cls: "accent", value: bwVal },
      { name: "Institutional mean", cls: "inst", value: meanOf(instRows, getter) },
      { name: "Lido median", cls: "mid", value: medianOf(peers, getter) },
    ].filter(s => s.value != null);
  }

  const bwRow = bitwiseRow(rows);
  const hostCmpBS = document.getElementById("deck-cmp-beaconscore-chart");
  if (hostCmpBS && bwRow) {
    buildDeckBarChart(hostCmpBS, {
      series: cmpSeries(bsGetter, bwRow.beaconscore_total),
      tickFmt: v => (v * 100).toFixed(3) + "%",
      truncate: true,
      showValues: true,
      extraClass: "cmp-chart",
    });
  }

  const hostCmpUptime = document.getElementById("deck-cmp-uptime-chart");
  if (hostCmpUptime && bwRow) {
    buildDeckBarChart(hostCmpUptime, {
      series: cmpSeries(missedAttGetter, missedAttGetter(bwRow)),
      tickFmt: v => num(Math.round(v)),
      truncate: false,
      showValues: true,
      extraClass: "cmp-chart",
    });
  }

  const hostCmpMissed = document.getElementById("deck-cmp-missed-chart");
  if (hostCmpMissed && bwRow) {
    buildDeckBarChart(hostCmpMissed, {
      series: cmpSeries(missedGetter, missedGetter(bwRow)),
      tickFmt: v => num(Math.round(v)),
      truncate: false,
      showValues: true,
      extraClass: "cmp-chart",
    });
  }

  const hostCmpSync = document.getElementById("deck-cmp-sync-chart");
  if (hostCmpSync && bwRow) {
    buildDeckBarChart(hostCmpSync, {
      series: cmpSeries(syncGetter, syncGetter(bwRow)),
      tickFmt: v => (v * 100).toFixed(2) + "%",
      truncate: true,
      showValues: true,
      extraClass: "cmp-chart",
    });
  }

  // ----- Recommended tab — bigger renders of the same missed-attestations /
  // missed-blocks bar charts above, reusing the same series computed for Deck. -----
  const recBarOpts = { width: 1180, height: 380, showValues: true, nameFontSize: 13, valueFontSize: 15, axisFontSize: 12 };
  const hostRecAttPeers = document.getElementById("rec-bar-att-peers");
  if (hostRecAttPeers) {
    buildDeckBarChart(hostRecAttPeers, { series: missedAttSeries, tickFmt: v => num(Math.round(v)), truncate: false, ...recBarOpts });
  }
  const hostRecBlocksPeers = document.getElementById("rec-bar-blocks-peers");
  if (hostRecBlocksPeers) {
    buildDeckBarChart(hostRecBlocksPeers, { series: missedSeries, tickFmt: v => num(Math.round(v)), truncate: false, ...recBarOpts });
  }
  const hostRecAttMeans = document.getElementById("rec-bar-att-means");
  if (hostRecAttMeans && bwRow) {
    buildDeckBarChart(hostRecAttMeans, { series: cmpSeries(missedAttGetter, missedAttGetter(bwRow)), tickFmt: v => num(Math.round(v)), truncate: false, extraClass: "cmp-chart", ...recBarOpts });
  }
  const hostRecBlocksMeans = document.getElementById("rec-bar-blocks-means");
  if (hostRecBlocksMeans && bwRow) {
    buildDeckBarChart(hostRecBlocksMeans, { series: cmpSeries(missedGetter, missedGetter(bwRow)), tickFmt: v => num(Math.round(v)), truncate: false, extraClass: "cmp-chart", ...recBarOpts });
  }

  const sourceEl = document.getElementById("deck-source");
  if (sourceEl) {
    sourceEl.innerHTML =
      `Source · beaconcha.in v2 · <code>POST /api/v2/ethereum/validators/performance-aggregate</code> · evaluation window <span class="mono">${windowLabel(w)}</span>. ` +
      `"Missed attestations" (att_missed) counts assigned duties the validator didn't vote on at all — a duty-completion measure, not a reward-correctness one, so absolute values and ranks won't match the Rated.net-based uptime metric used in the printed BOS deck. ` +
      `The comparison charts collapse institutional peers to their <strong>mean</strong> (small curated set) and the full comparable-Lido population to its <strong>median</strong> (resists skew from long-tail operators) — same convention as the Ranking tab.` +
      (isAllTime
        ? ` <strong>all_time is "since validator activation," not a shared window</strong> — each operator's bar covers a different start date (hover a bar to see it), so all_time comparisons here are not apples-to-apples the way 7d/30d/90d are.`
        : "");
  }
}

// ============================================================
//  Trends tab — weekly time series, 2025 through H1 2026
// ============================================================

const trendsTooltip = (() => {
  let el = null;
  return () => {
    if (!el) {
      el = document.createElement("div");
      el.className = "trend-tooltip";
      document.body.appendChild(el);
    }
    return el;
  };
})();

// Generic multi-series weekly line chart with hover crosshair + tooltip.
// `series` items: { key, label, color (css value/var), emphasize?: bool }.
// `rows` items need week_start/week_end plus one field per series key.
function buildTrendChart(svg, { rows, series, fmt, width = 720, height = 260, tooltipTitleColor }) {
  if (!svg || !rows || !rows.length) return;

  const margin = { top: 14, right: 54, bottom: 22, left: 46 };
  const chartW = width - margin.left - margin.right;
  const chartH = height - margin.top - margin.bottom;

  const allVals = [];
  rows.forEach(r => series.forEach(s => { if (r[s.key] != null) allVals.push(r[s.key]); }));
  let vMin = Math.min(...allVals), vMax = Math.max(...allVals);
  const span = (vMax - vMin) || 1;
  vMin -= span * 0.12;
  vMax += span * 0.12;

  const n = rows.length;
  const x = i => margin.left + (n === 1 ? 0 : (chartW * i) / (n - 1));
  const y = v => margin.top + chartH - ((v - vMin) / (vMax - vMin)) * chartH;

  const ticks = 4;
  let gridSvg = "";
  for (let i = 0; i <= ticks; i++) {
    const v = vMin + ((vMax - vMin) * i) / ticks;
    const ty = y(v);
    gridSvg += `<line class="t-grid" x1="${margin.left}" x2="${width - margin.right}" y1="${ty.toFixed(1)}" y2="${ty.toFixed(1)}" />
                <text class="t-axis-label" x="${margin.left - 6}" y="${(ty + 3).toFixed(1)}" text-anchor="end">${fmt(v)}</text>`;
  }

  // Week labels — first, ~middle, last only (avoid clutter across 78 points).
  const labelIdxs = [0, Math.floor((n - 1) / 2), n - 1];
  let weekLabelSvg = "";
  labelIdxs.forEach(i => {
    weekLabelSvg += `<text class="t-week-label" x="${x(i).toFixed(1)}" y="${height - 4}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}">${rows[i].week_start}</text>`;
  });

  let linesSvg = "";
  let endLabelsSvg = "";
  series.forEach(s => {
    const pts = rows.map((r, i) => (r[s.key] != null ? [x(i), y(r[s.key])] : null)).filter(Boolean);
    if (!pts.length) return;
    const d = pts.map((p, i) => (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ");
    linesSvg += `<path class="t-line${s.emphasize ? " t-line-emph" : ""}" stroke="${s.color}" d="${d}" />`;

    const last = pts[pts.length - 1];
    const lastVal = rows[rows.length - 1][s.key];
    if (lastVal != null) {
      endLabelsSvg += `
        <circle class="t-end-dot" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" fill="${s.color}" />
        <text class="t-end-label" fill="${s.color}" x="${(last[0] + 6).toFixed(1)}" y="${(last[1] + 3.5).toFixed(1)}">${fmt(lastVal)}</text>
      `;
    }
  });

  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("class", "trend-svg");
  svg.innerHTML = `
    ${gridSvg}
    ${weekLabelSvg}
    ${linesSvg}
    ${endLabelsSvg}
    <line class="t-crosshair" x1="0" x2="0" y1="${margin.top}" y2="${margin.top + chartH}" />
    <g class="t-hover-dots">
      ${series.map(s => `<circle class="t-hover-dot" r="3.5" fill="${s.color}" />`).join("")}
    </g>
    <rect class="t-hover-rect" x="${margin.left}" y="${margin.top}" width="${chartW}" height="${chartH}" />
  `;

  const crosshair = svg.querySelector(".t-crosshair");
  const hoverDots = svg.querySelectorAll(".t-hover-dot");
  const hoverRect = svg.querySelector(".t-hover-rect");
  const tooltip = trendsTooltip();

  hoverRect.addEventListener("mousemove", (e) => {
    const bbox = svg.getBoundingClientRect();
    const svgX = ((e.clientX - bbox.left) / bbox.width) * width;
    const i = Math.max(0, Math.min(n - 1, Math.round(((svgX - margin.left) / chartW) * (n - 1))));
    const row = rows[i];
    const cx = x(i);

    crosshair.setAttribute("x1", cx.toFixed(1));
    crosshair.setAttribute("x2", cx.toFixed(1));
    crosshair.style.opacity = 1;

    hoverDots.forEach((dot, si) => {
      const s = series[si];
      const v = row[s.key];
      if (v == null) { dot.style.opacity = 0; return; }
      dot.setAttribute("cx", cx.toFixed(1));
      dot.setAttribute("cy", y(v).toFixed(1));
      dot.style.opacity = 1;
    });

    const rowsHtml = series.map(s => {
      const v = row[s.key];
      return `<div class="tt-row"><span><span class="tt-swatch" style="background:${s.color}"></span>${s.label}</span><span>${v != null ? fmt(v) : "—"}</span></div>`;
    }).join("");
    tooltip.innerHTML = `<span class="tt-date">${row.week_start} – ${row.week_end}</span>${rowsHtml}`;
    tooltip.style.left = e.clientX + "px";
    tooltip.style.top = (bbox.top - 8) + "px";
    tooltip.classList.add("show");
  });
  hoverRect.addEventListener("mouseleave", () => {
    crosshair.style.opacity = 0;
    hoverDots.forEach(d => d.style.opacity = 0);
    tooltip.classList.remove("show");
  });
}

function renderTrends() {
  const heroHost = document.getElementById("trends-hero-chart");
  const gridHost = document.getElementById("trends-grid");
  if (!heroHost && !gridHost) return;

  const heroMetric = TRENDS_METRICS.find(m => m.hero);
  const heroRows = STATE.trends[heroMetric.key];
  if (heroHost && heroRows && heroRows.length) {
    buildTrendChart(heroHost, { rows: heroRows, series: TRENDS_SERIES, fmt: heroMetric.fmt, width: 1180, height: 320 });

    const last = heroRows[heroRows.length - 1];
    const first = heroRows[0];
    const setStat = (id, value, foot, cls) => {
      const vEl = document.getElementById(id);
      const fEl = document.getElementById(id + "-foot");
      if (vEl) vEl.innerHTML = value;
      if (fEl) { fEl.textContent = foot; fEl.className = "th-foot" + (cls ? " " + cls : ""); }
    };
    if (last.Bitwise != null) {
      setStat("trends-stat-bitwise", (last.Bitwise * 100).toFixed(3) + '<span class="unit">%</span>', `as of week of ${last.week_start}`);
    }
    if (last.Bitwise != null && last.Lido_mean != null) {
      const deltaBps = (last.Bitwise - last.Lido_mean) * 10000;
      setStat("trends-stat-vs-lido", (deltaBps >= 0 ? "+" : "−") + Math.abs(deltaBps).toFixed(0) + '<span class="unit">bps</span>', "vs Lido mean, latest week", deltaBps >= 0 ? "pos" : "neg");
    }
    if (last.Bitwise != null && last.Institutional_mean != null) {
      const deltaBps = (last.Bitwise - last.Institutional_mean) * 10000;
      setStat("trends-stat-vs-inst", (deltaBps >= 0 ? "+" : "−") + Math.abs(deltaBps).toFixed(0) + '<span class="unit">bps</span>', "vs institutional mean, latest week", deltaBps >= 0 ? "pos" : "neg");
    }
    if (first.Bitwise != null && last.Bitwise != null) {
      const deltaBps = (last.Bitwise - first.Bitwise) * 10000;
      setStat("trends-stat-change", (deltaBps >= 0 ? "+" : "−") + Math.abs(deltaBps).toFixed(0) + '<span class="unit">bps</span>', `since week of ${first.week_start}`, deltaBps >= 0 ? "pos" : "neg");
    }
  }

  if (gridHost) {
    const smallMetrics = TRENDS_METRICS.filter(m => !m.hero);
    gridHost.innerHTML = smallMetrics.map(m => `
      <div class="trend-card">
        <div class="trend-card-head">
          <h3>${m.label}</h3>
          <span class="unit">${m.unit}</span>
        </div>
        <svg id="trend-chart-${m.key}" class="trend-svg"></svg>
        <div class="trend-legend">
          <span class="tl-item"><span class="tl-swatch" style="background:var(--chart-bar-accent)"></span>Bitwise</span>
          <span class="tl-item"><span class="tl-swatch" style="background:var(--chart-axis)"></span>Lido mean</span>
          <span class="tl-item"><span class="tl-swatch" style="background:var(--peer-deep)"></span>Institutional mean</span>
        </div>
      </div>
    `).join("");
    smallMetrics.forEach(m => {
      buildTrendChart(document.getElementById(`trend-chart-${m.key}`), { rows: STATE.trends[m.key], series: TRENDS_SERIES, fmt: m.fmt, width: 620, height: 300 });
    });
  }
}

// ============================================================
//  Recommended Charts tab — full-size, 5 charts total
// ============================================================
function renderRecommendedCharts() {
  // The 4 bar charts (missed attestations / missed blocks, each vs named
  // peers and vs means) are rendered by renderDeck() into this tab's hosts —
  // same data, same buildDeckBarChart, just bigger. This function only
  // handles the 5th chart: the BeaconScore line chart.
  const host = document.getElementById("rec-chart-beaconscore");
  if (!host) return;
  const heroMetric = TRENDS_METRICS.find(m => m.key === "beaconscore_total");
  const rows = STATE.trends[heroMetric.key];
  if (!rows || !rows.length) return;
  buildTrendChart(host, { rows, series: TRENDS_SERIES, fmt: heroMetric.fmt, width: 1180, height: 380 });
}

// ============================================================
//  Compare tab — multi-panel control-center dashboard
// ============================================================

// KPI ribbon — 6 dense tiles for the Compare tab.
function renderCompareKpis() {
  const host = document.getElementById("cg-kpi-ribbon");
  if (!host) return;
  const w = STATE.window;
  const peers = comparable(STATE.lido[w]);
  const sel = selectedOperatorRow();
  const { inst, lidoMed, net } = comparators(w);
  const profile = rankProfile(sel, peers);
  const meanRank = profile.reduce((s, p) => s + p.rank, 0) / profile.length;
  const top1 = profile.filter(p => p.rank === 1).length;
  const top5 = profile.filter(p => p.rank <= 5).length;
  const totalLido = peers.reduce((s, r) => s + r.validator_count, 0);

  const tiles = [
    { label: "Mean rank · 10",   value: meanRank.toFixed(1),       foot: `${top1} at #1 · ${top5} top-5` },
    { label: "BeaconScore total", value: pct(sel.beaconscore_total), foot: `Lido pop. n=${peers.length}` },
    { label: "vs Inst peers",   value: signedPct(sel.beaconscore_total - inst.beaconscore_total),    foot: `inst. ${pct(inst.beaconscore_total)}` },
    { label: "vs Lido median",  value: signedPct(sel.beaconscore_total - lidoMed.beaconscore_total), foot: `peer ${pct(lidoMed.beaconscore_total)}` },
    { label: "vs Network",      value: signedPct(sel.beaconscore_total - net.beaconscore_total),     foot: `net. ${pct(net.beaconscore_total)}` },
    { label: "Validator share", value: pct(sel.validator_count / totalLido),                          foot: `${num(sel.validator_count)} of ${num(totalLido)}` },
  ];

  host.innerHTML = tiles.map(t => `
    <div class="cg-kpi" data-pulse>
      <span class="cg-kpi-label">${t.label}</span>
      <span class="cg-kpi-value">${t.value}</span>
      <span class="cg-kpi-foot">${t.foot}</span>
    </div>
  `).join("");
}

// Three duty detail cards — Attestation, Sync, Block — each showing the
// composite BeaconScore for the duty + a side-by-side table of every sub-metric
// across Bitwise / Inst / Lido / Network. Dense data, no editorial copy.
function renderCompareDutyCards() {
  const host = document.getElementById("compare-duties-host");
  if (!host) return;
  const w = STATE.window;
  const sel = selectedOperatorRow();
  const peers = comparable(STATE.lido[w]);
  const { inst, lidoMed, net } = comparators(w);

  const fmtPct  = pct3;
  const fmtSlot = v => v == null ? "—" : v.toFixed(4) + " sl";
  const fmtRaw  = v => v == null ? "—" : num(v);

  const groups = [
    {
      key: "attestation",
      label: "Attestation",
      composite: { key: "beaconscore_attestation", label: "BS · ATT" },
      metrics: [
        { label: "ATT · SUCCESS", get: r => r.att_assigned ? r.att_included        / r.att_assigned : null,        fmt: fmtPct,  dir: "higher" },
        { label: "ATT · HEAD",    get: r => r.att_assigned ? r.att_correct_head    / r.att_assigned : null,        fmt: fmtPct,  dir: "higher" },
        { label: "ATT · TARGET",  get: r => r.att_assigned ? r.att_correct_target  / r.att_assigned : null,        fmt: fmtPct,  dir: "higher" },
        { label: "ATT · EARNED",  get: r => r.att_assigned ? r.att_valuable_correct_target / r.att_assigned : null, fmt: fmtPct,  dir: "higher" },
        { label: "INC · DELAY",   get: r => r.att_avg_inclusion_delay,                                              fmt: fmtSlot, dir: "lower"  },
      ],
    },
    {
      key: "sync",
      label: "Sync committee",
      composite: { key: "beaconscore_sync_committee", label: "BS · SYNC" },
      metrics: [
        { label: "SUCCESS",  get: r => rateSync(r),                                                fmt: fmtPct, dir: "higher" },
        { label: "MISS RATE", get: r => r.sync_assigned ? r.sync_missed / r.sync_assigned : null, fmt: fmtPct, dir: "lower"  },
      ],
    },
    {
      key: "proposal",
      label: "Block · Proposal",
      composite: { key: "beaconscore_proposal", label: "BS · PROP" },
      metrics: [
        { label: "SUCCESS",      get: r => rateProp(r),               fmt: fmtPct, dir: "higher" },
        { label: "MISSED",       get: r => r.prop_missed,             fmt: fmtRaw, dir: "lower"  },
        { label: "SLASHINGS",    get: r => r.prop_included_slashings, fmt: fmtRaw, dir: "lower"  },
        { label: "ASSIGNED",     get: r => r.prop_assigned,           fmt: fmtRaw, dir: "neutral" },
      ],
    },
  ];

  // Cell highlight: compare Bitwise to each reference; tint cells where
  // a comparator beats Bitwise (subtle), so the Bitwise column reads "anchor."
  const cellCls = (sv, rv, dir) => {
    if (sv == null || rv == null || dir === "neutral") return "";
    const beatsBw = dir === "lower" ? rv < sv : rv > sv;
    return beatsBw ? "cd-cell-better" : "cd-cell-worse";
  };

  host.innerHTML = groups.map(g => {
    const compKey = g.composite.key;
    const compVal = sel[compKey];
    const compInst = inst[compKey];
    const compLido = lidoMed[compKey];
    const compNet  = net[compKey];
    const sortedDuty = [...peers].sort((a, b) => b[compKey] - a[compKey]);
    const compRank = sortedDuty.findIndex(r => r === sel) + 1;

    return `
      <article class="cd-card cd-card-${g.key}" data-pulse>
        <header class="cd-head">
          <div class="cd-head-row">
            <span class="cd-eyebrow">${g.label}</span>
            <span class="cd-rank">#${compRank} <span class="of">/ ${peers.length}</span></span>
          </div>
          <div class="cd-composite">
            <span class="cd-comp-key">${g.composite.label}</span>
            <span class="cd-comp-bw">${pct(compVal)}</span>
            <span class="cd-comp-refs">
              <span><span class="tag inst">INST</span>${pct(compInst)}</span>
              <span><span class="tag lido">LIDO</span>${pct(compLido)}</span>
              <span><span class="tag net">NET</span>${pct(compNet)}</span>
            </span>
          </div>
        </header>

        <table class="cd-table">
          <thead>
            <tr>
              <th class="cd-th cd-th-metric">Metric</th>
              <th class="cd-th cd-th-bw">Bitwise</th>
              <th class="cd-th"><span class="tag inst">INST</span></th>
              <th class="cd-th"><span class="tag lido">LIDO</span></th>
              <th class="cd-th"><span class="tag net">NET</span></th>
            </tr>
          </thead>
          <tbody>
            ${g.metrics.map(m => {
              const sv = m.get(sel);
              const iv = m.get(inst);
              const lv = m.get(lidoMed);
              const nv = m.get(net);
              return `
                <tr>
                  <td class="cd-metric">${m.label}</td>
                  <td class="cd-val cd-bw">${m.fmt(sv)}</td>
                  <td class="cd-val ${cellCls(sv, iv, m.dir)}">${m.fmt(iv)}</td>
                  <td class="cd-val ${cellCls(sv, lv, m.dir)}">${m.fmt(lv)}</td>
                  <td class="cd-val ${cellCls(sv, nv, m.dir)}">${m.fmt(nv)}</td>
                </tr>`;
            }).join("")}
          </tbody>
        </table>
      </article>
    `;
  }).join("");
}

// Top-5 mini-leaderboards — one per perf metric, 10 panels in a grid.
function renderTopN() {
  const host = document.getElementById("topn-host");
  if (!host) return;
  const w = STATE.window;
  const peers = comparable(STATE.lido[w]);

  host.innerHTML = PERF_METRICS.map(m => {
    const sorted = [...peers].sort((a, b) => {
      const av = m.getter(a), bv = m.getter(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return bv - av;
    });
    const top = sorted.slice(0, 5);
    const bwIdx = sorted.findIndex(r => r.sub_entity === ATTESTANT_KEY);
    const bwInTop = bwIdx >= 0 && bwIdx < 5;

    return `
      <div class="topn-card" data-pulse>
        <div class="topn-head">
          <span class="topn-name">${m.label}</span>
          ${!bwInTop ? `<span class="topn-bw-pos" title="Bitwise's rank">BW #${bwIdx + 1}</span>` : ""}
        </div>
        <ol class="topn-list">
          ${top.map((r, i) => {
            const isBw = r.sub_entity === ATTESTANT_KEY;
            const isIp = INSTITUTIONAL_SET.has(r.sub_entity);
            return `<li class="${isBw ? 'is-bw' : ''} ${isIp ? 'is-ip' : ''}">
              <span class="rk">${i + 1}</span>
              <span class="nm">${escapeHtml(display(r.sub_entity))}${isIp && !isBw ? ' <em>IP</em>' : ''}</span>
              <span class="vl">${pct3(m.getter(r))}</span>
            </li>`;
          }).join("")}
        </ol>
      </div>`;
  }).join("");
}

// ============================================================
//  Compare matrix — control-center grid
// ============================================================
//  Single dense table: 4 reference rows pinned at top + 35 operators below.
//  Columns: name + composite scores + per-duty rates + inclusion delay.
//  Display mode switch: VALUE (with rank-tier color), RANK, or Δ vs anchor.
//  Click any operator name to set them as the Δ-vs anchor.
// ============================================================

const MATRIX_COLS = [
  { key: "name",                   label: "Operator",  type: "name",  sortable: true,  get: r => r.sub_entity },
  { key: "validator_count",        label: "Validators", type: "count", sortable: true, get: r => r.validator_count, fmt: num },
  { key: "beaconscore_total",         label: "BS·TOTAL",  type: "rate", sortable: true, get: r => r.beaconscore_total },
  { key: "beaconscore_attestation",   label: "BS·ATT",    type: "rate", sortable: true, get: r => r.beaconscore_attestation },
  { key: "beaconscore_proposal",      label: "BS·PROP",   type: "rate", sortable: true, get: r => r.beaconscore_proposal },
  { key: "beaconscore_sync_committee", label: "BS·SYNC",  type: "rate", sortable: true, get: r => r.beaconscore_sync_committee },
  { key: "att_success",            label: "ATT·SUCCESS", type: "rate", sortable: true, get: r => r.att_assigned ? r.att_included / r.att_assigned : null },
  { key: "att_head",               label: "ATT·HEAD",    type: "rate", sortable: true, get: r => r.att_assigned ? r.att_correct_head / r.att_assigned : null },
  { key: "att_target",             label: "ATT·TARGET",  type: "rate", sortable: true, get: r => r.att_assigned ? r.att_correct_target / r.att_assigned : null },
  { key: "att_earned",             label: "ATT·EARNED",  type: "rate", sortable: true, get: r => r.att_assigned ? r.att_valuable_correct_target / r.att_assigned : null },
  { key: "sync_success",           label: "SYNC·SUCC",   type: "rate", sortable: true, get: r => rateSync(r) },
  { key: "prop_success",           label: "PROP·SUCC",   type: "rate", sortable: true, get: r => rateProp(r) },
  { key: "att_avg_inclusion_delay", label: "INC·DELAY", type: "delay", sortable: true, get: r => r.att_avg_inclusion_delay, lowerIsBetter: true },
  { key: "mean_rank",              label: "MEAN RK",     type: "meanrank", sortable: true, get: r => r.__meanRank, lowerIsBetter: true },
];

function renderMatrix() {
  const w = STATE.window;
  const host = document.getElementById("compare-matrix");
  const winEl = document.getElementById("compare-window");
  if (winEl) winEl.textContent = w;
  if (!host) return;

  const rows = STATE.lido[w];
  const peers = comparable(rows);
  const net = STATE.network[w];
  const inst = meanRow(instPeerRows(rows), "Institutional peers (mean)");
  const lidoMed = lidoMedianRow(peers);
  const bitwise = bitwiseRow(rows);

  // Compute mean rank for every operator (across the 10 perf metrics).
  const enriched = peers.map(r => {
    const profile = rankProfile(r, peers);
    const meanRank = profile.reduce((s, p) => s + p.rank, 0) / profile.length;
    return Object.assign({}, r, { __meanRank: meanRank });
  });

  // Reference rows have synthetic mean ranks too — based on rank position
  // in each metric vs. the 35 peers.
  const refMeanRank = (synthetic) => {
    const ranks = MATRIX_COLS
      .filter(c => c.type === "rate" || c.type === "delay")
      .filter(c => c.key !== "mean_rank")
      .map(c => {
        const peerVals = peers.map(c.get);
        const cv = c.get(synthetic);
        // For lower-is-better, invert the rank logic:
        if (c.lowerIsBetter) {
          if (cv == null) return Infinity;
          let beaten = 0;
          for (const v of peerVals) if (v != null && v < cv) beaten++;
          return beaten + 1;
        }
        return rankPosition(cv, peerVals);
      });
    return ranks.reduce((s, r) => s + r, 0) / ranks.length;
  };

  const netE  = Object.assign({}, net,     { sub_entity: "Ethereum mainnet (network)", __meanRank: refMeanRank(net), __ref: "net"  });
  const lidoE = Object.assign({}, lidoMed, {                                             __meanRank: refMeanRank(lidoMed), __ref: "lido" });
  const instE = Object.assign({}, inst,    {                                             __meanRank: refMeanRank(inst),    __ref: "inst" });

  const refRows  = [netE, lidoE, instE];
  const opRows = enriched;

  // Sort operators by current sort key
  const dir = STATE.compareSortDir === "desc" ? -1 : 1;
  const sortKey = STATE.compareSort;
  const sortCol = MATRIX_COLS.find(c => c.key === sortKey);
  if (sortCol) {
    opRows.sort((a, b) => {
      const av = sortCol.get(a), bv = sortCol.get(b);
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === "string") return -dir * av.localeCompare(bv);
      return -dir * (av - bv);
    });
  }

  // Anchor row (for delta mode)
  const anchorRow = enriched.find(r => r.sub_entity === STATE.compareAnchor) ||
                    enriched.find(r => r.sub_entity === ATTESTANT_KEY);

  // Pre-compute rank tiers per column (over peers only — operators ranked among themselves)
  const colRankCache = {};
  MATRIX_COLS.forEach(c => {
    if (c.type !== "rate" && c.type !== "delay" && c.type !== "meanrank") return;
    const peerVals = peers.map(c.get);
    colRankCache[c.key] = peerVals;
  });

  const tierOf = (col, val) => {
    const peerVals = colRankCache[col.key];
    if (!peerVals || val == null) return 6;
    let beaten = 0;
    for (const v of peerVals) {
      if (v == null) continue;
      if (col.lowerIsBetter) { if (v < val) beaten++; }
      else                   { if (v > val) beaten++; }
    }
    const rk = beaten + 1;
    return rk === 1 ? 1 : rk <= 3 ? 2 : rk <= 5 ? 3 : rk <= 10 ? 4 : rk <= 20 ? 5 : 6;
  };

  const cellHtml = (col, row, isRef) => {
    const v = col.get(row);
    if (col.type === "name") {
      const isBw = row.sub_entity === ATTESTANT_KEY;
      const isIp = INSTITUTIONAL_SET.has(row.sub_entity);
      let label = display(row.sub_entity);
      // Reference rows display synthetic-row label
      if (row.__ref === "net")  label = "Ethereum mainnet";
      if (row.__ref === "lido") label = "Lido cross-op median";
      if (row.__ref === "inst") label = "Institutional peers (mean)";
      const tag = isIp ? `<span class="ip-tag">IP</span>` : "";
      const role = isBw ? `<span class="bw-tag">BW</span>` : "";
      return `<td class="m-cell m-name ${isBw ? 'bw' : ''} ${isIp ? 'ip' : ''}">
        <button class="m-name-btn" data-anchor="${escapeHtml(row.sub_entity)}" title="Set ${escapeHtml(label)} as Δ anchor">
          ${escapeHtml(label)}${tag}${role}
        </button>
      </td>`;
    }
    if (col.type === "count") {
      return `<td class="m-cell m-num">${col.fmt ? col.fmt(v) : (v == null ? "—" : v)}</td>`;
    }
    if (col.type === "meanrank") {
      const rk = v == null ? null : v;
      const cls = rk == null ? "" : (rk <= 2 ? "tier-1" : rk <= 4 ? "tier-2" : rk <= 7 ? "tier-3" : rk <= 12 ? "tier-4" : "tier-5");
      return `<td class="m-cell m-num m-meanrank ${cls}">${rk == null ? "—" : rk.toFixed(1)}</td>`;
    }

    // Display mode: value | rank | delta
    const fmtVal = col.type === "delay"
      ? (x => x == null ? "—" : x.toFixed(4))
      : pct3;

    let display_ = "—";
    let extraCls = "";

    if (STATE.compareMode === "value") {
      display_ = fmtVal(v);
      const t = tierOf(col, v);
      extraCls = `tier-${t}`;
    } else if (STATE.compareMode === "rank") {
      const peerVals = colRankCache[col.key];
      if (v != null && peerVals) {
        let beaten = 0;
        for (const x of peerVals) {
          if (x == null) continue;
          if (col.lowerIsBetter) { if (x < v) beaten++; } else { if (x > v) beaten++; }
        }
        const rk = beaten + 1;
        display_ = "#" + rk;
        const t = rk === 1 ? 1 : rk <= 3 ? 2 : rk <= 5 ? 3 : rk <= 10 ? 4 : rk <= 20 ? 5 : 6;
        extraCls = `tier-${t}`;
      }
    } else if (STATE.compareMode === "delta") {
      const av = anchorRow ? col.get(anchorRow) : null;
      if (v != null && av != null) {
        const diff = v - av;
        if (col.type === "rate") display_ = signedPct(diff);
        else if (col.type === "delay") {
          if (Math.abs(diff) < 0.00005) display_ = "0 sl";
          else display_ = (diff > 0 ? "+" : "−") + Math.abs(diff).toFixed(4) + " sl";
        }
        const good = col.lowerIsBetter ? diff < 0 : diff > 0;
        if (Math.abs(diff) < (col.type === "delay" ? 0.00005 : 0.00005)) extraCls = "delta-zero";
        else extraCls = good ? "delta-good" : "delta-bad";
      }
    }

    return `<td class="m-cell m-num ${extraCls}">${display_}</td>`;
  };

  const headHtml = `<thead><tr>${MATRIX_COLS.map(c => {
    const arrow = STATE.compareSort === c.key
      ? `<span class="m-arrow">${STATE.compareSortDir === 'desc' ? '▼' : '▲'}</span>` : "";
    const cls = c.type === "name" ? "m-th m-th-name" : "m-th m-th-num";
    return `<th class="${cls}" data-key="${c.key}" data-sortable="${c.sortable}">${c.label}${arrow}</th>`;
  }).join("")}</tr></thead>`;

  const refHtml = refRows.map(r => `
    <tr class="m-row m-ref m-ref-${r.__ref}">${MATRIX_COLS.map(c => cellHtml(c, r, true)).join("")}</tr>
  `).join("");

  // Bitwise pinned just below ref rows
  const bwRow = enriched.find(r => r.sub_entity === ATTESTANT_KEY);
  const bwHtml = `<tr class="m-row m-bw m-pinned">${MATRIX_COLS.map(c => cellHtml(c, bwRow, false)).join("")}</tr>`;

  const opsBody = opRows
    .filter(r => r.sub_entity !== ATTESTANT_KEY)
    .map(r => {
      const isIp = INSTITUTIONAL_SET.has(r.sub_entity);
      const cls = isIp ? "m-row m-ip" : "m-row";
      return `<tr class="${cls}">${MATRIX_COLS.map(c => cellHtml(c, r, false)).join("")}</tr>`;
    }).join("");

  host.innerHTML = headHtml + `<tbody>${refHtml}${bwHtml}${opsBody}</tbody>`;

  // Sort + anchor wiring (re-attached on every render since innerHTML is replaced)
  host.querySelectorAll("thead th").forEach(th => {
    if (th.dataset.sortable !== "true") return;
    th.addEventListener("click", () => {
      const k = th.dataset.key;
      if (STATE.compareSort === k) {
        STATE.compareSortDir = STATE.compareSortDir === "desc" ? "asc" : "desc";
      } else {
        STATE.compareSort = k;
        STATE.compareSortDir = (k === "name") ? "asc" : "desc";
      }
      renderMatrix();
    });
  });
  host.querySelectorAll("[data-anchor]").forEach(btn => {
    btn.addEventListener("click", () => {
      const k = btn.dataset.anchor;
      // Reference rows can't be anchors; only real operators
      if (!k || k.startsWith("Ethereum") || k.startsWith("Lido cross") || k.startsWith("Institutional")) return;
      STATE.compareAnchor = k;
      if (STATE.compareMode !== "delta") STATE.compareMode = "delta";
      document.querySelectorAll(".compare-mode button").forEach(b =>
        b.classList.toggle("active", b.dataset.mode === STATE.compareMode));
      renderMatrix();
    });
  });
}

// ============================================================
//  Wiring
// ============================================================
function wireWindow() {
  const sel = document.getElementById("window-select");
  if (!sel) return;
  sel.value = STATE.window;
  sel.addEventListener("change", () => {
    STATE.window = sel.value;
    render();
  });
}
function wireToolbar() {
  document.getElementById("show-excluded").addEventListener("change", e => {
    STATE.showExcluded = e.target.checked;
    renderFullTable();
  });
  document.getElementById("op-search").addEventListener("input", e => {
    STATE.searchTerm = e.target.value;
    renderFullTable();
  });
  document.getElementById("operator-select")?.addEventListener("change", e => {
    STATE.selectedOperator = e.target.value;
    renderMainSpider();
    renderDutyScorecard();
    renderDashKpis();
    pulseUpdate();
  });
  document.getElementById("reset-operator")?.addEventListener("click", () => {
    STATE.selectedOperator = ATTESTANT_KEY;
    document.getElementById("operator-select").value = ATTESTANT_KEY;
    renderMainSpider();
    renderDutyScorecard();
    renderDashKpis();
    pulseUpdate();
  });

  document.getElementById("inst-toggle")?.addEventListener("click", e => {
    const btn = e.currentTarget;
    const pressed = btn.getAttribute("aria-pressed") === "true";
    btn.setAttribute("aria-pressed", String(!pressed));
    document.querySelector(".ranking-chart-host")?.classList.toggle("inst-merged");
  });

  // Compare tab — display-mode pills
  document.querySelectorAll(".compare-mode button").forEach(b => {
    b.addEventListener("click", () => {
      STATE.compareMode = b.dataset.mode;
      document.querySelectorAll(".compare-mode button").forEach(x =>
        x.classList.toggle("active", x.dataset.mode === STATE.compareMode));
      renderMatrix();
    });
  });
}
function wireTheme() {
  document.querySelector(".theme-toggle").addEventListener("click", () => {
    applyTheme(STATE.theme === "dark" ? "light" : "dark");
  });
}
function wireTabs() {
  const tabFromHash = () => {
    const h = (location.hash || "").replace(/^#/, "");
    return ["home", "kpis", "ranking", "radar", "duties", "heatmap", "distribution", "operators", "deck", "trends", "recommended", "methodology"].includes(h) ? h : "home";
  };
  const apply = () => {
    const t = tabFromHash();
    STATE.tab = t;
    document.querySelectorAll("[data-tab-content]").forEach(el => {
      el.hidden = el.dataset.tabContent !== t;
    });
    document.querySelectorAll("[data-tab-link]").forEach(a => {
      a.classList.toggle("active", a.dataset.tabLink === t);
    });
    // Reset scroll on tab switch — feels app-like, not scroll-page-y.
    window.scrollTo(0, 0);
  };
  window.addEventListener("hashchange", apply);
  apply();
}

// ============================================================
//  Boot
// ============================================================
async function boot() {
  initTheme();
  wireTheme();
  wireWindow();
  wireTabs();
  try {
    await loadAll();
    wireToolbar();
    render();
    const overlay = document.getElementById("boot-overlay");
    if (overlay) {
      overlay.classList.add("gone");
      // Belt-and-braces — remove after the fade so screenshots can't catch it.
      setTimeout(() => overlay.remove(), 500);
    }
  } catch (err) {
    document.getElementById("boot-overlay").innerHTML =
      `<div style="text-align:center; max-width: 480px; line-height: 1.5;">load failed: ${err.message}<br /><br />serve the project root with <code>python3 -m http.server</code> and visit <code>/site/</code></div>`;
    console.error(err);
  }
}
document.addEventListener("DOMContentLoaded", boot);
