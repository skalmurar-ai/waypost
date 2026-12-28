import test from 'node:test'; import assert from 'node:assert/strict';
import { convert, fmtMoney, parseAmount, spending, sumText } from '../src/core/money.js';
import { cleanTrip } from '../src/core/importer.js'; import { applyDiff, diffTrip } from '../src/core/diff.js';
const T = (o) => ({ name: 'T', startDate: '2027-01-03', stops: {}, ...o });
test('amounts are read however they are typed', () => {
  for (const [s, n] of [['412', 412], ['412.5', 412.5], ['412,50', 412.5], ['1,234.50', 1234.5], ['1.234,50', 1234.5], ['1,234', 1234], ['1.234', 1234], ['1 234', 1234], ['1,234,567.8', 1234567.8], ['0', 0], ['', null]]) assert.equal(parseAmount(s), n, s);
  for (const s of ['abc', '-5', '€40', '1.2.3', '12,34,5', '1,23,456']) assert.throws(() => parseAmount(s), undefined, s);
});
test('total counts booked hotels, flights, car and extras, never ideas', () => {
  const s = spending(T({ people: 4, stays: { a: { name: 'A', cost: 100.1, cur: 'EUR' }, b: { name: 'B', cost: 200.2 }, c: { name: 'C', cost: 999, idea: true }, d: { name: 'D' } }, flights: { f: { no: 'XY1', cost: 50 } }, cars: { r: { company: 'R', cost: 25 } }, costs: { x: { name: 'Lunch', cost: 10, kind: 'food' }, y: { name: 'Odd', cost: 5, kind: 'nope' } } }));
  assert.equal(sumText(s, s.cur), '€390.30'); assert.deepEqual(s.groups.map((g) => [g.k, Math.round(g.total * 100)]), [['stays', 30030], ['flights', 5000], ['cars', 2500], ['food', 1000], ['other', 500]]);
});
test('other currencies stay apart until there is a rate, then convert both ways', () => {
  const t = T({ stays: { a: { name: 'A', cost: 100, cur: 'EUR' }, b: { name: 'B', cost: 430, cur: 'AED' } } });
  assert.equal(sumText(spending(t), 'EUR').replace(/\u00a0/g, ' '), '€100 + AED 430');
  t.rates = { EUR_AED: 4.3 }; assert.equal(Math.round(spending(t).total), 200); assert.deepEqual(spending(t).apart, {});
  t.cur = 'AED'; assert.equal(Math.round(spending(t).total), 860); assert.equal(convert(t, 1, 'USD', 'AED'), null);
  assert.equal(fmtMoney(0, 'EUR'), '€0');
});
test('trip files keep good prices and drop bad ones', () => {
  const { trip } = cleanTrip(T({ cur: 'AED', rates: { EUR_AED: 4.3, EUR_XXX: 2, USD_AED: -1 }, stays: { a: { name: 'A', cost: 100.5, cur: 'EUR' }, b: { name: 'B', cost: 'lots', cur: 'EUR' }, c: { name: 'C', cost: -4 } }, costs: { x: { name: 'Lunch', cost: 10, kind: 'food' }, y: { name: 'No amount' } } }));
  assert.equal(trip.cur, 'AED'); assert.deepEqual(trip.rates, { EUR_AED: 4.3 }); assert.equal(trip.stays.a.cost, 100.5); assert.ok(!('cost' in trip.stays.b) && !('cur' in trip.stays.b) && !('cost' in trip.stays.c)); assert.deepEqual(Object.keys(trip.costs), ['x']);
});
test('two devices pricing different things do not overwrite each other', () => {
  const a = T({ stays: { a: { name: 'A' }, b: { name: 'B' } } }), x = structuredClone(a), y = structuredClone(a);
  x.stays.a.cost = 5; x.costs = { l: { name: 'L', cost: 1 } }; y.stays.b.cost = 7; y.costs = { m: { name: 'M', cost: 2 } }; y.rates = { EUR_AED: 4 };
  const z = applyDiff(applyDiff(a, diffTrip(a, x)), diffTrip(a, y)); assert.equal(spending(z).total, 15);
});
