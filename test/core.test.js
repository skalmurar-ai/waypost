import test from 'node:test';
import assert from 'node:assert/strict';
import { addStop, buildRoute, moveStop, movePlace, removeStop, restoreStop, setNights, stayDates, placeDate } from '../src/core/route.js';
import { checkOpen, hoursToWeek, setHolidayProvider, weekToHours } from '../src/core/hours.js';
import { holidayLookup } from '../src/core/holidays.js';
import { blockedReason, findBookingRef, safeUrl } from '../src/core/safety.js';
import { halalStatus } from '../src/core/halal.js';
import { analyse, neededLegs, newIssues } from '../src/core/plan.js';
import { gmapsRoute, legKey } from '../src/core/geo.js';
import { isRamadan, fmtRange } from '../src/core/dates.js';
setHolidayProvider(holidayLookup);

const mk = () => {
  const t = { name: 'T', startDate: '2027-05-03', stops: {}, places: {}, stays: {}, flights: {} };
  const a = addStop(t, { name: 'Sarajevo', cc: 'ba', lat: 43.8563, lon: 18.4131, nights: 3 });
  const b = addStop(t, { name: 'Mostar', cc: 'ba', lat: 43.3438, lon: 17.8078, nights: 2 });
  return { t, a, b };
};
test('dates follow nights and order', () => {
  const { t, a, b } = mk();
  let r = buildRoute(t);
  assert.deepEqual(r.stops.map((s) => [s.name, s.start, s.end]), [['Sarajevo', '2027-05-03', '2027-05-06'], ['Mostar', '2027-05-06', '2027-05-08']]);
  assert.equal(r.days.length, 6);
  moveStop(t, b, 0); setNights(t, a, 1);
  r = buildRoute(t);
  assert.deepEqual(r.stops.map((s) => [s.name, s.start, s.end]), [['Mostar', '2027-05-03', '2027-05-05'], ['Sarajevo', '2027-05-05', '2027-05-06']]);
});
test('hotel dates shift with the route and flag a stale booking', () => {
  const { t, a, b } = mk();
  t.stays.h = { name: 'Hotel M', stopId: b, bookedFrom: '2027-05-06', bookedTo: '2027-05-08' };
  assert.ok(!analyse(t).issues.some((i) => i.kind === 'stay'));
  setNights(t, a, 4);
  const d = stayDates(t.stays.h, buildRoute(t));
  assert.deepEqual([d.in, d.out], ['2027-05-07', '2027-05-09']);
  assert.match(analyse(t).issues.find((i) => i.kind === 'stay').text, /booked for 6–8 May.*needs 7–9 May/);
});
test('warns when a place is closed after the route moves', () => {
  const { t, a, b } = mk();
  t.places.m = { name: 'Old Museum', type: 'museum', stopId: b, day: 1, pos: 0, lat: 43.34, lon: 17.81, hours: 'Tu-Su 10:00-18:00' };
  const before = analyse(t); // Fri 7 May
  assert.ok(!before.issues.some((i) => i.kind === 'closed'));
  setNights(t, a, 6); // now Mon 10 May
  const fresh = newIssues(before, analyse(t));
  assert.ok(fresh.some((i) => i.kind === 'closed' && /Mon 10 May/.test(i.text)));
});
test('warns when a place no longer fits, and restores with its city', () => {
  const { t, a } = mk();
  t.places.x = { name: 'Fort', type: 'sight', stopId: a, day: 3, pos: 0, lat: 43.86, lon: 18.43 };
  assert.equal(placeDate(t.places.x, buildRoute(t)), '2027-05-06');
  setNights(t, a, 2);
  assert.ok(analyse(t).issues.some((i) => i.kind === 'fit'));
  setNights(t, a, 3); removeStop(t, a);
  assert.match(analyse(t).issues.find((i) => i.kind === 'fit').text, /not on your route/);
  restoreStop(t, a);
  assert.ok(!analyse(t).issues.some((i) => i.kind === 'fit'));
});
test('moving a place between days', () => {
  const { t, a, b } = mk();
  t.places.x = { name: 'X', type: 'sight', stopId: a, day: 0, pos: 0 };
  t.places.y = { name: 'Y', type: 'sight', stopId: a, day: 1, pos: 0 };
  movePlace(t, 'x', '2027-05-04', 0);
  assert.deepEqual([t.places.x.day, t.places.x.pos, t.places.y.pos], [1, 0, 1]);
  movePlace(t, 'x', '2027-05-07');
  assert.deepEqual([t.places.x.stopId, t.places.x.day], [b, 1]);
  movePlace(t, 'x', null);
  assert.equal(t.places.x.day, null);
});
test('opening hours', () => {
  const c = (hours, d, cc = 'gb', x = {}) => checkOpen({ hours, lat: 50, lon: 5, ...x }, d, cc);
  assert.equal(c('Mo-Sa 09:00-17:00', '2027-05-09').state, 'closed');
  assert.deepEqual(c('Mo-Sa 09:00-12:00,13:00-17:00', '2027-05-04').intervals, [[540, 720], [780, 1020]]);
  assert.equal(c('24/7', '2027-05-09').state, 'open');
  assert.equal(c('', '2027-05-09').state, 'unknown');
  assert.equal(c('garbage!!', '2027-05-09').state, 'unknown');
  assert.equal(c('Su 18:00-02:00', '2027-05-10').state, 'closed', 'Sunday night spill does not open Monday');
  assert.deepEqual(c('Su 18:00-02:00', '2027-05-09').intervals, [[1080, 1560]]);
  assert.equal(c('Apr-Oct 09:00-19:00', '2027-12-09').state, 'closed');
  assert.equal(c('Mo-Su 09:00-19:00', '2027-05-09', 'gb', { closedDates: ['2027-05-09'] }).state, 'closed');
  // holidays, in a country the parser itself does not know
  const h = c('Mo-Su 09:00-17:00; PH off', '2027-05-01', 'ba');
  assert.equal(h.state, 'closed'); assert.ok(h.holiday);
  assert.equal(c('Mo-Fr 09:00-17:00; PH 10:00-12:00', '2027-05-01', 'ba').intervals[0][0], 600);
  assert.equal(c('Mo-Su,PH 09:00-17:00', '2027-05-01', 'ba').holidayCovered, true);
  assert.equal(c('Mo-Su,PH 09:00-17:00', '2027-05-04', 'ba').state, 'open');
});
test('weekly editor round trip', () => {
  const w = ['closed', '9:00-17:00', '12:00-14:30, 18:00-22:00', '24h', '', '18:00-02:00', 'closed'];
  const s = weekToHours(w);
  assert.equal(s, 'Mo off; Tu 09:00-17:00; We 12:00-14:30,18:00-22:00; Th 00:00-24:00; Sa 18:00-02:00; Su off');
  assert.deepEqual(hoursToWeek('Mo-Fr 09:00-17:00').week.slice(4), ['09:00-17:00', 'closed', 'closed']);
  assert.equal(hoursToWeek('Mo off; Apr-Oct 09:00-17:00').exact, false);
  assert.throws(() => weekToHours(['9 to 5']));
  assert.throws(() => weekToHours(['09:75-17:00']));
});
test('blocks alcohol, clubs and gambling without false alarms', () => {
  for (const p of [{ name: 'X', tags: { amenity: 'bar' } }, { name: 'X', tags: { amenity: 'restaurant', 'drink:alcohol': 'served' } }, { name: 'X', tags: { shop: 'wine' } }, { name: 'Grand Casino' }, { name: 'The Old Pub' }, { name: 'City Brewery Tour' }, { name: 'X', tags: { amenity: 'restaurant', microbrewery: 'yes' } }])
    assert.ok(blockedReason(p), JSON.stringify(p));
  for (const p of [{ name: 'Barcelona Cathedral' }, { name: 'Fresh Juice Bar' }, { name: 'Zanzibar Grill' }, { name: 'Ginza Market' }, { name: 'X', tags: { amenity: 'restaurant', 'drink:alcohol': 'no', bar: 'no' } }, { name: 'Public Garden' }])
    assert.equal(blockedReason(p), null, JSON.stringify(p));
});
test('spots booking references but not normal notes', () => {
  for (const s of ['PNR: X7K2PQ', 'booking ref ABCDEF', 'Confirmation number 83920174', 'ticket 125-2345678901', 'eticket 1252345678901', 'X7K2PQ', 'https://x.com/?pnr=AB12CD'])
    assert.ok(findBookingRef(s), s);
  for (const s of ['Booking confirmed, breakfast included', 'Flight BA1172 terminal 5', 'EK2023', 'Call +44 20 7946 0958', 'Reservation for 4 people at 19:30', 'Room 1204, sea view', 'booking made 2027-05-03', 'Parking at 12 High Street'])
    assert.equal(findBookingRef(s), null, s);
});
test('halal is only confirmed with a source and a date', () => {
  const now = '2027-01-10';
  assert.equal(halalStatus({}, now).label, 'Unconfirmed');
  assert.equal(halalStatus({ halal: { source: 'OpenStreetMap tag', url: 'u', checked: '2027-01-01' } }, now).confirmed, false);
  assert.equal(halalStatus({ halal: { confirmed: true, method: 'website', checked: '2027-01-01' } }, now).confirmed, false);
  assert.equal(halalStatus({ halal: { confirmed: true, method: 'website', url: 'https://a.b', checked: '2027-01-01' } }, now).confirmed, true);
  assert.equal(halalStatus({ halal: { confirmed: true, method: 'asked' } }, now).confirmed, false);
  assert.equal(halalStatus({ halal: { confirmed: true, method: 'asked', checked: '2025-01-01' } }, now).stale, true);
});
test('flights and schedule warnings', () => {
  const { t, a } = mk();
  t.flights.f = { no: 'TK1025', depDate: '2027-05-03', depTime: '10:00', arrDate: '2027-05-03', arrTime: '14:00' };
  t.flights.g = { no: 'TK1026', depDate: '2027-05-08', depTime: '12:00', arrDate: '2027-05-08', arrTime: '15:00' };
  t.places.x = { name: 'X', type: 'sight', stopId: a, day: 0, pos: 0, time: '11:00', hours: '24/7', lat: 43.86, lon: 18.41 };
  let k = analyse(t).issues.map((i) => i.kind);
  assert.ok(k.includes('late')); assert.ok(!k.includes('fly'));
  setNights(t, a, 4);
  assert.match(analyse(t).issues.find((i) => i.kind === 'fly').text, /TK1026/);
});
test('drive legs: estimates are requested, real ones are used', () => {
  const { t } = mk();
  const need = neededLegs(t);
  assert.ok(need.length >= 1);
  t.legs = {}; for (const [x, y] of need) t.legs[legKey(x, y)] = { km: 128, min: 140 };
  assert.equal(neededLegs(t).length, 0);
  assert.equal(analyse(t).legs[0].leg.min, 140);
});
test('misc', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('example.com'), 'https://example.com/');
  assert.ok(isRamadan('2027-02-20')); assert.ok(!isRamadan('2027-05-20'));
  assert.equal(fmtRange('2027-04-29', '2027-05-02'), '29 Apr – 2 May');
  assert.match(gmapsRoute([{ lat: 1, lon: 2 }, { lat: 3, lon: 4 }, { lat: 5, lon: 6 }]), /waypoints=3%2C4/);
});
