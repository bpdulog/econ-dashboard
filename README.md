# US Recession Risk Dashboard

A clean, self-contained dashboard that tracks whether the US economy is in a
slowdown or recession — built for **GitHub Pages** with zero server, zero API
keys, zero build step.

It pulls live data from FRED (St. Louis Fed) public CSV endpoints and combines
eight high-signal indicators into one **composite risk score (0–100)**.

![Composite Recession Risk gauge](https://img.shields.io/badge/composite-live-F39C12)
![Indicators](https://img.shields.io/badge/indicators-8-3498DB)
![Stack](https://img.shields.io/badge/stack-vanilla_JS-2ECC71)

---

## Quick start — run locally

```bash
cd econ-dashboard
python3 -m http.server 8000
# open http://localhost:8000
```

No `npm install`, no build, no environment variables.

## Deploy to GitHub Pages (3 steps)

1. **Create a repo** on GitHub (e.g. `recession-dashboard`).
2. **Push these three files** to the repo root:
   - `index.html`
   - `style.css`
   - `app.js`
3. **Enable Pages**: Settings → Pages → Branch: `main`, Folder: `/ (root)`. Wait ~30 seconds.

Your dashboard is live at `https://<your-username>.github.io/recession-dashboard/`.

---

## What it measures

Each indicator is converted to a **0–100 risk score** and weighted by its
historical reliability at flagging US recessions.

| # | Indicator | Weight | What it says |
|---|-----------|-------:|--------------|
| 1 | **10Y – 2Y Treasury spread** | 20% | Inverted before every US recession since 1969. Avg 16-month lead. |
| 2 | **Sahm Rule** | 20% | Triggers when 3-mo MA unemployment rises ≥ 0.50pp above 12-mo low. 100% accurate since 1950s. |
| 3 | **Unemployment, 3-mo change** | 10% | Sustained rises precede recession. Sahm precursor. |
| 4 | **Chicago Fed Nat'l Activity (CFNAI)** | 15% | Composite of 85 indicators. Negative = below-trend growth. |
| 5 | **Initial Jobless Claims (4-wk MA)** | 10% | Weekly. Spikes lead official unemployment. |
| 6 | **HY Credit Spread (OAS)** | 10% | Junk bond risk premium. Spikes = financial stress. |
| 7 | **Real GDP (QoQ annualized)** | 10% | Coincident. Confirms or denies slowdown. |
| 8 | **UMich Consumer Sentiment** | 5% | Forward-looking. Big drops precede pullbacks. |

**Composite thresholds:**
- 0–25: **Expansion** (green)
- 25–50: **Late cycle** (yellow)
- 50–75: **Slowdown** (orange)
- 75–100: **Recession risk high** (red)

---

## Data source

All data comes from FRED's public CSV download endpoints — no API key, no rate
limit for the volumes we use, CORS-friendly.

| Series | FRED ID | Notes |
|--------|---------|-------|
| Yield curve spread | `T10Y2Y` | Already a spread in percent |
| Unemployment rate | `UNRATE` | Percent. Used for Sahm + 3-mo change |
| CFNAI | `CFNAI` | Index, 0 = trend |
| Initial claims | `ICSA` | Raw count, divided by 1000 for display |
| HY OAS spread | `BAMLH0A0HYM2` | Percent, ×100 for bps |
| Real GDP | `GDPC1` | Quarterly level, computed to QoQ annualized % |
| UMich sentiment | `UMCSENT` | Index |

URL pattern: `https://fred.stlouisfed.org/graph/fredgraph.csv?id=<SERIES_ID>`

**Note on ISM PMI:** The classic ISM Manufacturing PMI is *not* on FRED anymore.
I substituted **CFNAI**, which aggregates 85 indicators and is arguably a
better coincident signal. If you want to add ISM PMI back, you'll need a paid
feed or to scrape it — not recommended for a public dashboard.

---

## Customization

### Add an indicator
Add an entry to the `INDICATORS` array in `app.js`:

```js
{
  id: "my_indicator",
  name: "My Indicator",
  series: "FRED_SERIES_ID",
  unit: "%",
  type: "level",          // spread | level | level-inv | level-inv-zero
  weight: 0.05,
  displayTransform: v => v,    // optional, for display only
  scoring: (v) => {
    // Return 0-100 risk score
    if (v < 50) return 10;
    if (v < 70) return 50;
    return 90;
  }
}
```

### Change thresholds
Edit the `scoring` function for any indicator — it's just a JS function
returning 0–100. The composite is a weighted average.

### Change NBER recession shading
Update the `NBER_RECESSIONS` array in `app.js` when the NBER declares a new
recession start/end date.

---

## Limitations

- **No automated data refresh** — page reload re-fetches. GitHub Pages is
  static; if you want auto-refresh, add a tiny serverless function or use
  GitHub Actions to rebuild daily (overkill for this).
- **FRED availability & errors** — if FRED's endpoints fail or cannot be reached,
  the dashboard displays an explicit error message and banner instead of falling back to stale data.
- **Recession lagging** — official NBER recession dates are declared
  retroactively (often months after the fact). The indicators here are real-time.
- **Educational tool, not financial advice.**

---

## File structure

```
econ-dashboard/
├── index.html      # markup + Chart.js CDN
├── style.css       # dark theme, responsive
├── app.js          # all logic: fetch, score, render
└── README.md       # this file
```

Total: ~36 KB. No dependencies in `app.js` (only Chart.js + annotation
plugin via CDN, swappable to local files if you want).
