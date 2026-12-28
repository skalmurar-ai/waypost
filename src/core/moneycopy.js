// Decides what to copy from Money Tracker, a separate app of the same owner that logs trip spending.
// A copied entry always gets the same id here, so copying again, or from two devices at once, can never make a second one.
// Anything that is already in the trip under another name (typed by hand, or a hotel, flight or car price) is held back and shown.
import { list } from './route.js';
import { alsoCur, convert, isAmount, mainCur, owed, ratePair } from './money.js';
import { isDate } from './dates.js';
import { findBookingRef } from './safety.js';

export const COPY = 'mt_';
const KIND = { food: 'food', transport: 'transport', shopping: 'shopping' };
const LABEL = { food: 'Food', transport: 'Transport', shopping: 'Shopping', other: 'Other spending' };
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619) >>> 0; return h.toString(36); };

/** One stored entry as this app understands it, or null if it is not real trip spending. Amounts are stored in hundredths. */
export function readEntry(t) {
  if (t?.type !== 'tripcost' || !t.id || !(t.amount > 0) || !Number.isFinite(t.amount)) return null;
  const foreign = typeof t.cur === 'string' && t.orig > 0, note = String(t.note || '').trim(), cat = LABEL[t.cat] ? t.cat : 'other';
  const e = { id: String(t.id), aed: t.amount / 100, cost: (foreign ? t.orig : t.amount) / 100, cur: foreign ? t.cur : 'AED', cat, note, date: isDate(t.date) ? t.date : undefined, at: Number(t.created) || 0 };
  if (!isAmount(e.cost)) return null;
  e.name = note && !findBookingRef(note) ? note.slice(0, 80) : LABEL[cat];
  e.sig = hash([e.cost, e.cur, cat, e.date, note].join('|'));
  return e;
}
/** Which Money Tracker trip belongs to this one. Returns null when that is not clear, so the person can choose. */
export function pickTrip(trips, route, saved) {
  if (saved) return trips.find((t) => t.id === saved) || null;
  const dated = trips.filter((t) => t.start || t.end), over = dated.filter((t) => (t.start || t.end) <= route.end && (t.end || t.start) >= route.start);
  if (over.length === 1) return over[0];
  if (over.length) return null;
  const open = trips.filter((t) => !t.start && !t.end && !t.closed);
  return open.length === 1 ? open[0] : null;
}

const WORDS = {
  stays: /\b(hotels?|hostels?|apartments?|accommodation|airbnb|lodging|guest ?house|rooms?|stays?)\b/,
  flights: /\b(flights?|airfare|plane tickets?|air tickets?)\b/,
  cars: /\b(car|car rental|rental car|car hire)\b/,
};
// Things bought at a hotel or for a car are spending of their own, not the booking.
const EXTRA = /\b(parking|park|garage|breakfast|lunch|dinner|food|snacks?|minibar|taxi|uber|bolt|transfer|bus|train|metro|tram|tips?|laundry|tax|spa|sauna|luggage|baggage|bags?|seats?|fuel|petrol|gas|diesel|charging|wash|tolls?|vignette|service|fine)\b/;
const nameOf = { stays: (x) => x.name, flights: (x) => x.no, cars: (x) => x.company };
const why = { stays: 'hotels', flights: 'flights', cars: 'car' };

/**
 * Compares Money Tracker's entries with the trip.
 * keep remembers decisions per entry: 'add' (copy it anyway), 'skip' (leave it out), 'b:stays:id' (it is part of that booking).
 */
