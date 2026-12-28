import test from 'node:test';
import assert from 'node:assert/strict';
import { addOption, dropOption, lockBroken, optionList, stretchStart, toStored, usedElsewhere, viewOf } from '../src/core/options.js';
import { applyDiff, clone, diffTrip, invert } from '../src/core/diff.js';
import { addStop, buildRoute, movePlace, placeDate, removeStop, setNights, stayDates } from '../src/core/route.js';
import { analyse } from '../src/core/plan.js';
import { cleanTrip } from '../src/core/importer.js';

const base = () => ({ name: 'T', startDate: '2027-05-03', stops: { v: { name: 'V', nights: 3, order: 0, locked: true }, s: { name: 'S', nights: 1, order: 1 }, z: { name: 'Z', nights: 2, order: 2 } }, places: { p: { name: 'Mine', type: 'sight', stopId: 's', day: 1, pos: 0 }, q: { name: 'Ski', type: 'nature', stopId: 'z', day: 1, pos: 0 } }, stays: { h: { name: 'Hotel Z', stopId: 'z', from: 0, nights: null } }, flights: {}, cars: {}, legs: {} });
// The same steps the store takes.
const edit = (raw, fn) => { const v = viewOf(raw), d = clone(v); fn(d); const ch = toStored(raw, diffTrip(v, d)); return [applyDiff(raw, ch), ch]; };
const days = (raw, id) => { const r = buildRoute(viewOf(raw, id)); return r.stops.map((s) => `${s.name}${s.nights}`).join(' '); };

test('each option keeps its own nights and day plan', () => {
  let [t] = edit(base(), (d) => addOption(d));
  assert.deepEqual(optionList(t).map((o) => o.name), ['A', 'B']);
  [t] = edit(t, (d) => { setNights(d, 's', 2); setNights(d, 'z', 1); movePlace(d, 'q', '2027-05-08', 0); });
  assert.equal(days(t, 'b'), 'V3 S2 Z1');
  assert.equal(days(t, 'a'), 'V3 S1 Z2');
  assert.equal(viewOf(t, 'a').places.q.day, 1);
  assert.equal(viewOf(t, 'b').places.q.day, 0);
  const z = (id) => { const v = viewOf(t, id); const d = stayDates(v.stays.h, buildRoute(v)); return [d.in, d.out]; };
  assert.deepEqual(z('a'), ['2027-05-07', '2027-05-09']);
  assert.deepEqual(z('b'), ['2027-05-08', '2027-05-09']);
  [t] = edit(t, (d) => { d.option = 'a'; });
  assert.equal(days(t), 'V3 S1 Z2');
});
test('an offline edit to A stays in A when another device switched to B', () => {
  let [t] = edit(base(), (d) => addOption(d)); [t] = edit(t, (d) => { d.option = 'a'; });
  const [, plan] = edit(t, (d) => movePlace(d, 'p', null));
  const [, sw] = edit(t, (d) => { d.option = 'b'; });
  const m = applyDiff(applyDiff(t, sw), plan);
  assert.equal(viewOf(m).option, 'b');
  assert.equal(viewOf(m, 'b').places.p.day, 1);
  assert.equal(viewOf(m, 'a').places.p.day, null);
});
test('new places and cities wait unplanned in the other options, and undo works', () => {
  let [t] = edit(base(), (d) => addOption(d));
  let ch;
  const was = t;
  [t, ch] = edit(t, (d) => { d.places.n = { name: 'New', type: 'sight', stopId: 's', day: 0, pos: 0 }; addStop(d, { name: 'M', nights: 2 }); });
  assert.equal(viewOf(t, 'b').places.n.day, 0);
  assert.equal(viewOf(t, 'a').places.n.day, null);
  assert.equal(days(t, 'b'), 'V3 S1 Z2 M2'); assert.equal(days(t, 'a'), 'V3 S1 Z2');
  assert.deepEqual(viewOf(applyDiff(t, invert(ch)), 'b'), viewOf(was, 'b'));
  [t] = edit(t, (d) => removeStop(d, 's'));
  assert.deepEqual(usedElsewhere(t, 's'), ['A']);
  [t] = edit(t, (d) => dropOption(d, 'b'));
  assert.equal(optionList(t).length, 1); assert.equal(viewOf(t).option, 'a');
});
test('a locked city cannot be shifted, but later cities can change', () => {
  const t = base();
  const tryIt = (fn) => { const d = clone(t); fn(d); return lockBroken(t, d); };
  assert.match(tryIt((d) => { d.startDate = '2027-05-04'; }), /V is locked to 3–6 May/);
  assert.match(tryIt((d) => addStop(d, { name: 'X' }, 0)), /locked/);
  assert.match(tryIt((d) => removeStop(d, 'v')), /locked/);
  assert.equal(tryIt((d) => setNights(d, 's', 2)), null);
  assert.equal(tryIt((d) => { delete d.stops.v.locked; }), null);
});
test('hotel ideas are not bookings, and parking is checked only while you have the car', () => {
  const t = base();
  t.cars.c = { company: 'Owner', pickupDate: '2027-05-06', dropDate: '2027-05-08' };
  t.stays.h.idea = true;
  assert.match(analyse(t).issues.find((i) => i.id === 'bed:z').text, /No hotel yet for 2 nights in Z\. 1 idea saved/);
  assert.ok(!analyse(t).issues.some((i) => i.kind === 'park'));
  delete t.stays.h.idea;
  assert.equal(analyse(t).issues.find((i) => i.kind === 'park').level, 'info');
  t.stays.h.parking = 'no'; assert.equal(analyse(t).issues.find((i) => i.kind === 'park').level, 'warn');
  t.stays.h.parking = 'yes'; assert.ok(!analyse(t).issues.some((i) => i.kind === 'park'));
  t.stays.h.parking = 'no'; t.stays.h.stopId = 'v'; assert.ok(!analyse(t).issues.some((i) => i.kind === 'park'));
});
test('a trip file keeps its options and drops junk', () => {
  let [t] = edit(base(), (d) => addOption(d));
  t.people = 4; t.options.b.plan.places.ghost = { stopId: 's', day: 0 }; t.options.b.plan.places.p.time = '<b>';
  const { trip } = cleanTrip(JSON.parse(JSON.stringify(t)));
  assert.equal(trip.option, 'b'); assert.equal(trip.people, 4); assert.equal(trip.options.b.plan.places.ghost, undefined);
  assert.equal(viewOf(trip).places.p.time, undefined);
  assert.equal(days(trip, 'a'), 'V3 S1 Z2'); assert.equal(trip.stops.v.locked, true);
});

