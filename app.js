/* =============================================================
   US Recession Risk Dashboard
   Data: GitHub Actions FRED snapshot + optional live FRED refresh
   ============================================================= */

export const INDICATORS = [
  {
    id: "yield_curve",
    name: "Yield Curve (10Y – 3M)",
    series: "T10Y3M",
    unit: "%",
    type: "spread",
    weight: 0.20,
    thresholdLine: { value: 0, label: "Inversion" },
    scoring: (v) => {
      if (v > 0.5) return Math.max(0, Math.round((0.5 - v) * 20 + 10));
      if (v > 0) return Math.round(25 + (0.5 - v) * 70);
      if (v > -0.5) return Math.round(60 + (-v) * 50);
      return 85;
    },
  },
  {
    id: "sahm",
    name: "Sahm Rule",
    series: "UNRATE",
    unit: "pp",
    type: "computed",
    weight: 0.20,
    thresholdLine: { value: 0.50, label: "0.50 Trigger" },
    computeSeries: computeSahmSeries,
    scoring: (v) => {
      if (v < 0.2) return Math.max(0, Math.round(v * 125));
      if (v < 0.5) return Math.round(25 + (v - 0.2) * 150);
      return 95;
    },
  },
  {
    id: "unrate_3mo",
    name: "Unemployment, 3-mo change",
    series: "UNRATE",
    unit: "pp",
    type: "computed_3mo",
    weight: 0.05,
    thresholdLine: { value: 0.30, label: "+0.30pp Warning" },
    computeSeries: computeThreeMonthChangeSeries,
    scoring: (v) => {
      if (v <= 0) return 5;
      if (v <= 0.2) return Math.round(5 + v * 175);
      if (v <= 0.3) return Math.round(40 + (v - 0.2) * 350);
      return Math.min(95, Math.round(75 + (v - 0.3) * 200));
    },
  },
  {
    id: "cfnai",
    name: "Chicago Fed Activity (3-mo avg)",
    series: "CFNAIMA3",
    unit: "",
    type: "level-inv-zero",
    weight: 0.15,
    thresholdLine: { value: -0.70, label: "−0.70 Contraction threshold" },
    scoring: (v) => {
      if (v >= 0.5) return 5;
      if (v >= 0) return Math.round(20 - v * 30);
      if (v >= -0.35) return Math.round(20 + (-v) * 100);
      if (v >= -0.7) return Math.round(55 + (-v - 0.35) * 40 / 0.35);
      return 95;
    },
  },
  {
    id: "permits",
    name: "Building Permits (3-mo avg, YoY)",
    series: "PERMIT",
    unit: "%",
    type: "level-inv-zero",
    weight: 0.05,
    computeSeries: computePermitsGrowthSeries,
    scoring: (v) => v >= 0 ? Math.max(5, Math.round(20 - v)) : Math.min(95, Math.round(20 - v * 3)),
  },
  {
    id: "claims",
    name: "Initial Jobless Claims (4-wk MA)",
    series: "ICSA",
    unit: "k",
    type: "level",
    weight: 0.10,
    computeSeries: computeClaimsMA4Series,
    displayTransform: (v) => v / 1000,
    scoring: (vRaw) => {
      const k = vRaw / 1000;
      if (k <= 250) return Math.max(0, Math.round(15 - (250 - k) / 10));
      if (k <= 350) return Math.round(15 + (k - 250) * 0.4);
      if (k <= 450) return Math.round(55 + (k - 350) * 0.3);
      return 95;
    },
  },
  {
    id: "hy_spread",
    name: "HY Credit Spread (OAS)",
    series: "BAMLH0A0HYM2",
    unit: "bps",
    type: "level",
    weight: 0.10,
    displayTransform: (v) => Math.round(v * 100),
    scoring: (vPct) => {
      const bps = vPct * 100;
      if (bps <= 400) return Math.max(0, Math.round(20 - (400 - bps) / 20));
      if (bps <= 600) return Math.round(20 + (bps - 400) * 0.2);
      if (bps <= 800) return Math.round(60 + (bps - 600) * 0.15);
      return 95;
    },
  },
  {
    id: "gdp",
    name: "Real GDP (QoQ annualized)",
    series: "GDPC1",
    unit: "%",
    type: "computed_qoq",
    weight: 0.10,
    computeSeries: computeGDPQoQ,
    scoring: (v) => {
      if (v >= 2.5) return 5;
      if (v >= 1.5) return Math.round(5 + (2.5 - v) * 25);
      if (v >= 0) return Math.round(30 + (1.5 - v) * 23);
      if (v >= -2) return Math.round(65 + (-v) * 10);
      return 95;
    },
  },
  {
    id: "sentiment",
    name: "UMich Consumer Sentiment",
    series: "UMCSENT",
    unit: "",
    type: "level-inv",
    weight: 0.05,
    scoring: (v) => {
      if (v >= 80) return 5;
      if (v >= 70) return Math.round(5 + (80 - v) * 2.5);
      if (v >= 60) return Math.round(30 + (70 - v) * 3);
      if (v >= 50) return Math.round(60 + (60 - v) * 2.5);
      return 95;
    },
  },
];

