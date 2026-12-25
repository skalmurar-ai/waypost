// Stand-in answers from the map services. Names are made up for tests only and never ship with the app.
export const CITIES = { alpha: { name: 'Alphaville', lat: 43.8563, lon: 18.4131 }, beta: { name: 'Betatown', lat: 43.3438, lon: 17.8078 }, gamma: { name: 'Gammaport', lat: 42.6507, lon: 18.0944 } };
const el = (id, name, tags, dx = 0, dy = 0) => ({ type: 'node', id, lat: 43.8563 + dy, lon: 18.4131 + dx, timestamp: '2026-03-02T10:00:00Z', tags: { name, ...tags } });
export const NEAR_FOOD = [
  el(101, 'Test Grill', { amenity: 'restaurant', cuisine: 'grill', 'diet:halal': 'yes', opening_hours: 'Mo-Su 10:00-22:00' }, 0.004, 0.002),
  el(102, 'Test Kebab House', { amenity: 'fast_food', 'diet:halal': 'only', opening_hours: 'Tu-Su 11:00-21:00' }, -0.006, 0.003),
  el(103, 'Test Grill and Bar', { amenity: 'restaurant', 'diet:halal': 'yes' }),
  el(104, 'Test Lounge', { amenity: 'restaurant', 'diet:halal': 'yes', 'drink:alcohol': 'served' }),
  el(105, 'Test Bistro', { amenity: 'restaurant', 'diet:halal': 'yes' }, 0.01, -0.004)];
