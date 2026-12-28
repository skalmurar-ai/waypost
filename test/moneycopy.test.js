import test from 'node:test'; import assert from 'node:assert/strict';
import { applyCopy, choose, nothingToDo, pickTrip, planCopy, readEntry } from '../src/core/moneycopy.js';
import { spending } from '../src/core/money.js'; import { cleanTrip } from '../src/core/importer.js';
const T = (x) => ({ name: 'T', startDate: '2027-05-03', cur: 'EUR', stops: { v: { name: 'Alphaville', nights: 3, order: 0 } }, places: {}, stays: {}, flights: {}, cars: {}, costs: {}, ...x });
const SRC = { id: 's1', name: 'Away', currency: 'EUR', rate: 39500 };
let n = 0; const eur = (id, amt, x) => ({ id, type: 'tripcost', tripId: 's1', cat: 'food', amount: Math.round(amt * 395), cur: 'EUR', orig: Math.round(amt * 100), rate: 39500, date: '2027-05-04', note: '', created: ++n, ...x });
const aed = (id, amt, x) => ({ id, type: 'tripcost', tripId: 's1', cat: 'other', amount: Math.round(amt * 100), date: '2027-04-20', note: '', created: ++n, ...x });
const go = (t, txs) => { const p = planCopy(t, SRC, txs.map(readEntry).filter(Boolean)); applyCopy(t, p); return p; };
const ids = (t) => Object.keys(t.costs).sort(), why = (p, id) => p.held.find((h) => h.e.id === id)?.text;