const ALTERNATE_CURVE = {
  ...INDICATORS[0],
  name: "Yield Curve (10Y – 2Y)",
  series: "T10Y2Y",
};

const SUPPLEMENTAL_INDICATORS = [
  { id: "sloos_small", name: "Bank Lending Standards (Small Firms)", series: "DRTSCIS", unit: "%" },
  { id: "sloos_large", name: "Bank Lending Standards (Large & Middle-Market Firms)", series: "DRTSCILM", unit: "%" },
];

export function indicatorsForCurve(series) {
  return series === ALTERNATE_CURVE.series ? [ALTERNATE_CURVE, ...INDICATORS.slice(1)] : INDICATORS;
}

// ---------- Series computations (all return [{ d, v }] arrays) ----------

export function computeSahmSeries(series) {
  if (!series || series.length < 15) return [];
  const byMonth = new Map(series.map(({ d, v }) => [monthNumber(d), v]));
  const averages = new Map();
  const out = [];
  const firstMonth = monthNumber(series[0].d);
  for (const { d, v } of series) {
    const month = monthNumber(d);
    const average = (v + byMonth.get(month - 1) + byMonth.get(month - 2)) / 3;
    if (!Number.isFinite(average)) continue;
    averages.set(month, average);
    if (month < firstMonth + 14) continue;
    let minimum = Infinity;
    for (let prior = month - 12; prior < month; prior++) {
      minimum = Math.min(minimum, averages.get(prior) ?? Infinity);
    }
    if (Number.isFinite(minimum)) out.push({ d, v: Math.round((average - minimum) * 100) / 100 });
  }
  return out;
}

function monthNumber(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
}

export function computePermitsGrowthSeries(series) {
  const byMonth = new Map(series.map(({ d, v }) => [monthNumber(d), v]));
  const out = [];
  for (const { d } of series) {
    const month = monthNumber(d);
    const recent = byMonth.get(month) + byMonth.get(month - 1) + byMonth.get(month - 2);
    const yearAgo = byMonth.get(month - 12) + byMonth.get(month - 13) + byMonth.get(month - 14);
    if (Number.isFinite(recent) && yearAgo > 0) out.push({ d, v: (recent / yearAgo - 1) * 100 });
  }
  return out;
}

export function computeThreeMonthChangeSeries(series) {
  if (!series || series.length < 4) return [];
  const byMonth = new Map(series.map(({ d, v }) => [monthNumber(d), v]));
  const out = [];
  for (const { d, v } of series) {
    const prior = byMonth.get(monthNumber(d) - 3);
    if (prior !== undefined) out.push({ d, v: v - prior });
  }
  return out;
}

export function computeClaimsMA4Series(series) {
  if (!series || series.length < 4) return [];
  const out = [];
  for (let i = 3; i < series.length; i++) {
    const avg = (series[i].v + series[i - 1].v + series[i - 2].v + series[i - 3].v) / 4;
    out.push({ d: series[i].d, v: avg });
  }
  return out;
}

export function computeGDPQoQ(series) {
  if (!series || series.length < 2) return [];
  const out = [];
  for (let i = 1; i < series.length; i++) {
    const qoqRaw = (series[i].v / series[i - 1].v) - 1;
    out.push({ d: series[i].d, v: qoqRaw * 4 * 100 });
  }
  return out;
}

// ---------- NBER recession dates & label snapping ----------
export const NBER_RECESSIONS = [
  ["1969-12-01", "1970-11-01"],
  ["1973-11-01", "1975-03-01"],
  ["1980-01-01", "1980-07-01"],
  ["1981-07-01", "1982-11-01"],
  ["1990-07-01", "1991-03-01"],
  ["2001-03-01", "2001-11-01"],
  ["2007-12-01", "2009-06-01"],
  ["2020-02-01", "2020-04-01"],
];

export function resolveBandBounds(labels, start, end) {
  if (!labels || !labels.length) return null;
  const first = labels[0];
  const last = labels[labels.length - 1];
  if (end < first || start > last) return null;
  let xMin = null;
  let xMax = null;
  for (let i = 0; i < labels.length; i++) {
    if (xMin === null && labels[i] >= start) xMin = labels[i];
    if (labels[i] <= end) xMax = labels[i];
  }
  if (xMin === null || xMax === null || xMin > xMax) return null;
  return { xMin, xMax };
}

