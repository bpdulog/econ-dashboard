/* =============================================================
   US Recession Risk Dashboard
   Data: FRED public CSV endpoints
   ============================================================= */

// ---------- Indicator definitions ----------
// type:
//   "spread"   -> value is a difference; 0 = neutral, negative = bad
//   "level"    -> absolute value; higher = more risk (e.g. jobless claims)
//   "level-inv"-> absolute value; LOWER = more risk (e.g. PMI, sentiment, GDP)
//   "yoy"      -> value is a year-over-year change
// FRED series notes: T10Y2Y comes as decimal *100 already in FRED? Actually it's already in percent.
//   DGS10, DGS2 in percent. UNRATE in percent. ICSA in thousands.
//   NAPM (ISM PMI) is index, 50 = neutral. GDPC1 is QoQ annualized in percent.
//   BAMLH0A0HYM2 (HY OAS) in percent. UMCSENT is index. PAYEMS in thousands.

const INDICATORS = [
  {
    id: "yield_curve",
    name: "Yield Curve (10Y – 2Y)",
    series: "T10Y2Y",          // already a spread in percent
    unit: "%",
    type: "spread",
    weight: 0.20,
    scoring: (v) => {
      // >0.5 = strong expansion; 0 to 0.5 = caution; <0 = danger
      if (v > 0.5) return Math.max(0, Math.round((0.5 - v) * 20 + 10));
      if (v > 0)   return Math.round(25 + (0.5 - v) * 70);
      if (v > -0.5) return Math.round(60 + (-v) * 50);
      return 85;
    },
  },
  {
    id: "sahm",
    name: "Sahm Rule",
    series: "UNRATE",          // we'll compute from UNRATE
    unit: "",
    type: "computed",
    weight: 0.20,
    compute: computeSahm,
    scoring: (v) => {
      if (v < 0.2) return Math.max(0, Math.round(v * 125));
      if (v < 0.5) return Math.round(25 + (v - 0.2) * 150);
      return 95;                // triggered
    },
  },
  {
    id: "unrate_3mo",
    name: "Unemployment, 3-mo change",
    series: "UNRATE",
    unit: "pp",
    type: "computed_3mo",
    weight: 0.10,
    scoring: (v) => {
      if (v <= 0)    return 5;
      if (v <= 0.2)  return Math.round(5 + v * 175);
      if (v <= 0.3)  return Math.round(40 + (v - 0.2) * 350);
      return Math.min(95, Math.round(75 + (v - 0.3) * 200));
    },
  },
  {
    id: "cfnai",
    name: "Chicago Fed Nat'l Activity (CFNAI)",
    series: "CFNAI",           // 0 = trend, <-0.7 = recession risk
    unit: "",
    type: "level-inv-zero",
    weight: 0.15,
    scoring: (v) => {
      if (v >= 0.5) return 5;
      if (v >= 0)   return Math.round(20 - v * 30);
      if (v >= -0.35) return Math.round(20 + (-v) * 100);
      if (v >= -0.7)  return Math.round(55 + (-v - 0.35) * 130);
      return 95;
    },
  },
  {
    id: "claims",
    name: "Initial Jobless Claims (4-wk MA)",
    series: "ICSA",
    unit: "k",
    type: "level",
    weight: 0.10,
    compute: (series) => ma(series, 4),
    displayTransform: (v) => v / 1000,  // raw count → thousands
    scoring: (vRaw) => {
      // ICSA values are raw counts (e.g., 207000 = 207k)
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
    displayTransform: (v) => Math.round(v * 100),  // percent → basis points
    scoring: (vPct) => {
      // vPct is already in percent (e.g., 2.65 = 2.65% = 265 bps)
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
    compute: computeGDPQoQ,
    scoring: (v) => {
      // v is already QoQ annualized in percent
      if (v >= 2.5) return 5;
      if (v >= 1.5) return Math.round(5 + (2.5 - v) * 25);
      if (v >= 0)   return Math.round(30 + (1.5 - v) * 23);
      if (v >= -2)  return Math.round(65 + (-v) * 10);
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

// ---------- Utility scoring helpers ----------
function score(low, high, pivot, value, higherIsWorse) {
  // linear interpolation between low and high
  const range = higherIsWorse ? (value - pivot) : (pivot - value);
  const scale = higherIsWorse ? 1 : 1;
  const t = Math.max(0, Math.min(1, range));
  return Math.round(low + (high - low) * t);
}

function ma(series, window) {
  if (series.length < window) return null;
  const slice = series.slice(-window);
  return slice.reduce((a, b) => a + b.v, 0) / window;
}

function computeSahm(series) {
  // Sahm Rule: 3-month MA of UNRATE minus minimum 12-month MA of UNRATE
  // The official Sahm rule uses the 3-month MA minus the trailing 12-month LOW of the 3-month MA.
  // We'll approximate: 3-mo MA minus min of 12 trailing months of 3-mo MA.
  if (series.length < 12) return null;
  const m3 = [];
  for (let i = 2; i < series.length; i++) {
    m3.push({ d: series[i].d, v: (series[i].v + series[i-1].v + series[i-2].v) / 3 });
  }
  const last3 = m3[m3.length - 1].v;
  const trailing = m3.slice(-13);  // ~12 months
  const min12 = Math.min(...trailing.map(p => p.v));
  return last3 - min12;
}

function threeMonthChange(series) {
  // 3-month change in level (using 3 observations apart)
  if (series.length < 4) return null;
  const last = series[series.length - 1].v;
  const threeBack = series[series.length - 4].v;
  return last - threeBack;
}

function computeGDPQoQ(series) {
  // GDPC1 is a level (billions of chained 2017 dollars) at quarterly frequency.
  // We need QoQ annualized percent change. Annualize: ((Q/Q4 - 1) * 4) * 100
  if (series.length < 2) return null;
  const out = [];
  for (let i = 1; i < series.length; i++) {
    const qoqRaw = (series[i].v / series[i-1].v) - 1;
    const annualized = qoqRaw * 4 * 100;
    out.push({ d: series[i].d, v: annualized });
  }
  return out;
}

// ---------- FRED data fetch ----------
const FRED_BASE = "https://fred.stlouisfed.org/graph/fredgraph.csv";

async function fetchFRED(seriesId, retries = 2) {
  const url = `${FRED_BASE}?id=${seriesId}`;
  let lastError = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { mode: "cors", cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      const text = await res.text();
      if (text.startsWith("<!")) throw new Error("Received HTML error page instead of CSV");
      const parsed = parseCSV(text);
      if (parsed.length === 0) throw new Error("Received empty CSV dataset");
      return parsed;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, 600 * attempt));
      }
    }
  }
  throw lastError || new Error("Failed to fetch FRED data");
}

function parseCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const header = lines[0].split(",");
  const dateCol = header[0];
  const valCol  = header[1];
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    if (cols.length < 2) continue;
    const v = cols[1].trim();
    if (v === "." || v === "" || v === "NA") continue;
    const num = parseFloat(v);
    if (isNaN(num)) continue;
    out.push({ d: cols[0], v: num });
  }
  return out;
}

