// Dates are plain 'YYYY-MM-DD' strings and times 'HH:MM', always local to the place.
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const utc = (s) => new Date(s + 'T00:00:00Z');
export function addDays(s, n) {
  const d = utc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
const f = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o });
const SHORT = f({ weekday: 'short', day: 'numeric', month: 'short' });
const DM = f({ day: 'numeric', month: 'short' });
const LONG = f({ weekday: 'long', day: 'numeric', month: 'long' });
const DMY = f({ day: 'numeric', month: 'short', year: 'numeric' });
export const fmtShort = (s) => (isDate(s) ? SHORT.format(utc(s)).replace(',', '') : '');
export const fmtDM = (s) => (isDate(s) ? DM.format(utc(s)) : '');
export const fmtLong = (s) => (isDate(s) ? LONG.format(utc(s)) : '');
export const fmtDMY = (s) => (isDate(s) ? DMY.format(utc(s)) : '');
export function fmtRange(a, b) {
  if (!isDate(a)) return '';
  if (a === b) return fmtDM(a);
  return a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${fmtDM(b)}` : `${fmtDM(a)} – ${fmtDM(b)}`;
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const toMin = (t) => (/^\d{1,2}:\d{2}$/.test(t || '') ? +t.split(':')[0] * 60 + +t.split(':')[1] : null);
export function toTime(m) {
  const x = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
}
export function fmtDur(m) {
  m = Math.round(m);
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}
let islamic;
export function isRamadan(s) {
  try {
    islamic ||= new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { month: 'numeric', timeZone: 'UTC' });
    return parseInt(islamic.format(utc(s)), 10) === 9;
  } catch { return false; }
}