function buildRecessionAnnotations(labels) {
  const annotations = {};
  NBER_RECESSIONS.forEach(([start, end], i) => {
    const bounds = resolveBandBounds(labels, start, end);
    if (bounds) {
      annotations["rec" + i] = {
        type: "box",
        xMin: bounds.xMin,
        xMax: bounds.xMax,
        backgroundColor: "rgba(239, 68, 68, 0.14)",
        borderColor: "rgba(239, 68, 68, 0.35)",
        borderWidth: 1,
      };
    }
  });
  return annotations;
}

// ---------- Composite scoring ----------

function deriveSeries(ind, data) {
  const raw = data[ind.series] ?? [];
  return ind.computeSeries ? ind.computeSeries(raw) : raw;
}

function riskScore(ind, value) {
  return Math.round(Math.max(0, Math.min(100, ind.scoring(value))));
}

function compositeScore(indicators, weights, getScore) {
  let weightedSum = 0;
  let availableWeight = 0;
  let enabledWeight = 0;
  for (const ind of indicators) {
    const weight = weights[ind.id] ?? ind.weight;
    if (weight <= 0) continue;
    enabledWeight += weight;
    const score = getScore(ind);
    if (score == null) continue;
    availableWeight += weight;
    weightedSum += score * weight;
  }
  return {
    score: availableWeight > 0 ? Math.round(weightedSum / availableWeight) : null,
    coverage: enabledWeight > 0 ? availableWeight / enabledWeight : 0,
  };
}

export function computeCompositeHistory(months, weights, indicators = INDICATORS) {
  const history = [];
  for (const [date, data] of Object.entries(months).sort(([a], [b]) => a.localeCompare(b))) {
    const { score, coverage } = compositeScore(indicators, weights, ind => {
      const latest = deriveSeries(ind, data).at(-1);
      return latest ? riskScore(ind, latest.v) : null;
    });
    if (coverage >= 0.5) history.push({ d: date.slice(0, 7), v: score, coverage });
  }
  return history;
}

// ---------- App state & browser runtime ----------
const WEIGHTS_KEY = "econ_dash_weights_v1";
const THEME_KEY = "econ_dash_theme_v1";
const SNAPSHOT_URL = "./data/fred-snapshot.json";
const HISTORY_URL = "./data/alfred-history.json";
const FRED_BASE = "https://fred.stlouisfed.org/graph/fredgraph.csv";
const SERIES_IDS = [...new Set([...INDICATORS, ALTERNATE_CURVE, ...SUPPLEMENTAL_INDICATORS].map(i => i.series))];

const state = {
  data: {},
  latest: {},
  errors: {},
  selected: "yield_curve",
  curve: INDICATORS[0].series,
  history: {},
  snapshotDate: null,
  weights: {},
};

const sparkCharts = {};
let mainChartInstance = null;
let compositeChartInstance = null;

function loadWeights() {
  const defaults = Object.fromEntries(INDICATORS.map(i => [i.id, i.weight]));
  if (typeof localStorage === "undefined") return defaults;
  try {
    const saved = JSON.parse(localStorage.getItem(WEIGHTS_KEY) || "null");
    if (!saved) return defaults;
    if (!("permits" in saved)) {
      const oldDefaults = { ...defaults, unrate_3mo: 0.10 };
      const customized = INDICATORS.some(ind =>
        Number.isFinite(saved[ind.id]) && Math.abs(saved[ind.id] - oldDefaults[ind.id]) > 1e-6
      );
      if (!customized) return defaults;
      defaults.permits = 0;
    }
    const merged = { ...defaults };
    for (const ind of INDICATORS) {
      if (typeof saved[ind.id] === "number" && saved[ind.id] >= 0) merged[ind.id] = saved[ind.id];
    }
    return merged;
  } catch {
    return defaults;
  }
}

function saveWeights() {
  try { localStorage.setItem(WEIGHTS_KEY, JSON.stringify(state.weights)); } catch { /* ignore */ }
}

function isUsingDefaultWeights() {
  return INDICATORS.every(ind => Math.abs((state.weights[ind.id] ?? ind.weight) - ind.weight) < 1e-6);
}

function applyTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", t);
  try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
  const btn = document.getElementById("themeToggleBtn");
  if (btn) btn.textContent = t === "dark" ? "☀" : "☾";
}

function statusFromScore(s) {
  if (s < 25) return { label: "Expansion", color: "green", regime: "Expansion" };
  if (s < 50) return { label: "Late cycle", color: "yellow", regime: "Late cycle" };
  if (s < 75) return { label: "Slowdown", color: "orange", regime: "Slowdown" };
  return { label: "Recession risk high", color: "red", regime: "Recession risk high" };
}

