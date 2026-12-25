// Free OpenStreetMap services. Requests are spaced out to respect their fair-use rules.
import { blockedReason, safeUrl } from './core/safety.js';
import { distKm, hasLoc, legKey } from './core/geo.js';
import { today } from './core/dates.js';
import { uid } from './core/route.js';
const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const OSRM = 'https://routing.openstreetmap.de/routed-car';

const queues = {};
function spaced(host, gap, job) {
  const result = (queues[host] || Promise.resolve()).then(job);
  queues[host] = result.catch(() => {}).then(() => new Promise((r) => setTimeout(r, gap)));
  return result;
}
async function getJson(url, opts = {}, ms = 25000) {
  if (!navigator.onLine) throw new Error('You are offline. Searching needs internet; your saved trips still work.');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    if (r.status === 429) throw new Error('The free map service is busy. Wait a minute, then try again.');
    if (!r.ok) throw new Error('The free map service did not answer. Try again shortly.');
    return await r.json();
  } catch (e) {
    if (e.name === 'AbortError' || e instanceof TypeError || e instanceof SyntaxError) throw new Error('The free map service did not answer. Try again shortly.');
    throw e;
  } finally { clearTimeout(t); }
}
const lang = () => (navigator.language || 'en').slice(0, 2);

export async function searchCity(q) {
  const p = new URLSearchParams({ q, format: 'jsonv2', addressdetails: '1', limit: '6', featureType: 'settlement', 'accept-language': lang() });
  const r = await spaced('nom', 1100, () => getJson(`${NOMINATIM}/search?${p}`));
  return r.map((x) => ({
    name: x.name || x.display_name.split(',')[0],
    region: [x.address?.state, x.address?.country].filter(Boolean).join(', '),
    country: x.address?.country || '', cc: x.address?.country_code || '', lat: +x.lat, lon: +x.lon,
  }));
}