export const NEAR_ACT = [el(201, 'Test Museum', { tourism: 'museum', wikidata: 'Q1', opening_hours: 'Tu-Su 10:00-18:00' }, 0.008, 0.006), el(202, 'Test Gallery', { tourism: 'gallery', opening_hours: 'Mo-Fr 09:00-17:00; PH off' }, -0.003, -0.005)];
const PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mM8cuTIfwAGXALkc3tPhQAAAABJRU5ErkJggg==', 'base64');
export async function stub(ctx, log = []) {
  const json = (r, b) => r.fulfill({ json: b, headers: { 'access-control-allow-origin': '*' } });
  await ctx.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ body: PX, contentType: 'image/png' }));
  await ctx.route('https://nominatim.openstreetmap.org/**', (r) => {
    const u = new URL(r.request().url()); log.push(u.href);
    if (u.pathname === '/lookup') return json(r, u.searchParams.get('osm_ids').split(',').map((s) => ({ osm_type: 'node', osm_id: +s.slice(1), extratags: { opening_hours: 'Mo-Su 08:00-20:00' } })));
    const q = u.searchParams.get('q').toLowerCase();
    if (u.searchParams.get('featureType')) return json(r, Object.entries(CITIES).filter(([k]) => q.includes(k)).map(([, c]) => ({ name: c.name, display_name: c.name, lat: String(c.lat), lon: String(c.lon), address: { country: 'Bosnia and Herzegovina', country_code: 'ba' } })));
    if (q.includes('hotel')) return json(r, [{ osm_type: 'node', osm_id: 301, category: 'tourism', type: 'hotel', name: 'Test Hotel', display_name: 'Test Hotel, 1, Main Street, Alphaville', lat: '43.8600', lon: '18.4200', extratags: { website: 'https://example.com' } }]);
    if (q === '[restaurant]') return json(r, [{ osm_type: 'node', osm_id: 401, category: 'amenity', type: 'restaurant', name: 'Test Diner', display_name: 'Test Diner, Side Street, Alphaville', lat: '43.8570', lon: '18.4140', extratags: {} }, { osm_type: 'node', osm_id: 402, category: 'amenity', type: 'restaurant', name: 'Test Wine House', display_name: 'x', lat: '43.8571', lon: '18.4141', extratags: {} }]);
    return json(r, []);
  });
  await ctx.route(/\/api\/interpreter/, (r) => { const b = new URLSearchParams(r.request().postData()).get('data'); log.push(b); return json(r, { elements: b.includes('halal') ? NEAR_FOOD : NEAR_ACT }); });
  await ctx.route('https://routing.openstreetmap.de/**', (r) => { log.push(r.request().url()); return json(r, { code: 'Ok', routes: [{ distance: 128400, duration: 7800 }], waypoints: [{ distance: 5 }, { distance: 5 }] }); });
  return log;
}
const P = (o) => ({ added: '2026-12-25', ...o });
const OSM = { hoursSource: 'OpenStreetMap', hoursUrl: 'https://www.openstreetmap.org/node/1', hoursChecked: '2026-12-25' };
export const SAMPLE = { name: 'Sample trip', startDate: '2027-05-03', dayStart: '09:00', legs: {},
  stops: { a: { name: 'Alphaville', cc: 'ba', lat: 43.8563, lon: 18.4131, nights: 3, order: 0, added: 1 }, b: { name: 'Betatown', cc: 'ba', lat: 43.3438, lon: 17.8078, nights: 2, order: 1, added: 2 }, c: { name: 'Gammaport', cc: 'hr', lat: 42.6507, lon: 18.0944, nights: 3, order: 2, added: 3 } },
  flights: { f: { no: 'TK1025', from: 'Istanbul', to: 'Alphaville', depDate: '2027-05-03', depTime: '08:10', arrDate: '2027-05-03', arrTime: '09:15' }, g: { no: 'TK1440', from: 'Gammaport', to: 'Istanbul', depDate: '2027-05-11', depTime: '18:40', arrDate: '2027-05-11', arrTime: '21:30' } },
  stays: { h: { name: 'Test Hotel', stopId: 'a', address: '1 Main Street', lat: 43.86, lon: 18.42, from: 0, nights: null, checkInTime: '14:00', bookedFrom: '2027-05-03', bookedTo: '2027-05-06' }, i: { name: 'Test Guesthouse', stopId: 'b', from: 0, nights: null, bookedFrom: '2027-05-06', bookedTo: '2027-05-08' } },
  cars: { r: { company: 'Test Car Hire', model: 'Compact', pickupPlace: 'Airport', pickupDate: '2027-05-03', pickupTime: '10:00', dropPlace: 'Airport', dropDate: '2027-05-11', dropTime: '16:00' } },
  places: {
    p1: P({ name: 'Test Museum', type: 'museum', stopId: 'a', day: 1, pos: 0, lat: 43.8623, lon: 18.4211, osm: 'node/201', hours: 'Tu-Su 10:00-18:00', ...OSM }),
    p2: P({ name: 'Test Grill', type: 'food', cuisine: 'grill', stopId: 'a', day: 1, pos: 1, time: '13:00', lat: 43.8583, lon: 18.4171, osm: 'node/101', hours: 'Mo-Su 10:00-22:00', ...OSM, halal: { source: 'OpenStreetMap listing says halal (listing last edited 2026-03-02)', url: 'https://www.openstreetmap.org/node/101', checked: '2026-12-25' } }),
    p3: P({ name: 'Old Bridge Lookout', type: 'sight', stopId: 'b', day: 1, pos: 0, lat: 43.3373, lon: 17.815, hours: '24/7', ...OSM }),
    p4: P({ name: 'Test Bazaar', type: 'shopping', stopId: 'b', day: 1, pos: 1, lat: 43.3383, lon: 17.8135, hours: 'Mo-Sa 09:00-19:00', ...OSM }),
    p5: P({ name: 'Harbour Kitchen', type: 'food', stopId: 'c', day: 1, pos: 0, time: '19:00', lat: 42.641, lon: 18.108, hours: 'Mo-Su 12:00-23:00', ...OSM, halal: { confirmed: true, method: 'website', url: 'https://example.com/halal', checked: '2026-12-20' } }),
    p6: P({ name: 'Test Beach', type: 'beach', stopId: 'c', day: null, lat: 42.643, lon: 18.12 }) } };