function compositeVerdict(score) {
  if (score < 25) return { label: "Expansion — economy growing", color: "green" };
  if (score < 50) return { label: "Late cycle — monitor closely", color: "yellow" };
  if (score < 75) return { label: "Slowdown — multiple warning signs", color: "orange" };
  return { label: "Recession risk high", color: "red" };
}

function processIndicator(ind) {
  const derived = deriveSeries(ind, state.data);
  const latest = derived.at(-1);
  if (!latest) return null;
  const value = latest.v;
  const display = ind.displayTransform ? ind.displayTransform(value) : value;
  const scoreVal = ind.scoring ? riskScore(ind, value) : null;

  return {
    value,
    display,
    date: latest.d,
    score: scoreVal,
    status: ind.scoring ? statusFromScore(scoreVal) : { color: "blue" },
    derived,
  };
}

function formatValue(ind, v) {
  if (typeof v !== "number" || Number.isNaN(v)) return "—";
  switch (ind.id) {
    case "yield_curve":
    case "unrate_3mo":
      return (v >= 0 ? "+" : "") + v.toFixed(2) + " pp";
    case "gdp":
      return v.toFixed(1) + "%";
    case "permits":
    case "sloos_small":
    case "sloos_large":
      return (v > 0 ? "+" : "") + v.toFixed(1) + "%";
    case "claims":
      return Math.round(v) + "k";
    case "hy_spread":
      return Math.round(v) + " bps";
    case "sahm":
      return v.toFixed(2);
    case "cfnai":
      return (v >= 0 ? "+" : "") + v.toFixed(2);
    case "sentiment":
      return v.toFixed(1);
    default:
      return v.toFixed(2) + (ind.unit ? " " + ind.unit : "");
  }
}

function trendArrow(ind, derived) {
  if (!derived || derived.length < 6) return "·";
  const cur = derived.slice(-3).reduce((a, b) => a + b.v, 0) / 3;
  const prev = derived.slice(-6, -3).reduce((a, b) => a + b.v, 0) / 3;
  if (Math.abs(cur - prev) < 0.001) return "→";
  return cur > prev ? "↑" : "↓";
}

function trendDirection(ind, derived) {
  if (!derived || derived.length < 6) return "flat";
  const cur = derived.slice(-3).reduce((a, b) => a + b.v, 0) / 3;
  const prev = derived.slice(-6, -3).reduce((a, b) => a + b.v, 0) / 3;
  if (Math.abs(cur - prev) < 0.001) return "flat";
  const rising = cur > prev;
  if (ind.type === "level-inv" || ind.type === "level-inv-zero" || ind.id === "yield_curve") {
    return rising ? "down" : "up";
  }
  return rising ? "up" : "down";
}

function render() {
  renderIndicators();
  renderComposite();
  renderCompositeChart();
  renderDetailChart();

  const dateEl = document.getElementById("lastUpdated");
  if (state.snapshotDate) {
    const dt = new Date(state.snapshotDate);
    dateEl.textContent = Number.isNaN(dt.getTime())
      ? state.snapshotDate
      : dt.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  } else if (Object.keys(state.data).length > 0) {
    dateEl.textContent = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  } else {
    dateEl.textContent = "Unavailable";
  }
}

function renderIndicators() {
  for (const id of Object.keys(sparkCharts)) {
    try { sparkCharts[id].destroy(); } catch { /* ignore */ }
    delete sparkCharts[id];
  }
  state.latest = {};
  renderIndicatorGrid("indicatorsGrid", indicatorsForCurve(state.curve));
  renderIndicatorGrid("supplementalGrid", SUPPLEMENTAL_INDICATORS);
}

function renderIndicatorGrid(gridId, indicators) {
  const grid = document.getElementById(gridId);
  grid.innerHTML = "";

  for (const ind of indicators) {
    const result = processIndicator(ind);
    if (!result) {
      grid.appendChild(buildErrorCard(ind));
      continue;
    }
    state.latest[ind.id] = result;
    const scored = result.score !== null;
    const weightLabel = scored ? ` &middot; Wt ${Math.round((state.weights[ind.id] ?? ind.weight) * 100)}%` : "";

    const card = document.createElement("div");
    card.className = "indicator-card" + (state.selected === ind.id ? " selected" : "");
    card.dataset.id = ind.id;
    card.innerHTML = `
      <div class="indicator-header">
        <div class="indicator-name">${ind.name}</div>
        ${scored ? `<div class="indicator-status ${result.status.color}"></div>` : ""}
      </div>
      <div class="indicator-value">
        ${formatValue(ind, result.display)}
        <span class="indicator-trend ${trendDirection(ind, result.derived)}">${trendArrow(ind, result.derived)}</span>
      </div>
      <div class="indicator-meta">
        <span>${result.date}${weightLabel}</span>
        ${scored ? `<span>Risk: <strong>${result.score}/100</strong></span>` : "<span>Quarterly</span>"}
      </div>
      <div class="sparkline-wrap"><canvas id="spark-${ind.id}"></canvas></div>
    `;
    card.addEventListener("click", () => {
      state.selected = ind.id;
      render();
    });
    grid.appendChild(card);

    requestAnimationFrame(() => drawSparkline(ind, result));
  }
}

