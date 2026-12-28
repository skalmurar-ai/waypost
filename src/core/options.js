// Route options: several saved versions of one trip that share the same cities, places, hotels and flights.
// Each option keeps only what differs: nights, city order, and which day each place is on.
// The rest of the app works on a "view" with the chosen option applied, and edits are routed back to
// that option. So an offline edit to A can never land in B, even if another device switched meanwhile.
import { diffTrip, applyDiff } from './diff.js';
import { buildRoute, list } from './route.js';
import { addDays, diffDays, fmtRange } from './dates.js';

const FIELDS = { stops: ['nights', 'order', 'removed'], places: ['stopId', 'day', 'pos', 'time', 'dur'] };
const EMPTY = { removed: false, day: null, time: null, dur: null, pos: 0, order: 0, nights: 0, stopId: null };
export const optionList = (trip) => Object.entries(trip.options || {}).map(([id, o]) => ({ id, ...o })).filter((o) => o.name).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const optionOf = (trip) => (trip.options?.[trip.option]?.name ? trip.option : optionList(trip)[0]?.id || null);

const views = new WeakMap();
/** The trip as it looks with one option applied (the chosen one unless another is named). */
export function viewOf(raw, id = optionOf(raw)) {
  if (!id || !raw.options?.[id]) return raw;
  let byId = views.get(raw);
  if (!byId) views.set(raw, byId = {});
  return byId[id] ||= overlay(raw, id);
}
function overlay(raw, id) {
  const t = { ...raw, option: id };
  for (const [coll, fields] of Object.entries(FIELDS)) {
    const plan = raw.options[id].plan?.[coll] || {};
    t[coll] = { ...raw[coll] };
    for (const [eid, over] of Object.entries(plan)) {
      if (!t[coll][eid]) continue;
      const e = { ...t[coll][eid] };
      for (const f of fields) if (f in over) { if ((over[f] === null && f !== 'day') || over[f] === false) delete e[f]; else e[f] = over[f]; }
      t[coll][eid] = e;
    }
  }
  return t;
}
const pick = (coll, e) => Object.fromEntries(FIELDS[coll].map((f) => [f, e[f] ?? EMPTY[f]]));
export const planOf = (trip) => Object.fromEntries(Object.keys(FIELDS).map((c) => [c, Object.fromEntries(Object.entries(trip[c] || {}).map(([id, e]) => [id, pick(c, e)]))]));

/** Turns edits made on a view into edits of the stored trip. */
export function toStored(raw, changes) {
  const id = optionOf(raw);
  if (!id) return changes;
  const moved = changes.flatMap((ch) => {
    const [coll, eid, field] = ch.path;
    if (!FIELDS[coll]) return [ch];
    const at = ['options', id, 'plan', coll, eid];
    if (field) return FIELDS[coll].includes(field) ? [{ path: [...at, field], value: ch.value ?? EMPTY[field] }] : [ch];
    if (ch.value === undefined) return [ch];
    // Something new: it belongs to this option's plan, and waits unplanned in the others.
    const base = { ...ch.value };
    for (const f of FIELDS[coll]) if (f !== 'stopId') delete base[f];
    if (coll === 'stops') base.removed = true; else base.day = null;
    return [{ path: [coll, eid], value: base }, { path: at, value: pick(coll, ch.value) }];
  });
  return diffTrip(raw, applyDiff(raw, moved));
}
// ---- edits on a draft ----
export function addOption(t, name) {
  t.options ||= {};
  const have = optionList(t);
  const plan = planOf(t);
  if (!have.length) t.options.a = { name: 'A', order: 0, plan };
  const n = Math.max(1, have.length);
  let key = 'b';
  for (let i = n; t.options[key]; i++) key = 'o' + i + Date.now().toString(36);
  // The first letter nobody is using, so deleting A and saving again never makes two Bs.
  const used = optionList(t).map((o) => o.name), letter = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((x) => !used.includes(x)) || String(n + 1);
  t.options[key] = { name: name || letter, order: (have.at(-1)?.order ?? 0) + 1, plan: structuredClone(plan) };
  t.option = key;
  return key;
}
export function dropOption(t, id) {
  delete t.options[id];
  if (t.option === id) t.option = optionList(t)[0]?.id;
}
/** Cities still on the route of some other option. */
export const usedElsewhere = (raw, stopId) => optionList(raw).filter((o) => o.id !== optionOf(raw) && viewOf(raw, o.id).stops[stopId] && !viewOf(raw, o.id).stops[stopId].removed).map((o) => o.name);

/** Starts the trip on another day by giving the first city more or fewer nights. Every other date, and every planned day, stays put. */
export function stretchStart(t, date, { stays = [], flights = [] } = {}) {
  const d = diffDays(date, t.startDate), old = t.startDate, cur = optionOf(t);
  const fix = (stops, places) => {
    const [id, first] = Object.entries(stops || {}).filter(([, s]) => !s.removed).sort((a, b) => (a[1].order ?? 0) - (b[1].order ?? 0) || (a[0] < b[0] ? -1 : 1))[0] || [];
    if (!id) return null;
    first.nights = Math.max(0, first.nights + d);
    for (const p of Object.values(places || {})) if (p.stopId === id && p.day != null) p.day = p.day + d < 0 ? null : p.day + d;
    return id;
  };
  const id = fix(t.stops, t.places);
  for (const [k, o] of Object.entries(t.options || {})) if (k !== cur) fix(o.plan?.stops, o.plan?.places);
  // A hotel that begins later in the city keeps its dates; one that begins on the first day grows or shrinks with it.
  for (const h of Object.values(t.stays || {})) if (h.stopId === id) { if (h.from > 0) h.from = Math.max(0, h.from + d); else if (h.nights > 0) h.nights = Math.max(1, h.nights + d); }
  for (const k of stays) if (t.stays[k]?.bookedFrom === old) t.stays[k].bookedFrom = date;
  for (const k of flights) for (const f of ['depDate', 'arrDate']) if (t.flights[k]?.[f]) t.flights[k][f] = addDays(t.flights[k][f], -d);
  t.startDate = date;
}

/** Says why an edit may not go ahead: it would move the dates of a locked city. `free` is a city the person is changing on purpose. */
export function lockBroken(before, after, free) {
  const a = buildRoute(before), b = buildRoute(after);
  for (const s of list(before.stops)) {
    if (s.id === free || !s.locked || s.removed || !after.stops[s.id]?.locked) continue;
    const x = a.byId[s.id], y = b.byId[s.id];
    if (!y || x.start !== y.start || x.end !== y.end) return `${s.name} is locked to ${fmtRange(x.start, x.end)}. Unlock it in “Edit route” first.`;
  }
  return null;
}
