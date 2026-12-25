export const hasLoc = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon);
export function distKm(a, b) {
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
const c = (p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
export const legKey = (a, b) => `${c(a)}|${c(b)}`;
// Returns { km, min, est } or { none:true } when the road router found no way through.
export function drive(trip, a, b) {
  if (!hasLoc(a) || !hasLoc(b)) return null;
  const km = distKm(a, b);
  if (km < 0.05) return { km: 0, min: 0, est: false };
  const hit = trip.legs?.[legKey(a, b)];
  if (hit) return hit.none ? { none: true, km } : { km: hit.km, min: hit.min, est: false };
  const road = km * 1.3;
  const speed = road < 5 ? 25 : road < 30 ? 40 : 80;
  return { km: road, min: (road / speed) * 60, est: true };
}
export const gmapsTo = (p) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
export function gmapsRoute(points) {
  const pts = points.filter(hasLoc).map((p) => `${p.lat},${p.lon}`);
  if (!pts.length) return null;
  const u = new URLSearchParams({ api: '1', destination: pts.at(-1), travelmode: 'driving' });
  if (pts.length > 1) u.set('origin', pts[0]);
  // Google allows at most 9 intermediate points in a link.
  if (pts.length > 2) u.set('waypoints', pts.slice(1, -1).slice(0, 9).join('|'));
  return `https://www.google.com/maps/dir/?${u}`;
}