function buildErrorCard(ind) {
  const card = document.createElement("div");
  card.className = "indicator-card indicator-error" + (state.selected === ind.id ? " selected" : "");
  const errMsg = state.errors[ind.series] || "Unavailable";
  card.innerHTML = `
    <div class="indicator-header">
      <div class="indicator-name">${ind.name}</div>
      <div class="indicator-status red"></div>
    </div>
    <div class="indicator-value error-val">Error</div>
    <div class="indicator-meta"><span>Series: ${ind.series}</span><span>Unavailable</span></div>
    <div class="indicator-error-sub" title="${errMsg}">${errMsg}</div>
  `;
  return card;
}

function drawSparkline(ind, result) {
  const canvas = document.getElementById("spark-" + ind.id);
  if (!canvas || typeof Chart === "undefined") return;
  const data = result.derived.slice(-90);
  if (data.length < 2) return;

  const color = indicatorColor(result.status.color);

  sparkCharts[ind.id] = new Chart(canvas, {
    type: "line",
    data: {
      labels: data.map(p => p.d),
      datasets: [{
        data: data.map(p => (ind.displayTransform ? ind.displayTransform(p.v) : p.v)),
        borderColor: color,
        backgroundColor: color + "24",
        borderWidth: 1.75,
        pointRadius: 0,
        tension: 0.25,
        fill: true,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: { x: { display: false }, y: { display: false } },
      animation: false,
    },
  });
}

function renderComposite() {
  const indicators = indicatorsForCurve(state.curve);
  const { score: composite } = compositeScore(indicators, state.weights, ind => state.latest[ind.id]?.score);
  let worst = null;
  let greenCount = 0;
  let warnCount = 0;
  let redCount = 0;

  for (const ind of indicators) {
    const r = state.latest[ind.id];
    const w = state.weights[ind.id] ?? ind.weight;
    if (!r || w <= 0) continue;
    if (!worst || r.score > worst.result.score) worst = { ind, result: r };
    if (r.score < 25) greenCount++;
    else if (r.score < 75) warnCount++;
    else redCount++;
  }

  const scoreEl = document.getElementById("compositeScore");
  const fillEl = document.getElementById("compositeFill");
  const verdictEl = document.getElementById("compositeVerdict");
  const nowCastEl = document.getElementById("nowCast");
  const nowCastSub = document.getElementById("nowCastSub");
  const regSum = document.getElementById("regimeSummary");
  const wBadge = document.getElementById("weightsBadge");

  if (wBadge) wBadge.textContent = isUsingDefaultWeights() ? "Default Weights" : "Custom Weights";

  if (composite === null) {
    scoreEl.textContent = "—";
    scoreEl.className = "composite-score";
    fillEl.style.left = "0%";
    verdictEl.textContent = "Data unavailable";
    verdictEl.style.color = "var(--red)";
    nowCastEl.textContent = "Unavailable";
    nowCastSub.textContent = "Indicator data failed to load";
    regSum.innerHTML = "";
    return;
  }

  const v = compositeVerdict(composite);
  scoreEl.textContent = composite;
  scoreEl.className = "composite-score " + v.color;
  fillEl.style.left = composite + "%";
  verdictEl.textContent = v.label;
  verdictEl.style.color = `var(--${v.color})`;

  if (worst) {
    const { ind, result } = worst;
    nowCastEl.textContent = result.status.regime;
    nowCastEl.style.color = `var(--${result.status.color})`;
    nowCastSub.textContent = `Highest risk: ${ind.name} (${formatValue(ind, result.display)} → ${result.score}/100)`;
  }

  regSum.innerHTML = `
    <span><strong style="color:var(--green)">${greenCount}</strong> healthy</span>
    <span><strong style="color:var(--yellow)">${warnCount}</strong> watch/caution</span>
    <span><strong style="color:var(--red)">${redCount}</strong> elevated risk</span>
  `;
}

function getCssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function indicatorColor(status) {
  return getCssVar(`--${status}`) || "#3b82f6";
}

function renderCompositeChart() {
  const canvas = document.getElementById("compositeChart");
  if (!canvas || typeof Chart === "undefined") return;
  const full = computeCompositeHistory(state.history, state.weights, indicatorsForCurve(state.curve));
  if (compositeChartInstance) {
    compositeChartInstance.destroy();
    compositeChartInstance = null;
  }
  const note = document.getElementById("compositeHistoryNote");
  canvas.parentElement.hidden = full.length === 0;
  note.textContent = full.length ? "ALFRED month-end vintages with NBER recession shading. Hover to see available weight."
    : Object.keys(state.history).length ? "No month meets the minimum data coverage for these weights."
    : "Historical vintages are unavailable.";
  if (!full.length) return;

  const range = document.getElementById("compositeRange")?.value || "1825";
  const cutoffYm = range === "all" ? "" : new Date(Date.now() - Number(range) * 86400000).toISOString().slice(0, 7);
  const filtered = range === "all" ? full : full.filter(p => p.d >= cutoffYm);
  const labels = filtered.map(p => p.d);
  const values = filtered.map(p => p.v);

  // Recession annotations snapped to YYYY-MM labels
  const recAnns = {};
  NBER_RECESSIONS.forEach(([s, e], idx) => {
    const b = resolveBandBounds(labels, s.slice(0, 7), e.slice(0, 7));
    if (b) {
      recAnns["rec" + idx] = {
        type: "box", xMin: b.xMin, xMax: b.xMax,
        backgroundColor: "rgba(239, 68, 68, 0.14)", borderColor: "rgba(239, 68, 68, 0.35)", borderWidth: 1,
      };
    }
  });

  recAnns.watchLine = { type: "line", yMin: 25, yMax: 25, borderColor: "rgba(245, 158, 11, 0.4)", borderDash: [4, 4], borderWidth: 1 };
  recAnns.cautionLine = { type: "line", yMin: 50, yMax: 50, borderColor: "rgba(249, 115, 22, 0.5)", borderDash: [4, 4], borderWidth: 1 };
  recAnns.dangerLine = { type: "line", yMin: 75, yMax: 75, borderColor: "rgba(239, 68, 68, 0.55)", borderDash: [4, 4], borderWidth: 1 };

  const blue = getCssVar("--blue") || "#3b82f6";
  const tick = getCssVar("--tick") || "#94a3b8";
  const grid = getCssVar("--grid-line") || "rgba(148,163,184,0.14)";

  compositeChartInstance = new Chart(canvas.getContext("2d"), {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: "Composite Recession Risk",
        data: values,
        borderColor: blue,
        backgroundColor: "rgba(59, 130, 246, 0.16)",
        borderWidth: 2.2,
        pointRadius: 0,
        tension: 0.25,
        fill: true,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          padding: 10,
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.y;
              return [
                `Composite risk: ${v}/100 (${statusFromScore(v).regime})`,
                `Available weight: ${Math.round(filtered[ctx.dataIndex].coverage * 100)}%`,
              ];
            },
          },
        },
        annotation: { annotations: recAnns },
      },
      scales: {
        x: { ticks: { color: tick, maxTicksLimit: 12 }, grid: { color: grid } },
        y: { min: 0, max: 100, ticks: { color: tick, stepSize: 25 }, grid: { color: grid } },
      },
    },
  });
}

