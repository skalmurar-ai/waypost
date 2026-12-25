import OpeningHours from 'opening_hours';
import { addDays, toTime, toMin } from './dates.js';

// Holiday lookup is plugged in at runtime so its data can load after first paint.
let holidayFn = () => null;
export const setHolidayProvider = (fn) => { holidayFn = fn; cache.clear(); };
export const holidayName = (cc, date, lon) => (cc ? holidayFn(cc, date, lon) : null);

const cache = new Map();
const at = (s, h = 0) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, h); };

// Public-holiday rules are evaluated here against our own calendar: the parser only knows some countries.
function splitHolidayRules(raw) {
  const normal = [];
  let ph = null;
  for (const rule of raw.split(';').map((r) => r.trim()).filter(Boolean)) {
    if (!/\bPH\b/.test(rule)) { if (!/^SH\b/.test(rule)) normal.push(rule); continue; }
    const rest = rule.replace(/\b(?:[A-Z][a-z](?:-[A-Z][a-z])?|PH|SH)(?:\s*,\s*)?/g, '').trim();
    ph = /\b(off|closed)\b/i.test(rest) ? 'off' : `Mo-Su ${rest}`;
    const without = rule.replace(/\s*,\s*PH\b|\bPH\s*,\s*/g, '').trim();
    if (!/\bPH\b/.test(without)) normal.push(without);
  }
  return { normal: normal.join('; '), ph };
}
function evaluate(value, date, loc) {
  const oh = new OpeningHours(value, { lat: loc.lat ?? 0, lon: loc.lon ?? 0, address: { country_code: loc.cc || 'gb', state: '' } }, { warnings_severity: 0 });
  const day0 = at(date), day1 = at(addDays(date, 1));
  const out = [];
  let maybe = null;
  for (const [a, b, unknown, comment] of oh.getOpenIntervals(at(addDays(date, -1)), at(addDays(date, 2)))) {
    const startsToday = a >= day0 && a < day1;
    const runsThrough = a < day0 && b > at(date, 6);
    if (!startsToday && !runsThrough) continue; // ignores last night's opening running past midnight
    if (unknown) { maybe = comment || 'by arrangement'; continue; }
    const m = (d) => Math.round((d - day0) / 6e4);
    out.push([Math.max(0, m(a)), m(b)]);
  }
  return { intervals: out, maybe };
}
/** state: open | closed | unknown. `holiday` is set when the date is a public holiday. */
export function checkOpen(place, date, cc) {
  const key = [place.hours, (place.closedDates || []).join(), date, cc, place.lat?.toFixed(1), place.lon?.toFixed(1)].join('~');
  const hit = cache.get(key);
  if (hit) return hit;
  const res = compute(place, date, cc);
  if (cache.size > 5000) cache.clear();
  cache.set(key, res);
  return res;
}
function compute(place, date, cc) {
  const holiday = holidayName(cc, date, place.lon);
  if ((place.closedDates || []).includes(date)) return { state: 'closed', intervals: [], holiday, why: 'closed on this date' };
  const raw = (place.hours || '').trim();
  if (!raw) return { state: 'unknown', intervals: [], holiday, why: 'no opening hours found' };
  try {
    const { normal, ph } = splitHolidayRules(raw);
    if (holiday && ph === 'off') return { state: 'closed', intervals: [], holiday, why: `closed for ${holiday}` };
    const value = holiday && ph ? ph : normal;
    if (!value) return { state: 'unknown', intervals: [], holiday, why: 'hours only cover holidays' };
    const r = evaluate(value, date, { lat: place.lat, lon: place.lon, cc });
    if (r.intervals.length) return { state: 'open', intervals: r.intervals, holiday, holidayCovered: !!ph };
    if (r.maybe) return { state: 'unknown', intervals: [], holiday, why: r.maybe };
    return { state: 'closed', intervals: [], holiday, why: 'closed that day' };
  } catch {
    return { state: 'unknown', intervals: [], holiday, why: 'opening hours could not be read' };
  }
}
export const fmtIntervals = (iv) =>
  iv.map(([a, b]) => (a === 0 && b >= 1440 ? 'open 24 hours' : `${toTime(a)}–${toTime(b)}`)).join(', ');

// ---- weekly editor <-> opening_hours text ----
export const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const RANGE = /^\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}$/;
export function weekToHours(week) {
  const parts = [];
  week.forEach((v, i) => {
    const s = (v || '').trim().toLowerCase().replace(/[–—]/g, '-');
    if (!s) return;
    if (/^(closed|off|x)$/.test(s)) return parts.push(`${DAYS[i]} off`);
    if (/^(24h|24 hours|all day|24\/7)$/.test(s)) return parts.push(`${DAYS[i]} 00:00-24:00`);
    const rs = s.split(',').map((r) => r.trim());
    if (!rs.every((r) => RANGE.test(r) && r.split('-').every((t) => toMin(t.trim()) != null && toMin(t.trim()) <= 1440 && +t.trim().split(':')[1] < 60)))
      throw new Error(`${DAY_NAMES[i]}: write times like 09:00-17:00, or “closed”`);
    parts.push(`${DAYS[i]} ${rs.map((r) => r.split('-').map((t) => t.trim().padStart(5, '0')).join('-')).join(',')}`);
  });
  return parts.join('; ');
}
// Shows any supported hours text as seven rows; `exact` is false if seasons/dates would be lost.
export function hoursToWeek(hours) {
  const week = Array(7).fill('');
  if (!hours) return { week, exact: true };
  const exact = !/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|PH|SH|week|easter|sunrise|sunset|20\d\d)\b|["[|]/.test(hours);
  for (let i = 0; i < 7; i++) {
    const r = checkOpen({ hours }, addDays('2024-06-03', i), null);
    week[i] = r.state === 'open' ? r.intervals.map(([a, b]) => `${toTime(a)}-${b === 1440 ? '24:00' : toTime(b)}`).join(', ') : r.state === 'closed' ? 'closed' : '';
  }
  return { week, exact };
}
