import { readFileSync } from 'node:fs';
import { computeCompositeHistory, indicatorsForCurve, NBER_RECESSIONS } from '../app.js';

const { months } = JSON.parse(readFileSync(new URL('../data/alfred-history.json', import.meta.url), 'utf8'));
const horizon = 12;
const toMonth = date => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
const recessionMonths = NBER_RECESSIONS.map(span => span.map(toMonth));
const lastObservedMonth = toMonth(Object.keys(months).sort().at(-1));

const models = [
  { curve: 'T10Y2Y', permits: false },
  { curve: 'T10Y3M', permits: false },
  { curve: 'T10Y2Y', permits: true },
  { curve: 'T10Y3M', permits: true },
].map(model => {
  const weights = model.permits ? {} : { unrate_3mo: 0.10, permits: 0 };
  const scores = computeCompositeHistory(months, weights, indicatorsForCurve(model.curve));
  return { ...model, scores: new Map(scores.map(p => [p.d, p.v])) };
});

const sample = [...models[0].scores.keys()].filter(date => {
  const month = toMonth(date);
  return month <= lastObservedMonth - horizon
    && models.every(model => model.scores.has(date))
    && recessionMonths.every(([start, end]) => month < start || month > end);
}).map(date => {
  const month = toMonth(date);
  const next = NBER_RECESSIONS.find(([start]) => toMonth(start) > month)?.[0];
  const lead = next ? toMonth(next) - month : Infinity;
  return { date, recession: lead <= horizon ? next.slice(0, 7) : null, lead };
});

const events = [...new Set(sample.flatMap(p => p.recession ? [p.recession] : []))];
const nonEventMonths = sample.filter(p => !p.recession).length;
console.log(`Horizon ${horizon} months | ${sample[0].date} through ${sample.at(-1).date} | ${sample.length} eligible months`);
console.log(`False alerts are months at or above the threshold outside a pre-recession window (${nonEventMonths} eligible).`);
console.log('Lead time is measured from the earliest alert in the 12 months before each recession.');

for (const threshold of [25, 50]) {
  console.log(`\nScore threshold ${threshold}`);
  console.table(models.map(({ curve, permits, scores }) => {
    const alerts = sample.filter(p => scores.get(p.date) >= threshold);
    const leadTimes = events.map(event => {
      const first = alerts.find(p => p.recession === event);
      return [event, first ? `${first.lead} mo` : 'No alert'];
    });
    return {
      Curve: curve,
      'Unemployment change / permits': permits ? '5% / 5%' : '10% / 0%',
      'False-alert months': alerts.filter(p => !p.recession).length,
      ...Object.fromEntries(leadTimes),
    };
  }));
}
