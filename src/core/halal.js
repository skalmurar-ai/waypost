import { isDate, diffDays, today } from './dates.js';
export const isFood = (p) => p.type === 'food' || p.type === 'cafe';
export const HALAL_METHODS = {
  certifier: 'Halal certifier’s list',
  website: 'Restaurant’s own website',
  asked: 'Asked the restaurant',
  seen: 'Saw the certificate there',
};
// Confirmed needs a real source AND a date. Community map tags alone never count.
export function halalStatus(p, now = today()) {
  const h = p.halal || {};
  const needsUrl = h.method === 'certifier' || h.method === 'website';
  const ok = h.confirmed && HALAL_METHODS[h.method] && isDate(h.checked) && h.checked <= now && (!needsUrl || h.url);
  return {
    confirmed: !!ok,
    label: ok ? 'Halal confirmed' : 'Unconfirmed',
    source: ok ? HALAL_METHODS[h.method] : h.source || 'No halal source found',
    url: h.url || null,
    checked: isDate(h.checked) ? h.checked : null,
    stale: !!ok && diffDays(h.checked, now) > 365,
  };
}
