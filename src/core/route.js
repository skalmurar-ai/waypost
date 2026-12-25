import { addDays, diffDays } from './dates.js';
export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const list = (map) => Object.entries(map || {}).map(([id, v]) => ({ id, ...v })).filter((v) => v.name || v.no || v.company);
const MAX_NIGHTS = 60;

export const allStops = (trip) => list(trip.stops).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : 1));
export const activeStops = (trip) => allStops(trip).filter((s) => !s.removed);

// Everything date-related is derived from startDate + the order and nights of the stops.
export function buildRoute(trip) {
  let d = trip.startDate;
  const stops = activeStops(trip).map((s, i) => {
    const nights = Math.max(0, Math.min(MAX_NIGHTS, s.nights | 0));
    const start = d;
    d = addDays(d, nights);
    return { ...s, nights, index: i, start, end: d };
  });
  const end = d;
  const byId = Object.fromEntries(stops.map((s) => [s.id, s]));
  const days = [];
  for (let n = 0, x = trip.startDate; n <= diffDays(trip.startDate, end); n++, x = addDays(trip.startDate, n)) {
    const covering = stops.filter((s) => s.start <= x && x <= s.end);
    const sleep = stops.find((s) => s.start <= x && x < s.end) || null;
    days.push({ date: x, n: n + 1, covering, sleep, from: covering[0] || null, to: covering.at(-1) || null, travel: covering.length > 1 });
  }
  return { stops, byId, days, start: trip.startDate, end };
}
export function placeDate(place, route) {
  const s = route.byId[place.stopId];
  if (!s || place.day == null) return null;
  return place.day >= 0 && place.day <= s.nights ? addDays(s.start, place.day) : null;
}
export function placesOn(trip, route, date) {
  return list(trip.places).filter((p) => placeDate(p, route) === date).sort((a, b) => (a.pos ?? 0) - (b.pos ?? 0));
}
export function stayDates(stay, route) {
  const s = route.byId[stay.stopId];
  if (!s) return null;
  const from = Math.max(0, stay.from | 0);
  const n = stay.nights == null ? s.nights - from : stay.nights;
  return { in: addDays(s.start, from), out: addDays(s.start, from + n), nights: n, over: from + n > s.nights || n < 1, stop: s };
}

// ---- mutations (each edits the given draft trip) ----
function renumber(trip, ids) { ids.forEach((id, i) => { trip.stops[id].order = i; }); }
export function addStop(trip, stop, at) {
  trip.stops ||= {};
  const ids = activeStops(trip).map((s) => s.id);
  const id = uid();
  trip.stops[id] = { nights: 2, ...stop };
  ids.splice(at ?? ids.length, 0, id);
  renumber(trip, ids);
  return id;
}
export function moveStop(trip, id, to) {
  const ids = activeStops(trip).map((s) => s.id);
  const i = ids.indexOf(id);
  if (i < 0) return;
  ids.splice(i, 1);
  ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
  renumber(trip, ids);
}
export function setNights(trip, id, n) { trip.stops[id].nights = Math.max(0, Math.min(MAX_NIGHTS, Math.round(n) || 0)); }
// Removing keeps the city and its places parked, so it can be switched back on.
export function removeStop(trip, id) {
  trip.stops[id].removed = true;
  renumber(trip, activeStops(trip).map((s) => s.id));
}
export function restoreStop(trip, id) {
  const ids = activeStops(trip).map((s) => s.id);
  delete trip.stops[id].removed;
  renumber(trip, [...ids, id]);
}
export function deleteStop(trip, id) {
  delete trip.stops[id];
  for (const k of ['places', 'stays']) for (const [pid, p] of Object.entries(trip[k] || {})) if (p.stopId === id) delete trip[k][pid];
}
// Put a place on a date at an index (or date=null for the ideas list).
export function movePlace(trip, id, date, index, nearest) {
  const p = trip.places[id];
  if (!date) { p.day = null; return; }
  const route = buildRoute(trip);
  const day = route.days.find((d) => d.date === date);
  if (!day || !day.covering.length) return;
  let stop = day.covering.find((s) => s.id === p.stopId);
  if (!stop) stop = nearest ? nearest(p, day.covering) : day.covering.at(-1);
  p.stopId = stop.id;
  p.day = diffDays(stop.start, date);
  const others = placesOn(trip, route, date).filter((x) => x.id !== id);
  others.splice(index ?? others.length, 0, { id });
  others.forEach((x, i) => { trip.places[x.id].pos = i; });
}