function renderDetailChart() {
  const chartWrap = document.getElementById("mainChart")?.parentElement;
  const canvas = document.getElementById("mainChart");
  if (!canvas || !chartWrap) return;
  let overlay = document.getElementById("chartErrorOverlay");

  const ind = [...indicatorsForCurve(state.curve), ...SUPPLEMENTAL_INDICATORS].find(i => i.id === state.selected);
  if (!ind) return;

  document.getElementById("chartTitle").textContent = ind.name + " — historical";
  const result = state.latest[ind.id];
  document.getElementById("chartSub").textContent = ind.scoring
    ? `FRED series ${ind.series} · Current risk score ${result?.score ?? "—"}/100`
    : `FRED series ${ind.series} · Net percentage of banks tightening standards`;
  const series = result?.derived || [];

  if (!result || !series.length) {
    if (mainChartInstance) { mainChartInstance.destroy(); mainChartInstance = null; }
    canvas.style.display = "none";
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "chartErrorOverlay";
      overlay.className = "chart-error-overlay";
      chartWrap.appendChild(overlay);
    }
    const errMsg = state.errors[ind.series] || "No data available";
    overlay.style.display = "flex";
    overlay.innerHTML = `<div class="chart-error-content"><div class="chart-error-icon">⚠</div><div class="chart-error-title">Chart unavailable for ${ind.name}</div><div class="chart-error-sub">FRED series <code>${ind.series}</code> (${errMsg})</div></div>`;
    return;
  }

  canvas.style.display = "block";
  if (overlay) overlay.style.display = "none";

  const range = parseInt(document.getElementById("chartRange")?.value || "1825", 10) || 1825;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - range);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const filtered = series.filter(p => p.d >= cutoffStr);
  const labels = filtered.map(p => p.d);
  const values = filtered.map(p => (ind.displayTransform ? ind.displayTransform(p.v) : p.v));

  const color = indicatorColor(result.status.color);
  const annotations = buildRecessionAnnotations(labels);

  if (ind.thresholdLine) {
    annotations.threshold = {
      type: "line",
      yMin: ind.thresholdLine.value,
      yMax: ind.thresholdLine.value,
      borderColor: "rgba(239, 68, 68, 0.7)",
      borderDash: [5, 4],
      borderWidth: 1.5,
      label: {
        display: true,
        content: ind.thresholdLine.label,
        position: "end",
        backgroundColor: "rgba(15,23,42,0.8)",
        color: "#fff",
        font: { size: 11 },
      },
    };
  }

  if (mainChartInstance) mainChartInstance.destroy();
  const tick = getCssVar("--tick") || "#94a3b8";
  const grid = getCssVar("--grid-line") || "rgba(148,163,184,0.14)";

  mainChartInstance = new Chart(canvas.getContext("2d"), {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: ind.name,
        data: values,
        borderColor: color,
        backgroundColor: color + "28",
        borderWidth: 2,
        pointRadius: 0,
        tension: 0.2,
        fill: true,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#0f172a",
          padding: 10,
          callbacks: {
            label: (ctx) => `${ind.name}: ${formatValue(ind, ctx.parsed.y)}`,
          },
        },
        annotation: { annotations },
      },
      scales: {
        x: { ticks: { color: tick, maxTicksLimit: 12 }, grid: { color: grid } },
        y: { ticks: { color: tick }, grid: { color: grid } },
      },
    },
  });
}