// ---------- NBER recession dates (used for shading the chart) ----------
// Source: NBER. Hardcoded for offline reliability.
const NBER_RECESSIONS = [
  ["1969-12-01", "1970-11-01"],
  ["1973-11-01", "1975-03-01"],
  ["1980-01-01", "1980-07-01"],
  ["1981-07-01", "1982-11-01"],
  ["1990-07-01", "1991-03-01"],
  ["2001-03-01", "2001-11-01"],
  ["2007-12-01", "2009-06-01"],
  ["2020-02-01", "2020-04-01"],
];

// ---------- App state ----------
const state = {
  data: {},        // id -> series array
  latest: {},      // id -> { value, display, date, score, status }
  errors: {},      // seriesId -> error message
  selected: "yield_curve",
};

// ---------- Status / verdict mapping ----------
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

// ---------- Indicator processing ----------
function processIndicator(ind) {
  let series = state.data[ind.series];
  if (!series || series.length === 0) {
    return null;
  }

  let derived = series;
  let latest = series[series.length - 1];

  if (ind.compute) {
    const result = ind.compute(series);
    if (result === null || result === undefined) return null;
    if (Array.isArray(result)) {
      derived = result;
      latest = result[result.length - 1];
    } else {
      // single number — return as derived series
      derived = [{ d: series[series.length-1].d, v: result }];
      latest = derived[0];
    }
  } else if (ind.type === "computed_3mo") {
    const delta = threeMonthChange(series);
    if (delta === null) return null;
    latest = { d: series[series.length-1].d, v: delta };
    derived = series; // keep original for sparkline
  }

  // Value used for scoring (always in raw units)
  const value = latest.v;

  // Display value (post-transform for display only)
  let display = value;
  if (ind.displayTransform) display = ind.displayTransform(value);

  const scoreVal = Math.round(Math.max(0, Math.min(100, ind.scoring(value))));
  const status = statusFromScore(scoreVal);

  return {
    value,
    display,
    date: latest.d,
    score: scoreVal,
    status,
    derived,
  };
}