export function planCopy(trip, src, entries) {
  const got = trip.money?.got || {}, keep = trip.money?.keep || {}, cur = mainCur(trip), curOf = (x) => x.cur || cur;
  const srcRate = src.currency && src.rate > 0 ? src.rate / 10000 : null;
  const inAed = (n, c) => (c === 'AED' ? n : convert(trip, n, c, 'AED') ?? (c === src.currency && srcRate ? n * srcRate : null));
  // The same money? Exact in one currency; across currencies, banks and dates move the rate by a few percent.
  const near = (e, parts) => {
    const n = parts.reduce((s, p) => s + p.n, 0);
    if (!parts.length || !n) return false;
    if (parts.every((p) => p.c === e.cur)) return Math.abs(n - e.cost) <= (n < 100 ? 0.011 : 1);
    const aed = parts.map((p) => inAed(p.n, p.c));
    return !aed.includes(null) && Math.abs(aed.reduce((s, x) => s + x, 0) - e.aed) <= e.aed * 0.04;
  };
  const priced = (g) => list(trip[g]).filter((x) => !(g === 'stays' && x.idea)), paid = (x) => (x.cost > 0 ? [{ n: x.cost, c: curOf(x) }] : []);
  const mine = list(trip.costs).filter((c) => !c.id.startsWith(COPY)), taken = new Set();
  const cities = new Set(list(trip.stops).map((s) => plain(s.name)));
  const booking = (g, x, more) => { taken.add(`${g}:${x.id}`); return { ref: `b:${g}:${x.id}`, group: g, id: x.id, text: `Already in your ${why[g]}: ${nameOf[g](x)}`, ...more }; };
  const rest = (g, x) => booking(g, x, { rest: owed(x) > 0, text: owed(x) > 0 ? `Looks like the rest of ${nameOf[g](x)}` : `Already in your ${why[g]}: ${nameOf[g](x)}` });
  const some = (list) => { let sets = [[]]; for (const x of list.slice(0, 10)) sets = sets.concat(sets.map((s) => [...s, x])); return sets.filter((s) => s.length > 1); };

  const match = (e) => {
    const [, g0, id0] = (keep[e.id] || '').match(/^b:(\w+):(.+)$/) || [];
    if (g0 && id0 === '*' && priced(g0).some((x) => x.cost > 0)) return { ref: keep[e.id], group: g0, text: `Already in your ${why[g0]}` };
    if (g0 && trip[g0]?.[id0]?.cost > 0) { const x = { id: id0, ...trip[g0][id0] }; return near(e, [{ n: owed(x), c: curOf(x) }]) && !near(e, paid(x)) ? rest(g0, x) : booking(g0, x); }
    const note = plain(e.note), groups = { other: ['stays', 'flights', 'cars'], transport: ['flights', 'cars'] }[e.cat] || [];
    for (const g of EXTRA.test(note) ? [] : groups) {
      const all = priced(g), has = all.filter((x) => x.cost > 0);
      const named = note.length > 3 && !cities.has(note) ? all.find((x) => { const n = plain(nameOf[g](x)); return n.length > 3 && (` ${n} `.includes(` ${note} `) || ` ${note} `.includes(` ${n} `)); }) : null;
      if (note && !named && !WORDS[g].test(note)) continue;
      const from = named ? has.filter((x) => x.id === named.id) : has;
      const free = from.find((x) => !taken.has(`${g}:${x.id}`) && near(e, paid(x)));
      if (free) return booking(g, free);
      const left = from.find((x) => owed(x) > 0 && near(e, [{ n: owed(x), c: curOf(x) }]));
      if (left) return rest(g, left);
      const whole = { ref: `b:${g}:*`, group: g, text: `Already in your ${why[g]}` };
      // Without a note only the full total counts as a match; a note like “Hotels” may cover any of them.
      if (!named && has.length > 1 && (note ? some(has).some((s) => near(e, s.flatMap(paid))) : near(e, has.flatMap(paid)))) return whole;
      if (note && !/\bdeposit\b/.test(note) && has.length && has.length === (named ? 1 : all.length)) return named ? booking(g, from[0], { unsure: true, text: `Looks like ${nameOf[g](named)}, which has a different price here` }) : { ...whole, unsure: true, text: `Looks like your ${why[g]}, but the amount is different` };
    }
    if (!note && e.cat === 'other') { const all = ['stays', 'flights', 'cars'].flatMap((g) => priced(g).flatMap(paid)); if (all.length > 1 && near(e, all)) return { ref: 'b:stays:*', group: 'stays', text: 'Already in your bookings' }; }
    const day = (a, b) => !a || !b || Math.abs(Date.parse(a) - Date.parse(b)) <= 864e5;
    const kind = (k) => !KIND[k] || !KIND[e.cat] || k === e.cat;
    const same = mine.filter((c) => !taken.has(c.id) && kind(c.kind) && day(c.date, e.date) && near(e, paid(c))).sort((a, b) => (b.date === e.date) - (a.date === e.date))[0];
    if (same) { taken.add(same.id); return { text: `You already added “${same.name}”` }; }
    return null;
  };

  const add = [], change = [], drop = [], held = [], remember = {};
  const order = [...entries].sort((a, b) => /^b:/.test(keep[b.id] || '') - /^b:/.test(keep[a.id] || '') || (a.date || '').localeCompare(b.date || '') || a.at - b.at);
  for (const e of order) {
    const here = trip.costs?.[COPY + e.id], k = keep[e.id];
    if (k === 'skip' || (!here && got[e.id])) { if (here) drop.push(e.id); if (k !== 'skip') remember[e.id] = 'skip'; held.push({ e, text: 'You removed this one' }); continue; }
    const m = k === 'add' ? null : match(e);
    if (m) { held.push({ e, ...m }); if (m.ref && m.ref !== k) remember[e.id] = m.ref; if (here) drop.push(e.id); continue; }
    if (!here) add.push(e); else if (got[e.id] !== e.sig) change.push(e);
  }
  // Deleted in Money Tracker: the copy goes too. An empty answer is never taken as “everything was deleted”.
  const ids = new Set(entries.map((e) => e.id)), gone = entries.length ? Object.keys(got).filter((id) => !ids.has(id)) : [];
  return { src, add, change, drop: [...drop, ...gone.filter((id) => trip.costs?.[COPY + id])], forget: gone, held, remember };
}
// The person already typed their own bank's rate over there, so it does not have to be typed again.
function rateFrom(src, t) {
  if (!src.currency || src.currency === 'AED' || !(src.rate > 0) || ![mainCur(t), alsoCur(t), ...list(t.costs).map((c) => c.cur)].includes('AED')) return null;
  const { base, key } = ratePair(src.currency, 'AED');
  return base === src.currency && !(t.rates?.[key] > 0) ? { key, rate: src.rate / 10000 } : null;
}
export const nothingToDo = (p, trip) => !rateFrom(p.src, trip) && !p.add.length && !p.change.length && !p.drop.length && !p.forget.length && !Object.keys(p.remember).length && trip.money?.src === p.src.id;

/** Records the person's own choice for one entry. Forgetting that it was copied before lets “add” bring it back once. */
export function choose(t, id, value) {
  t.money ||= {}; (t.money.keep ||= {})[id] = value;
  if (value === 'add' && t.money.got) delete t.money.got[id];
}
/** Applies a plan to a draft of the trip. */
export function applyCopy(t, p) {
  t.money ||= {}; t.money.src = p.src.id; const got = t.money.got ||= {}, keep = t.money.keep ||= {};
  t.costs ||= {};
  for (const e of [...p.add, ...p.change]) {
    t.costs[COPY + e.id] = { name: e.name, kind: KIND[e.cat] || 'other', cost: e.cost, cur: e.cur, date: e.date, added: e.at || Date.now() };
    if (!e.date) delete t.costs[COPY + e.id].date;
    got[e.id] = e.sig;
  }
  for (const id of p.drop) { delete t.costs[COPY + id]; delete got[id]; }
  for (const id of p.forget) { delete got[id]; delete keep[id]; }
  Object.assign(keep, p.remember);
  const r = rateFrom(p.src, t);
  if (r) (t.rates ||= {})[r.key] = r.rate;
}
