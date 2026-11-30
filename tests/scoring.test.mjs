import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  INDICATORS,
  indicatorsForCurve,
  computeSahmSeries,
  computePermitsGrowthSeries,
  computeThreeMonthChangeSeries,
  computeClaimsMA4Series,
  computeGDPQoQ,
  resolveBandBounds,
  computeCompositeHistory,
} from '../app.js';

test('computeSahmSeries returns derived series and detects +0.50pp trigger', () => {
  const series = Array.from({ length: 16 }, (_, i) => ({
    d: new Date(Date.UTC(2024, i, 1)).toISOString().slice(0, 10),
    v: i < 12 ? 3.5 : 4.0,
  }));
  assert.deepEqual(computeSahmSeries(series), [
    { d: '2025-03-01', v: 0.50 },
    { d: '2025-04-01', v: 0.50 },
  ]);
});

test('permits compares the same three calendar months year over year', () => {
  const permits = Array.from({ length: 15 }, (_, i) => ({
    d: new Date(Date.UTC(2024, i, 1)).toISOString().slice(0, 10),
    v: i < 12 ? 100 : 80,
  }));
  const [growth] = computePermitsGrowthSeries(permits);
  assert.equal(growth.d, '2025-03-01');
  assert.ok(Math.abs(growth.v - (-20)) < 1e-9);
  assert.deepEqual(computePermitsGrowthSeries(permits.filter(p => p.d !== '2025-02-01')), []);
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

test('scored indicators are present in the daily snapshot and curve choices share one weight', () => {
  const raw = fs.readFileSync(new URL('../data/fred-snapshot.json', import.meta.url), 'utf-8');
  const { series } = JSON.parse(raw);
  const alternate = indicatorsForCurve('T10Y2Y');
  assert.equal(INDICATORS[0].series, 'T10Y3M');
  assert.equal(alternate[0].series, 'T10Y2Y');
  assert.equal(INDICATORS[0].weight, alternate[0].weight);
  assert.equal(INDICATORS[0].scoring, alternate[0].scoring);
  assert.equal(INDICATORS.find(ind => ind.id === 'cfnai').series, 'CFNAIMA3');
  assert.equal(INDICATORS.find(ind => ind.id === 'unrate_3mo').weight, 0.05);
  assert.equal(INDICATORS.find(ind => ind.id === 'permits').weight, 0.05);
  assert.ok(Math.abs(INDICATORS.reduce((sum, ind) => sum + ind.weight, 0) - 1) < 1e-9);
  for (const id of new Set([...INDICATORS.map(ind => ind.series), 'T10Y2Y', 'DRTSCIS', 'DRTSCILM'])) {
    assert.ok(series[id]?.length > 0, `Missing daily data for ${id}`);
  }
});

test('computeCompositeHistory replays month-end vintages, including GDP release timing', () => {
  const raw = fs.readFileSync(new URL('../data/alfred-history.json', import.meta.url), 'utf-8');
  const { months } = JSON.parse(raw);
  const june = months['2024-06-30'];
  const july = months['2024-07-31'];
  assert.equal(june.GDPC1.at(-1).d, '2024-01-01');
  assert.equal(july.GDPC1.at(-1).d, '2024-04-01');
  const gdpOnly = INDICATORS.filter(ind => ind.id === 'gdp');
  const juneGDP = computeGDPQoQ(june.GDPC1).at(-1).v;
  assert.deepEqual(computeCompositeHistory({ '2024-06-30': june }, {}, gdpOnly), [
    { d: '2024-06', v: gdpOnly[0].scoring(juneGDP), coverage: 1 },
  ]);

  const history = computeCompositeHistory(months, {});
  assert.ok(history.length > 200);
  assert.equal(history[0].d, '2006-01');
  assert.ok(history[0].coverage < 1);
  assert.equal(history.at(-1).d, Object.keys(months).sort().at(-1).slice(0, 7));
  for (const [from, through] of [['2008-01', '2009-06'], ['2020-02', '2020-06']]) {
    assert.ok(history.some(p => p.d >= from && p.d <= through && p.v >= 50));
  }
});

test('history requires at least half of enabled weight to be present', () => {
  const months = { '2025-01-31': { T10Y3M: [{ d: '2025-01-30', v: 0 }] } };
  assert.deepEqual(computeCompositeHistory(months, {}), []);
  const curveOnly = INDICATORS.slice(0, 1);
  assert.deepEqual(computeCompositeHistory(months, {}, curveOnly), [{ d: '2025-01', v: 60, coverage: 1 }]);
});
