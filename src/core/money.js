// What has been paid so far: `cost` is money already spent. `full` is only there when more is still owed.
// Prices sit on the hotel, flight or car they belong to; everything else is in trip.costs.
import { list } from './route.js';
// Usually strongest first, so a rate always reads the natural way round: 1 EUR = 4.30 AED.
export const CURRENCIES = ['GBP', 'CHF', 'EUR', 'USD', 'SGD', 'AED', 'QAR', 'SAR', 'THB', 'TRY', 'INR', 'JPY'];
export const KINDS = { food: 'Food', activity: 'Activities and tickets', transport: 'Fuel, parking and transport', shopping: 'Shopping', other: 'Other' };
const MAX = 1e8;
export const isAmount = (x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= MAX;
export const mainCur = (trip) => (CURRENCIES.includes(trip.cur) ? trip.cur : 'EUR');
/** A second currency shown under every amount: the trip's own choice, or the owner's home currency from config.js. '' turns it off. */
export const alsoCur = (trip, home = globalThis.WAYPOST_CONFIG?.home) => { const c = trip.also ?? home; return CURRENCIES.includes(c) && c !== mainCur(trip) ? c : null; };
const curOf = (trip, x) => (CURRENCIES.includes(x.cur) ? x.cur : mainCur(trip));

/** Reads 1,234.50 and 1.234,50 and 412,5. Returns null when empty; throws when it is not an amount. */
export function parseAmount(text) {
  let s = String(text ?? '').replace(/[\s'’\u00a0]/g, '');
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) throw new Error('Price: type only the number, like 412.50.');
  // The last separator marks the cents only when one or two digits follow it.
  const m = s.match(/^(.*)[.,](\d{1,2})$/), whole = m ? m[1] : s;
  if (/[.,]/.test(whole) && !/^\d{1,3}([.,]\d{3})+$/.test(whole)) throw new Error('Price: type only the number, like 412.50.');
  const n = Number(`${whole.replace(/[.,]/g, '')}.${m ? m[2] : 0}`);
  if (!isAmount(n)) throw new Error('Price: that number is too large.');
  return n;
}
export function fmtMoney(n, cur) {
  const v = Math.round(n * 100) / 100, digits = Number.isInteger(v) ? 0 : 2;
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}
/** The stored key for a pair of currencies, and which one is the “1” side. */
export function ratePair(a, b) {
  const [base, quote] = [a, b].sort((x, y) => CURRENCIES.indexOf(x) - CURRENCIES.indexOf(y));
  return { base, quote, key: `${base}_${quote}` };
}
export function convert(trip, n, from, to) {
  if (from === to) return n;
  const { base, key } = ratePair(from, to), r = trip.rates?.[key];
  return r > 0 ? (from === base ? n * r : n / r) : null;
}
/** What is still owed on one thing, in its own currency. */
export const owed = (x) => (isAmount(x.full) && x.full > (isAmount(x.cost) ? x.cost : 0) ? Math.round((x.full - (isAmount(x.cost) ? x.cost : 0)) * 100) / 100 : 0);
/** Adds everything up. Hotels that are only ideas never count. Amounts without an exchange rate are kept apart, never guessed. */
export function spending(trip) {
  const cur = mainCur(trip);
  const row = (group, x, name) => ({ id: x.id, group, name, item: x, cost: isAmount(x.cost) ? x.cost : owed(x) ? 0 : null, left: owed(x), cur: curOf(trip, x) });
  const rows = [
    ...list(trip.stays).filter((h) => !h.idea).map((h) => row('stays', h, h.name)),
    ...list(trip.flights).map((f) => row('flights', f, f.no)),
    ...list(trip.cars).map((c) => row('cars', c, c.company)),
    ...list(trip.costs).map((c) => row('costs', c, c.name)),
  ];
  const add = (some, field = 'cost') => {
    let total = 0; const apart = {};
    for (const r of some) {
      if (!r[field]) continue;
      const v = convert(trip, r[field], r.cur, cur);
      if (v === null) apart[r.cur] = (apart[r.cur] || 0) + r[field]; else total += v;
    }
    return { total, apart, some: some.some((r) => r.cost !== null) };
  };
  const groups = [['stays', 'Hotels'], ['flights', 'Flights'], ['cars', 'Car']].map(([k, label]) => ({ k, label, ...add(rows.filter((r) => r.group === k)) }));
  for (const [k, label] of Object.entries(KINDS)) groups.push({ k, label, ...add(rows.filter((r) => r.group === 'costs' && (KINDS[r.item.kind] ? r.item.kind : 'other') === k)) });
  const left = add(rows, 'left'), paid = add(rows), both = { ...paid.apart };
  for (const [c, n] of Object.entries(left.apart)) both[c] = (both[c] || 0) + n;
  return { cur, rows, left, owing: rows.some((r) => r.left > 0), full: { total: paid.total + left.total, apart: both }, groups: groups.filter((g) => g.some), ...add(rows), others: [...new Set(rows.filter((r) => (r.cost || r.left) && r.cur !== cur).map((r) => r.cur))] };
}
/** The same sum in the second currency, or null when a rate is missing. Never a guess. */
export function inAlso(trip, { total, apart }) {
  const to = alsoCur(trip), n = to && !Object.keys(apart).length ? convert(trip, total, mainCur(trip), to) : null;
  return n === null ? null : fmtMoney(n, to);
}
/** “€812 + AED 300” when some amounts could not be converted. */
export const sumText = ({ total, apart }, cur) => {
  const extra = Object.entries(apart).map(([c, n]) => fmtMoney(n, c));
  return [...(total || !extra.length ? [fmtMoney(total, cur)] : []), ...extra].join(' + ');
};