function renderTuner() {
  const grid = document.getElementById("tunerGrid");
  if (!grid) return;
  const indicators = indicatorsForCurve(state.curve);
  const total = indicators.reduce((acc, i) => acc + (state.weights[i.id] ?? i.weight), 0);
  const sumBadge = document.getElementById("weightSumBadge");
  if (sumBadge) sumBadge.textContent = `Sum: ${Math.round(total * 100)}% (auto-normalized)`;

  grid.innerHTML = indicators.map(ind => {
    const pct = Math.round((state.weights[ind.id] ?? ind.weight) * 100);
    return `
      <div class="tuner-item">
        <div class="tuner-item-head">
          <span>${ind.name}</span>
          <span id="wVal-${ind.id}">${pct}%</span>
        </div>
        <input type="range" min="0" max="50" step="5" value="${pct}" data-ind="${ind.id}" />
      </div>
    `;
  }).join("");

  grid.querySelectorAll('input[type="range"]').forEach(inp => {
    inp.addEventListener("input", (e) => {
      const id = e.target.dataset.ind;
      const val = Number(e.target.value) / 100;
      state.weights[id] = val;
      saveWeights();
      const lbl = document.getElementById(`wVal-${id}`);
      if (lbl) lbl.textContent = `${e.target.value}%`;
      const sum = indicators.reduce((acc, i) => acc + (state.weights[i.id] ?? i.weight), 0);
      if (sumBadge) sumBadge.textContent = `Sum: ${Math.round(sum * 100)}% (auto-normalized)`;
      renderIndicators();
      renderComposite();
      renderCompositeChart();
    });
  });
}

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < 2) continue;
    const v = cols[1].trim();
    if (v === "." || v === "" || v === "NA") continue;
    const num = parseFloat(v);
    if (!Number.isNaN(num)) out.push({ d: cols[0].trim(), v: num });
  }
  return out;
}