// ---------- Rendering ----------
function render() {
  renderIndicators();
  renderComposite();
  renderChart();
  const dateEl = document.getElementById("lastUpdated");
  if (Object.keys(state.data).length > 0) {
    dateEl.textContent = new Date().toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
  } else {
    dateEl.textContent = "Failed to load live data";
  }
}

function renderIndicators() {
  const grid = document.getElementById("indicatorsGrid");
  grid.innerHTML = "";
  for (const ind of INDICATORS) {
    const result = processIndicator(ind);
    if (!result) {
      grid.appendChild(buildErrorCard(ind));
      continue;
    }
    state.latest[ind.id] = result;

    const card = document.createElement("div");
    card.className = "indicator-card" + (state.selected === ind.id ? " selected" : "");
    card.dataset.id = ind.id;
    card.innerHTML = `
      <div class="indicator-header">
        <div class="indicator-name">${ind.name}</div>
        <div class="indicator-status ${result.status.color}"></div>
      </div>
      <div class="indicator-value">
        ${formatValue(ind, result.display)}
        <span class="indicator-trend ${trendDirection(ind, result.value)}">${trendArrow(ind, result.value)}</span>
      </div>
      <div class="indicator-meta">
        <span>${result.date}</span>
        <span>Risk: ${result.score}/100</span>
      </div>
      <div class="sparkline-wrap"><canvas id="spark-${ind.id}"></canvas></div>
    `;
    card.addEventListener("click", () => {
      state.selected = ind.id;
      render();
    });
    grid.appendChild(card);

    // Render sparkline
    requestAnimationFrame(() => drawSparkline(ind, result));
  }
}

function buildErrorCard(ind) {
  const card = document.createElement("div");
  const isSelected = state.selected === ind.id;
  card.className = "indicator-card indicator-error" + (isSelected ? " selected" : "");
  card.dataset.id = ind.id;
  const errMsg = state.errors[ind.series] || "Fetch failed";
  card.innerHTML = `
    <div class="indicator-header">
      <div class="indicator-name">${ind.name}</div>
      <div class="indicator-status red" title="Data fetch error"></div>
    </div>
    <div class="indicator-value error-val">Error</div>
    <div class="indicator-meta"><span>Series: ${ind.series}</span><span>Unavailable</span></div>
    <div class="indicator-error-sub" title="${errMsg}">${errMsg}</div>
  `;
  card.addEventListener("click", () => {
    state.selected = ind.id;
    render();
  });
  return card;
}