function typeOf(t) {
  if (/^(restaurant|fast_food|food_court)$/.test(t.amenity)) return 'food';
  if (/^(cafe|ice_cream)$/.test(t.amenity)) return 'cafe';
  if (t.amenity === 'place_of_worship') return t.religion === 'muslim' ? 'mosque' : 'sight';
  if (/^(museum|gallery)$/.test(t.tourism)) return 'museum';
  if (/^(zoo|aquarium|theme_park)$/.test(t.tourism) || t.leisure === 'water_park') return 'family';
  if (t.natural === 'beach' || t.leisure === 'beach_resort') return 'beach';
  if (/^(park|garden|nature_reserve)$/.test(t.leisure) || t.natural || t.waterway) return 'nature';
  if (t.shop || t.amenity === 'marketplace') return 'shopping';
  if (t.tourism || t.historic) return 'sight';
  return 'other';
}
const osmUrl = (type, id) => `https://www.openstreetmap.org/${type}/${id}`;
// Turns a map listing into a place, keeping where each fact came from.
export function toPlace({ osmType, osmId, name, tags: t, lat, lon, address, edited }) {
  const now = today(), src = osmUrl(osmType, osmId);
  const type = typeOf(t);
  const p = {
    name, type, lat, lon, osm: `${osmType}/${osmId}`, url: src, added: now,
    address: address || [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:city']].filter(Boolean).join(', ') || undefined,
    website: safeUrl(t.website || t['contact:website'] || t.url || '') || undefined,
    phone: t.phone || t['contact:phone'] || undefined,
    cuisine: t.cuisine?.replace(/_/g, ' ').replace(/;/g, ', ') || undefined,
    hours: t.opening_hours || undefined,
    hoursSource: t.opening_hours ? 'OpenStreetMap' : undefined, hoursUrl: t.opening_hours ? src : undefined, hoursChecked: t.opening_hours ? now : undefined,
  };
  if (type === 'food' || type === 'cafe') {
    const d = t['diet:halal'];
    p.halal = d === 'yes' || d === 'only'
      ? { source: `OpenStreetMap listing says halal${d === 'only' ? ' only' : ''}${edited ? ` (listing last edited ${edited.slice(0, 10)})` : ''}`, url: src, checked: now }
      : d === 'no' ? { source: 'OpenStreetMap listing says not halal', url: src, checked: now, no: true } : { source: 'No halal source found', checked: now };
    if (t['drink:alcohol'] === 'no') p.alcoholFree = true;
  }
  return JSON.parse(JSON.stringify(p));
}
const permanentlyClosed = (t) => /^(yes|closed)$/.test(t.disused || t.abandoned || '') || /^(off|closed)$/i.test((t.opening_hours || '').trim());
const usable = (name, tags) => name && !permanentlyClosed(tags) && !blockedReason({ name, tags });

/** Look a place up by name near a city. Returns { places, hidden } where hidden were blocked by the rules. */
export async function searchPlace(q, stop) {
  const p = new URLSearchParams({ q, format: 'jsonv2', extratags: '1', addressdetails: '1', limit: '15', 'accept-language': lang() });
  if (hasLoc(stop)) {
    p.set('viewbox', [stop.lon - 0.7, stop.lat + 0.5, stop.lon + 0.7, stop.lat - 0.5].join(','));
    p.set('bounded', '1');
  }
  const r = await spaced('nom', 1100, () => getJson(`${NOMINATIM}/search?${p}`));
  let hidden = 0;
  const places = [];
  for (const x of r) {
    const tags = { ...x.extratags, [x.category]: x.type };
    const name = x.name || x.display_name.split(',')[0];
    if (!usable(name, tags)) { hidden++; continue; }
    places.push({ ...toPlace({ osmType: x.osm_type, osmId: x.osm_id, name, tags, lat: +x.lat, lon: +x.lon, address: x.display_name.split(', ').slice(1, 4).join(', ') }), isHotel: /^(hotel|guest_house|hostel|apartment|motel|chalet)$/.test(tags.tourism || '') });
  }
  return { places, hidden };
}

const NEAR = {
  food: ['["diet:halal"~"^(yes|only)$"]["amenity"~"^(restaurant|fast_food|food_court)$"]'],
  cafe: ['["diet:halal"~"^(yes|only)$"]["amenity"~"^(cafe|ice_cream)$"]'],
  sight: ['["tourism"="attraction"]', '["tourism"="viewpoint"]', '["historic"]["wikidata"]'],
  museum: ['["tourism"~"^(museum|gallery)$"]'],
  nature: ['["leisure"~"^(park|garden|nature_reserve)$"]["wikidata"]', '["natural"~"^(peak|cave_entrance|spring)$"]["wikidata"]', '["waterway"="waterfall"]'],
  beach: ['["natural"="beach"]'],
  family: ['["tourism"~"^(zoo|aquarium|theme_park)$"]', '["leisure"="water_park"]'],
  shopping: ['["shop"="mall"]', '["amenity"="marketplace"]'],
  mosque: ['["amenity"="place_of_worship"]["religion"="muslim"]'],
};
export async function nearby(type, stop, radiusKm) {
  const R = Math.round(radiusKm * 1000);
  const q = `[out:json][timeout:20];(${NEAR[type].map((f) => `nwr(around:${R},${stop.lat},${stop.lon})${f}["name"];`).join('')});out center meta 300;`;
  let data, err;
  for (const url of OVERPASS) {
    try { data = await spaced('ovp', 1500, () => getJson(url, { method: 'POST', body: new URLSearchParams({ data: q }) }, 22000)); break; } catch (e) { err = e; if (!navigator.onLine) break; }
  }
  if (!data) { if (!navigator.onLine) throw err; return backupNearby(type, stop, radiusKm); }
  let hidden = 0;
  const seen = new Set(), places = [];
  for (const x of data.elements || []) {
    const tags = x.tags || {}, lat = x.lat ?? x.center?.lat, lon = x.lon ?? x.center?.lon;
    const name = tags[`name:${lang()}`] || tags['name:en'] || tags.name;
    if (lat == null) continue;
    if (!usable(name, tags)) { hidden++; continue; }
    const p = toPlace({ osmType: x.type, osmId: x.id, name, tags, lat, lon, edited: x.timestamp });
    if (seen.has(p.name + lat.toFixed(3))) continue;
    seen.add(p.name + lat.toFixed(3));
    p.type = type;
    places.push({ ...p, known: !!tags.wikidata, km: distKm(stop, p) });
  }
  places.sort((a, b) => b.known - a.known || a.km - b.km);
  return { places: places.slice(0, 80), hidden };
}
// The nearby service is often overloaded. The place search can stand in for it, but cannot filter by halal.
const PHRASES = {
  food: ['[restaurant]', '[fast food]'], cafe: ['[cafe]'], sight: ['[attraction]', '[viewpoint]'], museum: ['[museum]'], nature: ['[park]', '[nature reserve]'],
  beach: ['[beach]'], family: ['[zoo]', '[theme park]'], shopping: ['[shopping mall]', '[marketplace]'], mosque: ['[mosque]'],
};
async function backupNearby(type, stop, radiusKm) {
  const dLat = radiusKm / 111, dLon = dLat / Math.max(0.2, Math.cos((stop.lat * Math.PI) / 180));
  const seen = new Set();
  let hidden = 0, places = [];
  for (const q of PHRASES[type]) {
    const p = new URLSearchParams({ q, format: 'jsonv2', extratags: '1', addressdetails: '1', limit: '40', bounded: '1', viewbox: [stop.lon - dLon, stop.lat + dLat, stop.lon + dLon, stop.lat - dLat].join(','), 'accept-language': lang() });
    for (const x of await spaced('nom', 1100, () => getJson(`${NOMINATIM}/search?${p}`))) {
      const tags = { ...x.extratags, [x.category]: x.type }, id = `${x.osm_type}/${x.osm_id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (!usable(x.name, tags) || tags['diet:halal'] === 'no') { hidden++; continue; }
      const place = { ...toPlace({ osmType: x.osm_type, osmId: x.osm_id, name: x.name, tags: type === 'mosque' ? { ...tags, religion: 'muslim' } : tags, lat: +x.lat, lon: +x.lon, address: x.display_name.split(', ').slice(1, 4).join(', ') }), known: !!tags.wikidata };
      place.km = distKm(stop, place);
      if (place.km <= radiusKm) places.push({ ...place, type });
    }
  }
  let note;
  if (type === 'food' || type === 'cafe') {
    const tagged = places.filter((p) => p.halal?.url);
    if (tagged.length) { places = tagged; note = 'The full halal search is busy, so this list may be incomplete. Try again later for more.'; }
    else if (places.length) note = 'The halal search is busy, so these are ordinary listings with no halal information. Check each one before you go, or try again later.';
  }
  places.sort((a, b) => b.known - a.known || a.km - b.km);
  return { places, hidden, note };
}
/** Fresh opening hours for places that came from the map. Returns Map(osm -> hours|null). */
export async function refreshHours(osmIds) {
  const out = new Map();
  for (let i = 0; i < osmIds.length; i += 50) {
    const ids = osmIds.slice(i, i + 50);
    const p = new URLSearchParams({ osm_ids: ids.map((s) => s[0].toUpperCase() + s.split('/')[1]).join(','), format: 'jsonv2', extratags: '1' });
    const r = await spaced('nom', 1100, () => getJson(`${NOMINATIM}/lookup?${p}`));
    ids.forEach((id) => out.set(id, { found: false }));
    for (const x of r) out.set(`${x.osm_type}/${x.osm_id}`, { found: true, hours: x.extratags?.opening_hours || null, closed: permanentlyClosed({ ...x.extratags }) });
  }
  return out;
}
export async function driveLeg(a, b) {
  const url = `${OSRM}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false`;
  return spaced('osrm', 1100, async () => {
    if (!navigator.onLine) throw new Error('offline');
    const r = await fetch(url);
    const j = await r.json().catch(() => null);
    if (j?.code === 'Ok') {
      const w = j.waypoints || [];
      // Snapped far from the road network means there is no real road there.
      if (w.some((x) => x.distance > 20000)) return { none: true };
      return { km: Math.round(j.routes[0].distance / 100) / 10, min: Math.round(j.routes[0].duration / 60) };
    }
    if (j?.code === 'NoRoute' || j?.code === 'NoSegment') return { none: true };
    throw new Error('route service unavailable');
  });
}
export { legKey, uid };