test('after deleting one of two, the route stays the same and a new option gets a free letter', () => {
  const t = { startDate: '2027-05-03', stops: { x: { name: 'X', nights: 2, order: 0 } }, places: {} };
  addOption(t); t.option = 'a'; dropOption(t, 'b'); assert.deepEqual(optionList(t).map((o) => o.name), ['A']); assert.equal(viewOf(t).stops.x.nights, 2); addOption(t); assert.deepEqual(optionList(t).map((o) => o.name), ['A', 'B']);
  dropOption(t, 'a'); addOption(t); assert.deepEqual(optionList(t).map((o) => o.name).sort(), ['A', 'B']);
});

test('starting a day earlier gives the first city a night and moves nothing else, in every option', () => {
  const t = { startDate: '2027-05-03', stops: { x: { name: 'X', nights: 2, order: 0, locked: true }, y: { name: 'Y', nights: 1, order: 1, locked: true }, z: { name: 'Z', nights: 2, order: 2 } }, places: { p: { name: 'P', stopId: 'x', day: 1 }, q: { name: 'Q', stopId: 'y', day: 0 }, i: { name: 'I', stopId: 'x', day: null } },
    stays: { h: { name: 'H', stopId: 'x', from: 0, nights: null, bookedFrom: '2027-05-03', bookedTo: '2027-05-05' }, k: { name: 'K', stopId: 'x', from: 1, nights: 1 } }, flights: { f: { no: 'F1', depDate: '2027-05-03', depTime: '03:10', arrDate: '2027-05-03' }, g: { no: 'G1', depDate: '2027-05-08', arrDate: '2027-05-09' } } };
  addOption(t); t.option = 'a'; t.options.b.plan.stops.y.nights = 2;
  const day = (r, id, o) => { const v = viewOf(r, o), b = buildRoute(v); return placeDate(v.places[id], b); }, ends = (r, o) => buildRoute(viewOf(r, o)).stops.map((s) => `${s.start}/${s.end}`);
  const was = { a: ends(t, 'a'), b: ends(t, 'b') };
  const [r] = edit(t, (d) => stretchStart(d, '2027-05-02', { stays: ['h'], flights: ['f'] }));
  for (const o of ['a', 'b']) { const now = ends(r, o); assert.equal(now[0], '2027-05-02/2027-05-05'); assert.deepEqual(now.slice(1), was[o].slice(1)); assert.equal(day(r, 'p', o), '2027-05-04'); assert.equal(day(r, 'q', o), '2027-05-05'); assert.equal(viewOf(r, o).places.i.day, null); }
  assert.equal(r.stays.h.bookedFrom, '2027-05-02'); assert.equal(r.stays.k.from, 2); assert.deepEqual([r.flights.f.depDate, r.flights.f.arrDate, r.flights.g.depDate], ['2027-05-02', '2027-05-02', '2027-05-08']);
  assert.ok(lockBroken(viewOf(t), viewOf(r))); assert.equal(lockBroken(viewOf(t), viewOf(r), 'x'), null);
  const [later] = edit(r, (d) => stretchStart(d, '2027-05-03', { stays: ['h'], flights: ['f'] })); assert.deepEqual(ends(later, 'a'), was.a); assert.equal(day(later, 'p', 'a'), '2027-05-04'); assert.equal(later.stays.h.bookedFrom, '2027-05-03');
});