test('copies real spending with its price, date, type and note, and never twice', () => {
  const t = T(), txs = [eur('a', 12.5, { note: 'Lunch' }), eur('b', 4), aed('c', 20, { cat: 'transport' }), { id: 'd', type: 'draw', tripId: 's1', amount: 500000, date: '2027-05-01' }];
  const p = go(t, txs); assert.equal(p.add.length, 3); assert.deepEqual(t.costs.mt_a, { name: 'Lunch', kind: 'food', cost: 12.5, cur: 'EUR', date: '2027-05-04', added: t.costs.mt_a.added }); assert.equal(t.costs.mt_b.name, 'Food'); assert.deepEqual([t.costs.mt_c.cost, t.costs.mt_c.cur], [20, 'AED']);
  assert.equal(t.rates.EUR_AED, 3.95); assert.deepEqual(spending(t).apart, {});
  const again = planCopy(t, SRC, txs.map(readEntry).filter(Boolean)); assert.ok(nothingToDo(again, t)); assert.equal(again.held.length, 0);
});
test('something already typed here is not copied, but a second identical purchase is', () => {
  const t = T({ costs: { x: { name: 'Coffee', kind: 'food', cost: 4, cur: 'EUR', date: '2027-05-04' } } });
  const p = go(t, [eur('a', 4), eur('b', 4), eur('c', 4, { date: '2027-05-07' }), eur('d', 4, { cat: 'transport' })]);
  assert.match(why(p, 'a'), /already added “Coffee”/); assert.deepEqual(ids(t), ['mt_b', 'mt_c', 'mt_d', 'x']);
  const u = T({ costs: { x: { name: 'Coffee', kind: 'food', cost: 4, date: '2027-05-04' } } }); go(u, [aed('q', 16, { cat: 'food', date: '2027-05-05' })]); assert.deepEqual(ids(u), ['x']); // 16 AED is about €4
});
test('typed here after it was copied: one stays', () => {
  const t = T(), tx = [eur('a', 30, { note: 'Dinner' })]; go(t, tx); t.costs.x = { name: 'Dinner', kind: 'food', cost: 30, cur: 'EUR', date: '2027-05-04' }; go(t, tx); assert.deepEqual(ids(t), ['x']); assert.ok(nothingToDo(planCopy(t, SRC, tx.map(readEntry)), t));
});
const H = () => ({ a: { name: 'Test Hotel', cost: 300, cur: 'EUR' }, b: { name: 'Haus Beispiel', cost: 240, cur: 'EUR' }, i: { name: 'Idea', idea: true, cost: 999 } });
test('hotels logged there as one amount, one by one, or without a note are not counted again', () => {
  for (const [txs, held] of [[[aed('h', 2140, { note: 'Hotels' })], 1], [[aed('h', 2133)], 1], [[aed('h', 1200, { note: 'hotel' }), aed('g', 948, { note: 'haus beispiel' })], 2], [[eur('h', 300, { cat: 'other' }), eur('g', 240, { cat: 'other' })], 2]]) {
    const t = T({ stays: H() }), p = go(t, txs); assert.deepEqual(ids(t), [], JSON.stringify(txs)); assert.equal(p.held.length, held); assert.ok(nothingToDo(planCopy(t, SRC, txs.map(readEntry)), t));
  }
  const t = T({ stays: H() }), p = go(t, [aed('h', 1500, { note: 'Hotels' })]); assert.match(why(p, 'h'), /amount is different/);
});
test('hotel parking, food and unrelated amounts are still copied', () => {
  const t = T({ stays: H() }); go(t, [eur('a', 28.9, { note: 'Hotel parking', cat: 'transport' }), eur('b', 300, { note: 'Ski pass', cat: 'other' }), eur('c', 18, { note: 'hotel breakfast' }), eur('d', 300, { cat: 'food' }), eur('e', 20, { note: 'Alphaville', cat: 'other' }), eur('f', 55, { cat: 'other' })]);
  assert.deepEqual(ids(t), ['mt_a', 'mt_b', 'mt_c', 'mt_d', 'mt_e', 'mt_f']);
});
test('a hotel with no price here lets the entry in, and steps aside once the price is typed', () => {
  const t = T({ stays: { ...H(), z: { name: 'Zimmer Zeta' } } }), tx = [eur('a', 80, { note: 'Zimmer Zeta', cat: 'other' })]; go(t, tx); assert.deepEqual(ids(t), ['mt_a']); t.stays.z.cost = 80; go(t, tx); assert.deepEqual(ids(t), []);
});
test('paying the rest of a hotel is recognised, and stays recognised once it is marked as paid', () => {
  for (const note of ['', 'Test Hotel']) {
    const t = T({ stays: { a: { name: 'Test Hotel', cost: 200, full: 600, cur: 'EUR' } } }), dep = eur('d', 200, { note, cat: 'other' }), rest = eur('r', 400, { note, cat: 'other' });
    go(t, [dep]); const p = go(t, [dep, rest]); assert.deepEqual(ids(t), []); assert.equal(p.held.find((h) => h.e.id === 'r').rest, true);
    t.stays.a = { name: 'Test Hotel', cost: 600, cur: 'EUR' }; const q = go(t, [dep, rest]); assert.deepEqual(ids(t), []); assert.ok(!q.held.some((h) => h.rest));
  }
  const half = T({ stays: { a: { name: 'Test Hotel', cost: 300, full: 600, cur: 'EUR' } } }), p = go(half, [eur('d', 300, { cat: 'other' }), eur('r', 300, { cat: 'other' })]); assert.deepEqual(p.held.map((h) => !!h.rest), [false, true]);
});
test('edits and deletions there follow; edits, removals and choices here are respected', () => {
  const t = T(), a = eur('a', 10), b = eur('b', 20, { note: 'Museum' }); go(t, [a, b]);
  t.costs.mt_a.name = 'My name'; go(t, [a, b]); assert.equal(t.costs.mt_a.name, 'My name');
  go(t, [{ ...a, orig: 1500, amount: 5925 }, b]); assert.equal(t.costs.mt_a.cost, 15);
  delete t.costs.mt_a; const p = go(t, [{ ...a, orig: 1500 }, b]); assert.deepEqual(ids(t), ['mt_b']); assert.match(why(p, 'a'), /You removed/);
  choose(t, 'a', 'add'); go(t, [a, b]); assert.deepEqual(ids(t), ['mt_a', 'mt_b']); delete t.costs.mt_a; go(t, [a, b]); go(t, [a, b]); assert.deepEqual(ids(t), ['mt_b']); choose(t, 'a', 'add'); go(t, [a, b]);
  go(t, []); assert.deepEqual(ids(t), ['mt_a', 'mt_b']); go(t, [a]); assert.deepEqual(ids(t), ['mt_a']);
  const h = T({ stays: H(), money: { src: 's1', got: {}, keep: { h: 'add' } } }); go(h, [aed('h', 2140, { note: 'Hotels' })]); assert.deepEqual(ids(h), ['mt_h']);
});
test('picks the trip by its dates and asks when it is not clear', () => {
  const r = { start: '2027-05-03', end: '2027-05-10' }, x = { id: 'x', start: '2027-05-02', end: '2027-05-10' }, y = { id: 'y', start: '2026-01-01', end: '2026-01-05' }, z = { id: 'z' };
  assert.equal(pickTrip([y, x], r).id, 'x'); assert.equal(pickTrip([y], r), null); assert.equal(pickTrip([y, z], r).id, 'z'); assert.equal(pickTrip([x, { ...x, id: 'w' }], r), null); assert.equal(pickTrip([x, y], r, 'y').id, 'y'); assert.equal(pickTrip([x], r, 'deleted'), null);
});
test('a saved trip file keeps the link, and a booking number in a note is left out', () => {
  const t = T(); go(t, [eur('a', 10, { note: 'booking reference ABC123' })]); assert.equal(t.costs.mt_a.name, 'Food');
  const { trip } = cleanTrip(JSON.parse(JSON.stringify({ ...t, money: { ...t.money, keep: { a: 'add', b: '<script>' } } }))); assert.deepEqual(trip.money, { src: 's1', got: t.money.got, keep: { a: 'add' } }); assert.equal(trip.costs.mt_a.cost, 10);
});

test('the rate typed in Money Tracker is reused when AED is shown as the second currency', () => {
  const t = T({ also: 'AED' }), tx = [eur('a', 10)]; go(t, tx); assert.equal(t.rates.EUR_AED, 3.95); assert.ok(nothingToDo(planCopy(t, SRC, tx.map(readEntry)), t)); t.rates.EUR_AED = 4; go(t, tx); assert.equal(t.rates.EUR_AED, 4);
});