function formatValue(ind, v) {
  if (typeof v !== "number" || isNaN(v)) return "—";
  switch (ind.id) {
    case "yield_curve":
      return (v >= 0 ? "+" : "") + v.toFixed(2) + " pp";
    case "unrate_3mo":
      return (v >= 0 ? "+" : "") + v.toFixed(2) + " pp";
    case "gdp":
      return v.toFixed(1) + "%";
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

function trendArrow(ind, v) {
  const r = state.latest[ind.id];
  if (!r) return "·";
  const series = r.derived && r.derived.length > 4 ? r.derived : state.data[ind.series];
  if (!series || series.length < 4) return "·";
  const cur = series.slice(-3).reduce((a,b)=>a+b.v,0)/3;
  const prev = series.slice(-9, -3).reduce((a,b)=>a+b.v,0)/6;
  if (Math.abs(cur - prev) < 0.001) return "→";
  return cur > prev ? "↑" : "↓";
}

function trendDirection(ind, v) {
  const r = state.latest[ind.id];
  if (!r) return "flat";
  const series = r.derived && r.derived.length > 4 ? r.derived : state.data[ind.series];
  if (!series || series.length < 4) return "flat";
  const cur = series.slice(-3).reduce((a,b)=>a+b.v,0)/3;
  const prev = series.slice(-9, -3).reduce((a,b)=>a+b.v,0)/6;
  if (Math.abs(cur - prev) < 0.001) return "flat";
  const rising = cur > prev;
  // For indicators where higher value = lower risk (level-inv types), rising = good (green)
  if (ind.type === "level-inv" || ind.type === "level-inv-zero") return rising ? "down" : "up";
  // For yield curve (spread), a steepening curve (rising) is good (less risk)
  if (ind.id === "yield_curve") return rising ? "down" : "up";
  // For everything else, rising = more risk
  return rising ? "up" : "down";
}

function drawSparkline(ind, result) {
  const canvas = document.getElementById("spark-" + ind.id);
  if (!canvas) return;
  // Use derived series for computed indicators, raw for the rest
  let series = (result.derived && result.derived.length > 4) ? result.derived : state.data[ind.series];
  if (!series) return;

  // Use last 90 points
  const data = series.slice(-90);
  if (data.length < 2) return;
  const labels = data.map(p => p.d);
  const values = data.map(p => p.v);

  const colorMap = { green: "#2ecc71", yellow: "#f1c40f", orange: "#e67e22", red: "#e74c3c" };
  const color = colorMap[result.status.color];

  new Chart(canvas, {
    type: "line",
    data: {
      labels,
      datasets: [{
        data: values,
        borderColor: color,
        backgroundColor: color + "20",
        borderWidth: 1.5,
        pointRadius: 0,
        tension: 0.2,
        fill: true,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: {
        x: { display: false },
        y: { display: false },
      },
      animation: false,
    },
  });
}

function renderComposite() {
  let total = 0, weightSum = 0;
  for (const ind of INDICATORS) {
    const r = state.latest[ind.id];
    if (!r) continue;
    total += r.score * ind.weight;
    weightSum += ind.weight;
  }
  const composite = weightSum > 0 ? Math.round(total / weightSum) : null;
  const scoreEl = document.getElementById("compositeScore");
  const fillEl = document.getElementById("compositeFill");
  const verdictEl = document.getElementById("compositeVerdict");
  const nowCastEl = document.getElementById("nowCast");
  const nowCastSub = document.getElementById("nowCastSub");

  if (composite === null) {
    scoreEl.textContent = "—";
    scoreEl.className = "composite-score";
    fillEl.style.left = "0%";
    verdictEl.textContent = "Data unavailable";
    verdictEl.style.color = "var(--red)";
    nowCastEl.textContent = "Unavailable";
    nowCastEl.style.color = "var(--text-dim)";
    nowCastSub.textContent = "Cannot calculate: FRED indicator data failed to load";
    return;
  }

  const v = compositeVerdict(composite);
  scoreEl.textContent = composite;
  scoreEl.className = "composite-score " + v.color;
  fillEl.style.left = composite + "%";

  const loadedCount = Object.keys(state.latest).length;
  if (loadedCount < INDICATORS.length) {
    verdictEl.textContent = `${v.label} (${loadedCount}/${INDICATORS.length} indicators loaded)`;
  } else {
    verdictEl.textContent = v.label;
  }
  verdictEl.style.color = `var(--${v.color})`;

  // Now-cast = worst single indicator for clarity
  const worst = INDICATORS
    .map(i => ({ id: i.id, name: i.name, ...state.latest[i.id] }))
    .filter(i => i.score !== undefined)
    .sort((a, b) => b.score - a.score)[0];
  if (worst) {
    nowCastEl.textContent = worst.status.regime;
    nowCastEl.style.color = `var(--${worst.status.color})`;
    const fmt = formatValue(INDICATORS.find(i => i.id === worst.id), worst.display);
    nowCastSub.textContent = `Worst signal: ${worst.name} (${fmt} → ${worst.score}/100)`;
  }
}

let chartInstance = null;
function renderChart() {
  const chartWrap = document.querySelector(".chart-wrap");
  const canvas = document.getElementById("mainChart");
  let overlay = document.getElementById("chartErrorOverlay");

  const ind = INDICATORS.find(i => i.id === state.selected);
  if (!ind) return;

  document.getElementById("chartTitle").textContent = ind.name + " — historical";

  const result = processIndicator(ind);
  let series = (result && result.derived && result.derived.length > 4) ? result.derived : state.data[ind.series];

  if (!result || !series || series.length === 0) {
    if (chartInstance) {
      chartInstance.destroy();
      chartInstance = null;
    }
    if (canvas) canvas.style.display = "none";

    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "chartErrorOverlay";
      overlay.className = "chart-error-overlay";
      chartWrap.appendChild(overlay);
    }
    const errMsg = state.errors[ind.series] || "No data available";
    overlay.style.display = "flex";
    overlay.innerHTML = `
      <div class="chart-error-content">
        <div class="chart-error-icon">⚠</div>
        <div class="chart-error-title">Chart unavailable for ${ind.name}</div>
        <div class="chart-error-sub">Failed to retrieve FRED series <code>${ind.series}</code> (${errMsg})</div>
      </div>
    `;
    return;
  }

  if (canvas) canvas.style.display = "block";
  if (overlay) overlay.style.display = "none";

  const rangeEl = document.getElementById("chartRange");
  const range = parseInt(rangeEl ? rangeEl.value : "1825", 10) || 1825;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - range);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const filtered = series.filter(p => p.d >= cutoffStr);
  const labels = filtered.map(p => p.d);
  const values = filtered.map(p => ind.displayTransform ? ind.displayTransform(p.v) : p.v);

  const colorMap = { green: "#2ecc71", yellow: "#f1c40f", orange: "#e67e22", red: "#e74c3c" };
  const color = colorMap[result.status.color];

  // Build recession bands annotations
  const recessionAnnotations = {};
  NBER_RECESSIONS.forEach(([start, end], i) => {
    if (end >= cutoffStr) {
      recessionAnnotations["rec" + i] = {
        type: "box",
        xMin: start,
        xMax: end,
        backgroundColor: "rgba(231, 76, 60, 0.15)",
        borderColor: "rgba(231, 76, 60, 0.4)",
        borderWidth: 1,
        label: {
          display: false,
          content: "Recession",
          position: "start",
        },
      };
    }
  });

  if (chartInstance) chartInstance.destroy();
  const ctx = document.getElementById("mainChart").getContext("2d");
  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels,
      datasets: [{
        label: ind.name,
        data: values,
        borderColor: color,
        backgroundColor: color + "30",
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
          backgroundColor: "rgba(0,0,0,0.85)",
          padding: 10,
          titleColor: "#fff",
          bodyColor: "#fff",
          callbacks: {
            label: (ctx) => {
              const v = ctx.parsed.y;
              return `${ind.name}: ${formatValue(ind, v)}`;
            },
          },
        },
        annotation: { annotations: recessionAnnotations },
      },
      scales: {
        x: {
          ticks: { color: "#8a96a3", maxTicksLimit: 12 },
          grid: { color: "rgba(255,255,255,0.05)" },
        },
        y: {
          ticks: { color: "#8a96a3" },
          grid: { color: "rgba(255,255,255,0.05)" },
        },
      },
    },
  });
}

