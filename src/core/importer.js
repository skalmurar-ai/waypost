import { blockedReason, findBookingRef, safeUrl } from './safety.js';
import { isDate } from './dates.js';
import { COLLECTIONS } from './diff.js';
import { optionList } from './options.js';
import { CURRENCIES, isAmount } from './money.js';
// Cleans a trip file before it is let in: known shapes only, house rules applied.
export function cleanTrip(raw) {
  if (!raw || typeof raw !== 'object' || !raw.name || !isDate(raw.startDate)) throw new Error('This file is not a trip saved from this app.');
  const dropped = [];
  const scrub = (v, where) => {
    if (typeof v === 'string') {
      if (findBookingRef(v)) { dropped.push(`${where}: a booking reference was left out`); return ''; }
      return v.slice(0, 4000);
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (typeof v === 'boolean' || v === null) return v;
    if (Array.isArray(v)) return v.slice(0, 200).map((x) => scrub(x, where));
    if (typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x, where)]));
    return null;
  };
  const t = { name: scrub(String(raw.name), 'name') || 'Trip', startDate: raw.startDate, dayStart: /^\d\d:\d\d$/.test(raw.dayStart) ? raw.dayStart : '09:00' };
  for (const c of COLLECTIONS) {
    t[c] = {};
    for (const [id, v] of Object.entries(raw[c] || {})) {
      if (!v || typeof v !== 'object') continue;
      if (c === 'places') { const why = blockedReason(v); if (why) { dropped.push(`${v.name}: left out because ${why}`); continue; } }
      // ids and machine-made URLs/keys are not free text, so only text a person typed is scrubbed
      const clean = {};
      for (const [k, x] of Object.entries(v)) {
        if (['no', 'osm', 'stopId', 'bookedFrom', 'bookedTo', 'depDate', 'arrDate', 'pickupDate', 'dropDate', 'phone'].includes(k)) clean[k] = typeof x === 'string' ? x.slice(0, 60) : x;
        else if (k === 'url' || k === 'hoursUrl' || k === 'parkingUrl' || k === 'bookingUrl') { const u = x && safeUrl(x); if (u) clean[k] = u; }
        else clean[k] = scrub(x, v.name || id);
      }
      if ('full' in clean && !(isAmount(clean.full) && isAmount(clean.cost) && clean.full > clean.cost)) delete clean.full;
      if ('cost' in clean || 'cur' in clean) { if (!isAmount(clean.cost)) { delete clean.cost; delete clean.cur; } else if (!CURRENCIES.includes(clean.cur)) delete clean.cur; }
      if (c === 'costs' && (!clean.name || clean.cost === undefined)) continue;
      if (clean.halal?.url) clean.halal.url = safeUrl(clean.halal.url) || undefined;
      t[c][id] = JSON.parse(JSON.stringify(clean));
    }
  }
  if (CURRENCIES.includes(raw.cur)) t.cur = raw.cur;
  if (raw.also === '' || CURRENCIES.includes(raw.also)) t.also = raw.also;
  for (const [k, r] of Object.entries(raw.rates || {})) if (/^[A-Z]{3}_[A-Z]{3}$/.test(k) && k.split('_').every((x) => CURRENCIES.includes(x)) && typeof r === 'number' && r > 0 && r < 1e6) (t.rates ||= {})[k] = r;
  if (typeof raw.money?.src === 'string') {
    const map = (m, ok) => Object.fromEntries(Object.entries(m || {}).filter(([k, v]) => /^[\w-]{1,80}$/.test(k) && typeof v === 'string' && ok.test(v)).slice(0, 5000));
    t.money = { src: raw.money.src.slice(0, 80), got: map(raw.money.got, /^\w{1,12}$/), keep: map(raw.money.keep, /^(add|skip|b:(stays|flights|cars):[\w*-]{1,80})$/) };
  }
  if (raw.people > 0) t.people = Math.min(99, Math.round(+raw.people) || 1);
  for (const [id, o] of Object.entries(raw.options || {}).slice(0, 12)) {
    if (!o?.name) continue;
    const plan = {};
    for (const c of ['stops', 'places']) {
      plan[c] = {};
      for (const [eid, v] of Object.entries(o.plan?.[c] || {})) if (t[c][eid]) plan[c][eid] = c === 'stops'
        ? { nights: v.nights | 0, order: v.order | 0, removed: !!v.removed }
        : { stopId: String(v.stopId), day: Number.isInteger(v.day) ? v.day : null, pos: v.pos | 0, time: /^\d\d:\d\d$/.test(v.time) ? v.time : null, dur: v.dur > 0 ? Math.round(v.dur) : null };
    }
    (t.options ||= {})[id] = { name: scrub(String(o.name), 'option').slice(0, 40), order: o.order | 0, plan };
  }
  if (t.options) t.option = t.options[raw.option] ? raw.option : optionList(t)[0]?.id;
  return { trip: t, dropped };
}