async function fetchLiveFRED(seriesId) {
  const res = await fetch(`${FRED_BASE}?id=${seriesId}`, { mode: "cors", cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.startsWith("<!")) throw new Error("HTML instead of CSV");
  const parsed = parseCSV(text);
  if (!parsed.length) throw new Error("Empty CSV");
  return parsed;
}

async function loadAll({ tryLive = false } = {}) {
  const status = document.getElementById("dataStatus");
  const refreshBtn = document.getElementById("refreshBtn");
  const errorBanner = document.getElementById("errorBanner");

  if (refreshBtn) refreshBtn.disabled = true;
  status.className = "data-status loading";
  if (errorBanner) errorBanner.style.display = "none";

  state.errors = {};
  let loadedSnapshot = false;
  const archive = fetch(HISTORY_URL, { cache: "no-cache" })
    .then(res => res.ok ? res.json() : null)
    .catch(() => null);

  // 1. Load static GitHub Actions snapshot (zero CORS issues)
  try {
    const res = await fetch(SNAPSHOT_URL, { cache: "no-cache" });
    if (!res.ok) throw new Error(`Snapshot HTTP ${res.status}`);
    const snap = await res.json();
    if (snap && snap.series) {
      state.data = snap.series;
      state.snapshotDate = snap.updated_at || null;
      loadedSnapshot = true;
    }
  } catch (err) {
    state.errors._snapshot = err.message;
  }

  // 2. Optionally attempt live FRED refresh when requested or if snapshot missing
  let liveSuccessCount = 0;
  if (tryLive || !loadedSnapshot) {
    const results = await Promise.allSettled(SERIES_IDS.map(id => fetchLiveFRED(id)));
    results.forEach((r, idx) => {
      const sid = SERIES_IDS[idx];
      if (r.status === "fulfilled" && r.value.length > 0) {
        state.data[sid] = r.value;
        liveSuccessCount++;
      } else if (!loadedSnapshot) {
        state.errors[sid] = r.reason?.message || "CORS / network error";
      }
    });
    if (liveSuccessCount === SERIES_IDS.length) {
      state.snapshotDate = new Date().toISOString();
    }
  }

  if (liveSuccessCount === SERIES_IDS.length) {
    status.className = "data-status live";
  } else if (loadedSnapshot) {
    status.className = "data-status ok";
    if (tryLive && errorBanner) {
      errorBanner.style.display = "flex";
      errorBanner.innerHTML = `
        <div class="error-banner-icon">ℹ</div>
        <div class="error-banner-body">
          <div class="error-banner-title" style="color:var(--blue)">Showing latest daily FRED snapshot</div>
          <div class="error-banner-desc">Direct browser requests to <code>fred.stlouisfed.org</code> were blocked by CORS/network limits. Data shown is from the automated GitHub Actions FRED snapshot (${state.snapshotDate || "recent"}).</div>
        </div>
        <button id="bannerDismissBtn" class="btn-secondary btn-sm">Dismiss</button>`;
      document.getElementById("bannerDismissBtn")?.addEventListener("click", () => {
        errorBanner.style.display = "none";
      });
    }
  } else {
    status.className = "data-status error";
    if (errorBanner) {
      errorBanner.style.display = "flex";
      errorBanner.innerHTML = `
        <div class="error-banner-icon">⚠</div>
        <div class="error-banner-body">
          <div class="error-banner-title">Unable to load FRED data</div>
          <div class="error-banner-desc">Neither <code>data/fred-snapshot.json</code> nor live FRED CSV endpoints could be loaded.</div>
        </div>
        <button id="bannerRetryBtn" class="btn-retry">Retry</button>`;
      document.getElementById("bannerRetryBtn")?.addEventListener("click", () => loadAll({ tryLive: true }));
    }
  }

  state.history = (await archive)?.months ?? state.history;
  if (refreshBtn) refreshBtn.disabled = false;
  render();
}

function boot() {
  if (typeof document === "undefined") return;

  state.weights = loadWeights();
  const savedTheme = (() => {
    try { return localStorage.getItem(THEME_KEY) || "dark"; } catch { return "dark"; }
  })();
  applyTheme(savedTheme);
  renderTuner();

  document.getElementById("themeToggleBtn")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    applyTheme(next);
    render();
  });

  document.getElementById("tunerToggleBtn")?.addEventListener("click", () => {
    const panel = document.getElementById("tunerPanel");
    if (panel) panel.hidden = !panel.hidden;
  });

  document.getElementById("btnResetWeights")?.addEventListener("click", () => {
    state.weights = Object.fromEntries(INDICATORS.map(i => [i.id, i.weight]));
    saveWeights();
    renderTuner();
    render();
  });

  document.getElementById("btnEqualWeights")?.addEventListener("click", () => {
    const eq = 1 / INDICATORS.length;
    state.weights = Object.fromEntries(INDICATORS.map(i => [i.id, eq]));
    saveWeights();
    renderTuner();
    render();
  });

  document.getElementById("refreshBtn")?.addEventListener("click", () => loadAll({ tryLive: true }));
  document.getElementById("curveSeries")?.addEventListener("change", event => {
    state.curve = event.target.value;
    renderTuner();
    render();
  });
  document.getElementById("chartRange")?.addEventListener("change", renderDetailChart);
  document.getElementById("compositeRange")?.addEventListener("change", renderCompositeChart);

  loadAll({ tryLive: false });
}

boot();