// ---------- Boot ----------
async function loadAll() {
  const status = document.getElementById("dataStatus");
  const refreshBtn = document.getElementById("refreshBtn");
  const errorBanner = document.getElementById("errorBanner");

  if (refreshBtn) refreshBtn.disabled = true;
  status.className = "data-status loading";
  if (errorBanner) errorBanner.style.display = "none";

  // Reset state
  state.data = {};
  state.latest = {};
  state.errors = {};

  // Fetch all unique series in parallel
  const seriesIds = [...new Set(INDICATORS.map(i => i.series))];
  const results = await Promise.allSettled(seriesIds.map(id => fetchFRED(id)));
  let okCount = 0;
  const failedSeries = [];

  results.forEach((r, i) => {
    const sId = seriesIds[i];
    if (r.status === "fulfilled" && r.value && r.value.length > 0) {
      state.data[sId] = r.value;
      okCount++;
    } else {
      const reason = r.status === "rejected"
        ? (r.reason?.message || "Failed to fetch")
        : "Empty dataset";
      console.error(`Live fetch failed for series ${sId}:`, reason);
      state.errors[sId] = reason;
      failedSeries.push(sId);
    }
  });

  if (okCount === seriesIds.length) {
    status.className = "data-status ok";
    if (errorBanner) errorBanner.style.display = "none";
  } else {
    status.className = "data-status error";
    if (errorBanner) {
      errorBanner.style.display = "flex";
      const isAllFailed = okCount === 0;
      errorBanner.innerHTML = `
        <div class="error-banner-icon">⚠</div>
        <div class="error-banner-body">
          <div class="error-banner-title">
            ${isAllFailed ? "Error: Live FRED data could not be loaded" : `Warning: ${failedSeries.length} FRED series failed to load`}
          </div>
          <div class="error-banner-desc">
            ${isAllFailed
              ? "Unable to fetch economic indicators from St. Louis Fed endpoints. This typically occurs because FRED CSV endpoints do not return CORS headers for direct client-side browser requests, or due to network restrictions."
              : `Failed series: ${failedSeries.map(s => `<code>${s}</code>`).join(", ")}.`}
          </div>
        </div>
        <button id="bannerRetryBtn" class="btn-retry">Retry</button>
      `;
      document.getElementById("bannerRetryBtn")?.addEventListener("click", loadAll);
    }
  }

  if (refreshBtn) refreshBtn.disabled = false;
  render();
}

document.getElementById("refreshBtn").addEventListener("click", loadAll);
document.getElementById("chartRange").addEventListener("change", renderChart);

loadAll();
