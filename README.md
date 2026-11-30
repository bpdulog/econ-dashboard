# US Recession Risk Dashboard

A self-contained dashboard that tracks the US business cycle, built for **GitHub
Pages** with no server, API keys, or build step.

It combines nine indicators into a **composite risk score (0–100)**. Data comes
from a daily FRED snapshot and an archive of ALFRED month-end vintages.

![Composite Recession Risk gauge](https://img.shields.io/badge/composite-live-F39C12)
![Indicators](https://img.shields.io/badge/indicators-9-3498DB)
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
2. **Push the repository**, including the `data/` and `vendor/` directories and the update workflow.
3. **Enable GitHub Pages** under Settings → Pages and select `main` and `/ (root)`.

Your dashboard is live at `https://<your-username>.github.io/recession-dashboard/`.

---

## What it measures

The weighted average combines leading and coincident indicators into a 0–100
index of current macro conditions. The scores and weights are heuristic.

| # | Indicator | Weight | What it says |
|---|-----------|-------:|--------------|
| 1 | **10Y–3M Treasury spread** | 20% | Measures curve inversion. Select 10Y–2Y to compare at the same weight. |
| 2 | **Sahm Rule** | 20% | Compares the three-month unemployment average with its previous 12-month low. |
| 3 | **Unemployment, 3-mo change** | 5% | Tracks recent momentum using the same unemployment series. |
| 4 | **Chicago Fed National Activity Index (3-mo avg)** | 15% | The Chicago Fed associates values below −0.70 with contraction. |
| 5 | **Building Permits (3-mo avg, YoY)** | 5% | Compares permits in the latest three calendar months with a year earlier. |
| 6 | **Initial Jobless Claims (4-wk MA)** | 10% | Tracks weekly claims for unemployment insurance. |
| 7 | **HY Credit Spread (OAS)** | 10% | Captures stress in the high-yield bond market. |
| 8 | **Real GDP (QoQ annualized)** | 10% | Measures broad output with a quarterly release lag. |
| 9 | **UMich Consumer Sentiment** | 5% | Tracks household sentiment. |

The score bands are **0–24 Expansion**, **25–49 Late cycle**, **50–74 Slowdown**,
and **75–100 Recession risk high**.

The two SLOOS cards show quarterly net tightening in commercial and industrial
lending standards for small firms and for large and middle-market firms. They
carry no composite weight.

---

## Data source

GitHub Actions refreshes `data/fred-snapshot.json` on weekdays using FRED's
public CSV endpoint. The browser uses this snapshot by default. **Refresh**
also tries direct requests to FRED.

| Series | FRED ID | Notes |
|--------|---------|-------|
| Yield curve spread | `T10Y3M`, `T10Y2Y` | Percentage-point spreads |
| Unemployment rate | `UNRATE` | Percent. Used for Sahm + 3-mo change |
| CFNAI 3-month average | `CFNAIMA3` | Index, 0 = trend |
| Building permits | `PERMIT` | Seasonally adjusted annual rate of housing units authorized |
| Initial claims | `ICSA` | Raw count, divided by 1000 for display |
| HY OAS spread | `BAMLH0A0HYM2` | Percent, ×100 for bps |
| Real GDP | `GDPC1` | Quarterly level, computed to QoQ annualized % |
| UMich sentiment | `UMCSENT` | Index |
| SLOOS lending standards | `DRTSCIS`, `DRTSCILM` | Percent tightening less percent easing |

URL pattern: `https://fred.stlouisfed.org/graph/fredgraph.csv?id=<SERIES_ID>`

### Historical chart and 12-month comparison

`data/alfred-history.json` contains the observations available at the end of
each completed month since 2006. The chart uses the active weights and requires
at least half of enabled weight to have data. The tooltip shows coverage for
each month. Before the precomputed spread vintages start in January 2014, the
two spreads are calculated from archived Treasury yields. Initial claims,
CFNAI, and high-yield spreads enter the chart in May 2009, May 2011, and November
2023, respectively, when their archives begin.

Run `node scripts/backtest.mjs` to compare both curve series with and without
the five-point transfer to permits. The comparison holds the rest of the
scoring fixed. It counts false-alert months outside the 12 months before a
recession start and reports the earliest alert for each recession. It excludes
recession months and months without a full 12 months of follow-up.

The January 2006–October 2025 evaluation window contains two recession starts.
At a score of 25, switching from the old curve and weight mix to the new
defaults increases lead time before the 2007 recession from 10 to 12 months
and increases false-alert months from 72 to 79 out of 192. Both mixes give 11
months of lead time before the 2020 recession. At 50, both mixes miss both
recession starts. The test supports treating the composite as a measure of
current conditions and using the curve selector for sensitivity checks.

---

## Customization

### Add an indicator
Add an entry to the `INDICATORS` array in `app.js` and add its series ID to the
FRED and ALFRED update scripts if it should appear in both views.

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

## Updating and testing locally

Run `python scripts/fetch_fred.py` to refresh current data and
`python scripts/fetch_alfred.py` to append completed months to the archive.
Run `node --test` to verify the scoring and check that the history respects
release timing.

---

## File structure

```
econ-dashboard/
├── index.html      # dashboard markup
├── style.css       # light and dark themes and responsive layout
├── app.js          # all logic: fetch, score, render
├── data/           # current FRED snapshot and ALFRED vintages
├── scripts/        # snapshot refresh and backtest
├── tests/          # scoring and release timing checks
└── vendor/         # Chart.js and its annotation plugin
```
