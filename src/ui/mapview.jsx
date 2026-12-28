import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import L from 'leaflet';
import { isFood, TYPES } from '../core/plan.js';
import { list, placeDate, stayDates } from '../core/route.js';
import { fmtShort } from '../core/dates.js';
import { gmapsTo, hasLoc } from '../core/geo.js';
import { ExtLink, Icon, iconPath, stopColor, useOnline } from './bits.jsx';
import { HalalBadge, RemoveIdea } from './places.jsx';

const pin = (color, icon, cls) => L.divIcon({
  className: `pin ${cls}`, iconSize: [36, 36], iconAnchor: [18, 18],
  html: `<span style="--c:${color}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${iconPath(icon)}"/></svg></span>`,
});
export function MapView({ trip, tripId, a, openPlace, addPlace }) {
  const el = useRef(), map = useRef(), layer = useRef(), fitted = useRef(''), signs = useRef(0);
  const [city, setCity] = useState('all');
  const [type, setType] = useState('all');
  const [showList, setShowList] = useState(false);
  const online = useOnline();
  const [tiles, setTiles] = useState(null); // what really happened to the last map image
  const { route } = a;
  const places = list(trip.places);
  const used = [...new Set(places.map((p) => p.type))];
  const cityOk = city === 'all' || route.byId[city] || city === 'off';
  const theCity = cityOk ? city : 'all';
  const shown = useMemo(() => places.filter((p) => (theCity === 'all' ? route.byId[p.stopId] : theCity === 'off' ? !route.byId[p.stopId] : p.stopId === theCity)
    && (type === 'all' || (type === 'act' ? !isFood(p) : p.type === type))), [trip, theCity, type]);
  const flagged = new Set(a.issues.filter((i) => i.level !== 'info').map((i) => i.placeId));
  const parked = places.some((p) => !route.byId[p.stopId]);

  useEffect(() => {
    const m = map.current = L.map(el.current, { zoomControl: false, worldCopyJump: true }).setView([30, 20], 2);
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Zoom in', zoomOutTitle: 'Zoom out' }).addTo(m);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors, routes by OSRM' }).on('tileload', () => setTiles(true)).on('tileerror', () => setTiles(false)).addTo(m);
    m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
    // Zoomed out, pins would pile up, so only the city signs (with a count) are shown.
    m.on('zoomend', () => el.current?.classList.toggle('far', m.getZoom() < 9 && signs.current > 1));
    layer.current = L.layerGroup().addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); };
  }, []);
  useEffect(() => {
    const g = layer.current;
    g.clearLayers();
    const pts = [];
    const stops = route.stops.filter(hasLoc);
    for (let i = 1; i < stops.length; i++) L.polyline([[stops[i - 1].lat, stops[i - 1].lon], [stops[i].lat, stops[i].lon]], { color: '#16201D', weight: 3, opacity: 0.55, dashArray: '2 8', lineCap: 'round', interactive: false }).addTo(g);
    signs.current = theCity === 'all' ? stops.length : 1;
    el.current.classList.toggle('far', map.current.getZoom() < 9 && signs.current > 1);
    for (const s of stops) {
      if (theCity !== 'all' && theCity !== s.id) continue;
      const node = document.createElement('span');
      const n = shown.filter((p) => p.stopId === s.id).length;
      node.textContent = `${s.index + 1}  ${s.name}${n ? ` (${n})` : ''}`;
      node.style.background = stopColor(trip, s.id);
      L.marker([s.lat, s.lon], { icon: L.divIcon({ className: 'city-sign', html: node, iconSize: null }), title: `Show ${s.name}`, alt: `Show ${s.name}`, zIndexOffset: -200 }).on('click', () => setCity(s.id)).addTo(g);
      pts.push([s.lat, s.lon]);
    }
    if (type === 'all') for (const h of list(trip.stays)) if (hasLoc(h) && stayDates(h, route) && (theCity === 'all' || h.stopId === theCity)) {
      L.marker([h.lat, h.lon], { icon: pin('#16201D', 'bed', `hotel ${h.idea ? 'idea' : ''}`), title: h.idea ? `${h.name} (idea, not booked)` : h.name, alt: `${h.idea ? 'Hotel idea' : 'Hotel'}: ${h.name}` }).on('click', () => window.open(gmapsTo(h), '_blank', 'noopener')).addTo(g);
      pts.push([h.lat, h.lon]);
    }
    for (const p of shown) if (hasLoc(p)) {
      const m = L.marker([p.lat, p.lon], { icon: pin(stopColor(trip, p.stopId), p.type, `${p.day == null ? 'idea' : ''} ${flagged.has(p.id) ? 'flag' : ''}`), title: p.name, alt: `${TYPES[p.type]?.one}: ${p.name}` });
      m.on('click', () => openPlace(p.id)).addTo(g);
      pts.push([p.lat, p.lon]);
    }
    // Re-frame when the filter or the route changes, not on every small edit.
    const sig = `${theCity}|${type}|${stops.map((s) => s.id).join()}`;
    if (sig !== fitted.current && pts.length) {
      fitted.current = sig;
      map.current.fitBounds(pts, { padding: [50, 50], maxZoom: 15, animate: false });
    }
  }, [trip, theCity, type]);

  const chips = (cur, set, items, label) => <div class="chips" role="group" aria-label={label}>{items.map(([k, l, c]) => <button key={k} aria-pressed={cur === k} onClick={() => set(k)}>{c && <i style={{ background: c }} />}{l}</button>)}</div>;
  return (
    <div class={`mapview ${showList ? 'listing' : ''}`}>
      <div class="filters">
        {chips(theCity, setCity, [['all', 'All cities'], ...route.stops.map((s) => [s.id, s.name, stopColor(trip, s.id)]), ...(parked ? [['off', 'Not on route']] : [])], 'City')}
        {chips(type, setType, [['all', 'Everything'], ['food', 'Halal restaurants'], ['act', 'All activities'], ...Object.entries(TYPES).filter(([k]) => k !== 'food' && used.includes(k)).map(([k, t]) => [k, t.label])], 'Type')}
      </div>
      <aside class="maplist" aria-label="Places">
        {shown.length === 0 && <div class="empty"><p>{places.length ? 'No places match these filters.' : 'No places yet.'}</p><button class="btn primary" onClick={() => addPlace({ stopId: theCity !== 'all' ? theCity : undefined })}>Find places</button></div>}
        <ul>{shown.map((p) => {
          const d = placeDate(p, route);
          return <li key={p.id} style={{ '--c': stopColor(trip, p.stopId) }}>
            <button class="rowbtn" onClick={() => openPlace(p.id)}><span class="tag"><Icon n={p.type} size={18} /></span><span class="r-main"><b>{p.name}</b><span class="sub">{d ? fmtShort(d) : p.day == null ? 'Idea, no day yet' : 'Needs a new day'}{!hasLoc(p) && ', no map position'}</span><HalalBadge place={p} plain /></span></button>
            {hasLoc(p) && <ExtLink class="icon-btn" href={gmapsTo(p)}><Icon n="go" /><span class="vh">Directions to {p.name}</span></ExtLink>}
            {p.day == null && <RemoveIdea tripId={tripId} place={p} />}
          </li>;
        })}</ul>
      </aside>
      <div class="mapbox"><div ref={el} class="leaf" aria-label="Map of your places" />
        {(tiles === false || (tiles === null && !online)) && <p class="offmap">The background map needs internet. Your pins and details still work.</p>}</div>
      <div class="fabs">
        <button class="btn listtoggle" onClick={() => setShowList(!showList)}><Icon n={showList ? 'map' : 'list'} />{showList ? 'Map' : 'List'}</button>
        <button class="btn primary" onClick={() => addPlace({ stopId: route.byId[theCity] ? theCity : undefined, type: TYPES[type] && type !== 'other' ? type : undefined })}><Icon n="plus" />Add place</button>
      </div>
    </div>
  );
}
