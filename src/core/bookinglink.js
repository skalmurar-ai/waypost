// Reads what a pasted Booking.com message or link gives away: hotel name, country and dates.
// The page itself is never opened, because Booking.com does not let other apps read it.
import { isDate, diffDays } from './dates.js';
import { activeStops, buildRoute } from './route.js';
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);
const SMALL = new Set(['am', 'an', 'der', 'den', 'im', 'in', 'of', 'by', 'and', 'und', 'at', 'the', 'de', 'la', 'le']);

export function readBooking(text) {
  const s = String(text || '').trim();
  let u = null;
  try { u = new URL((s.match(/(?<![\w./-])(?:https?:\/\/)?(?:[a-z-]+\.)?booking\.com\/\S+/i) || [''])[0].replace(/^(?!https?:)/i, 'https://')); } catch { return null; }
  if (!/(^|\.)booking\.com$/i.test(u.hostname)) return null;
  // Only the hotel's own page is kept. A booking or confirmation page can hold a booking number and PIN.
  const m = u.pathname.match(/\/hotel\/([a-z]{2})\/([a-z0-9-]+)(?:\.[a-z-]+)?\.html$/i), short = u.pathname.match(/^\/(Share-[A-Za-z0-9]+)$/);
  const said = s.match(/check out\s+(.+?)\s+on booking\.com/i)?.[1];
  const slug = m && m[2].split('-').map((w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ');
  const inn = u.searchParams.get('checkin'), out = u.searchParams.get('checkout');
  const dated = m && isDate(inn) && isDate(out) && diffDays(inn, out) > 0;
  return {
    name: (said || slug || '').slice(0, 120), cc: m?.[1].toLowerCase(),
    url: m ? `https://www.booking.com/hotel/${m[1].toLowerCase()}/${m[2]}.html` : short ? `https://www.booking.com/${short[1]}` : undefined,
    ...(dated ? { in: inn, out } : {}),
  };
}
/** Which city on the route the link is for, and which nights there. */
export function fitStay(trip, link, fallback) {
  const route = buildRoute(trip), stops = activeStops(trip).map((x) => route.byId[x.id]);
  const named = stops.find((x) => words(x.name).every((w) => words(link.name).includes(w)));
  const dated = link.in && stops.find((x) => x.start <= link.in && link.in < x.end);
  const stop = dated || named || route.byId[fallback];
  const known = !!(dated || named);
  if (!link.in) return { stopId: stop?.id, known };
  if (!dated) return { stopId: stop?.id, known, clash: true };
  const from = diffDays(dated.start, link.in), nights = diffDays(link.in, link.out);
  if (from + nights > dated.nights) return { stopId: dated.id, known, clash: true };
  return { stopId: dated.id, known, from, nights: from === 0 && nights === dated.nights ? null : nights };
}
// Booking.com names are long; map names are short. Words that say nothing about which hotel it is:
const FILLER = new Set(['premium', 'apartments', 'apartment', 'city', 'centre', 'center', 'contactless', 'check', 'in', 'self', '24h', 'hotel', 'the', 'by', 'and', 'free', 'parking', 'luxury', 'central', 'rooms', 'suites', 'with', 'near', 'downtown', 'aparthotel']);
const core = (name, city) => { const skip = new Set(words(city || '')); return words(name).filter((w) => !FILLER.has(w) && !skip.has(w)); };
/** Shorter and shorter names to try on the map. */
export function namesToTry(name, city) {
  const first = name.split(/\s+[-–|]\s+|,|\(/)[0].trim(), c = core(name, city);
  const seen = new Set();
  return [name, first, c.join(' '), c.slice(0, 2).join(' ')].filter((x) => { const k = words(x).join(' '); return k.length > 2 && !seen.has(k) && seen.add(k); });
}
/** True when a map result is plainly the same hotel: no telling word of its name is missing from the booking name, and one shared word is not enough when there are more. */
export function sameHotel(name, found, city) {
  const a = core(name, city), b = core(found, city);
  return b.length >= Math.min(2, a.length) && b.length > 0 && b.every((w) => a.includes(w)) && b.includes(a[0]);
}
