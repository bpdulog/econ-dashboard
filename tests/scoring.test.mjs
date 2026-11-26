import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  INDICATORS,
  computeSahmSeries,
  computeThreeMonthChangeSeries,
  computeClaimsMA4Series,
  computeGDPQoQ,
  resolveBandBounds,
  computeCompositeHistory,
} from '../app.js';

test('computeSahmSeries returns derived series and detects +0.50pp trigger', () => {
  const series = [];
  for (let i = 0; i < 15; i++) {
    const val = i < 12 ? 3.5 : 4.2;
    series.push({ d: `2025-${String((i % 12) + 1).padStart(2, '0')}-01`, v: val });
  }
  const sahm = computeSahmSeries(series);
  assert.ok(sahm.length >= 2);
  assert.ok(sahm[sahm.length - 1].v >= 0.5);
});

test('computeThreeMonthChangeSeries and computeClaimsMA4Series return full arrays', () => {
  const unrate = [
    { d: '2025-01-01', v: 4.0 },
    { d: '2025-02-01', v: 4.1 },
    { d: '2025-03-01', v: 4.1 },
    { d: '2025-04-01', v: 4.3 },
  ];
  const chg = computeThreeMonthChangeSeries(unrate);
  assert.equal(chg.length, 1);
  assert.ok(Math.abs(chg[0].v - 0.3) < 1e-9);

  const claims = [
    { d: '2025-01-04', v: 200000 },
    { d: '2025-01-11', v: 210000 },
    { d: '2025-01-18', v: 220000 },
    { d: '2025-01-25', v: 230000 },
    { d: '2025-02-01', v: 240000 },
  ];
  const ma4 = computeClaimsMA4Series(claims);
  assert.equal(ma4.length, 2);
  assert.equal(ma4[0].v, 215000);
  assert.equal(ma4[1].v, 225000);
});

test('computeGDPQoQ computes annualized quarterly growth', () => {
  const gdp = [
    { d: '2025-01-01', v: 100 },
    { d: '2025-04-01', v: 101 },
  ];
  const qoq = computeGDPQoQ(gdp);
  assert.equal(qoq.length, 1);
  assert.ok(Math.abs(qoq[0].v - 4.0) < 1e-9);
});

test('resolveBandBounds snaps NBER recession dates to nearest chart labels', () => {
  const dailyLabels = ['2020-01-31', '2020-02-03', '2020-03-15', '2020-04-30', '2020-05-01'];
  const bounds = resolveBandBounds(dailyLabels, '2020-02-01', '2020-04-01');
  assert.deepEqual(bounds, { xMin: '2020-02-03', xMax: '2020-03-15' });
  assert.equal(resolveBandBounds(dailyLabels, '2007-12-01', '2009-06-01'), null);
});

test('computeCompositeHistory builds monthly timeline from real FRED snapshot', () => {
  const raw = fs.readFileSync(new URL('../data/fred-snapshot.json', import.meta.url), 'utf-8');
  const snap = JSON.parse(raw);
  const weights = Object.fromEntries(INDICATORS.map(i => [i.id, i.weight]));
  const history = computeCompositeHistory(snap.series, weights, INDICATORS);
  assert.ok(history.length > 200);
  const gfcPeak = Math.max(...history.filter(p => p.d >= '2008-01' && p.d <= '2009-06').map(p => p.v));
  const covidPeak = Math.max(...history.filter(p => p.d >= '2020-02' && p.d <= '2020-06').map(p => p.v));
  assert.ok(gfcPeak >= 70, `Expected high GFC risk, got ${gfcPeak}`);
  assert.ok(covidPeak >= 60, `Expected elevated COVID risk, got ${covidPeak}`);
});
