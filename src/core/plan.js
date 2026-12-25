import { addDays, fmtDM, fmtDur, fmtRange, fmtShort, toMin, toTime } from './dates.js';
import { distKm, drive, hasLoc } from './geo.js';
import { checkOpen, fmtIntervals } from './hours.js';
import { isFood } from './halal.js';
import { blockedReason } from './safety.js';
import { activeStops, buildRoute, list, placeDate, placesOn, stayDates } from './route.js';

export const TYPES = {
  sight: { label: 'Sights', one: 'Sight', dur: 60 },
  museum: { label: 'Museums', one: 'Museum', dur: 120 },
  nature: { label: 'Nature & parks', one: 'Nature', dur: 90 },
  beach: { label: 'Beaches', one: 'Beach', dur: 120 },
  family: { label: 'Family fun', one: 'Family fun', dur: 180 },
  shopping: { label: 'Shopping', one: 'Shopping', dur: 90 },
  mosque: { label: 'Mosques', one: 'Mosque', dur: 30 },
  food: { label: 'Halal restaurants', one: 'Restaurant', dur: 75 },
  cafe: { label: 'Halal cafés', one: 'Café', dur: 45 },
  other: { label: 'Other', one: 'Activity', dur: 90 },
};
export const duration = (p) => p.dur || TYPES[p.type]?.dur || 90;
const FAR_KM = 100;
const DAY_END = 22 * 60;

// Where you sleep (or slept) on a date: hotel if it has a location, else the city.
export function baseOn(trip, route, date, stop) {
  const stay = list(trip.stays).find((s) => {
    const d = stayDates(s, route);
    return d && !s.idea && s.stopId === stop?.id && d.in <= date && date < d.out && hasLoc(s);
  });
  return stay || stop;
}
// Nights when the car is with you, so the hotel needs a parking space.
export const carNight = (trip, date) => list(trip.cars).some((c) => c.pickupDate && c.dropDate && c.pickupDate <= date && date < c.dropDate);
export function scheduleDay(trip, route, day) {
  const items = placesOn(trip, route, day.date);
  const flights = list(trip.flights);
  const landing = flights.filter((x) => x.arrDate === day.date && toMin(x.arrTime) != null).sort((a, b) => toMin(a.arrTime) - toMin(b.arrTime));
  const leaving = flights.filter((x) => x.depDate === day.date && toMin(x.depTime) != null).sort((a, b) => toMin(a.depTime) - toMin(b.depTime));
  const isFirst = day.date === route.start, isLast = day.date === route.end;
  const arr = isFirst ? landing.at(-1) : null;
  const dep = isLast ? leaving[0] : null;
  let t = Math.max(toMin(trip.dayStart) ?? 540, arr ? toMin(arr.arrTime) + 60 : 0);
  const issues = [];
  const slept = isFirst ? null : route.stops.find((s) => s.start < day.date && day.date <= s.end);
  let here = slept ? baseOn(trip, route, addDays(day.date, -1), slept) : null;
  const rows = [];
  for (const p of items) {
    const leg = here ? drive(trip, here, p) : null;
    const reach = t + (leg?.min || 0);
    const cc = route.byId[p.stopId]?.cc;
    const open = checkOpen(p, day.date, cc);
    const fixed = toMin(p.time);
    let start = fixed != null ? Math.max(fixed, reach) : reach;
    if (fixed == null && open.state === 'open') {
      const iv = open.intervals.find(([, b]) => b > start);
      if (iv && iv[0] > start) start = iv[0];
    }
    const end = start + duration(p);
    const add = (level, kind, text) => issues.push({ id: `${kind}:${p.id}`, level, kind, placeId: p.id, date: day.date, text });
    if (leg?.none) add('warn', 'noroad', `No road route found to ${p.name}. Check for a ferry, or another way there.`);
    if (fixed != null && reach > fixed + 15) {
      if (arr && toMin(arr.arrTime) + 60 > fixed) add('bad', 'late', `${p.name} is set for ${p.time}, but you land at ${arr.arrTime}.`);
      else add('warn', 'late', `You would reach ${p.name} about ${toTime(reach)}, after the ${p.time} you set.`);
    }
    if (open.state === 'closed') add('bad', 'closed', `${p.name} is closed on ${fmtShort(day.date)}${open.holiday ? ` (${open.holiday})` : ''}.`);
    else if (open.state === 'open') {
      const iv = open.intervals.find(([a, b]) => start >= a && start < b);
      if (!iv) add('warn', 'hours', `${p.name} is open ${fmtIntervals(open.intervals)} on ${fmtShort(day.date)}, not at ${toTime(start)}.`);
      else if (end > iv[1] + 5) add('warn', 'hours', `${p.name} closes at ${toTime(iv[1])}, before you would finish.`);
      if (open.holiday && !open.holidayCovered) add('warn', 'holiday', `${fmtShort(day.date)} is ${open.holiday}. Check ${p.name} keeps normal hours.`);
    } else add('info', 'unknown', `${p.name}: ${open.why}. Check it is open on ${fmtShort(day.date)}.`);
    if (dep && end > toMin(dep.depTime) - 150) add('bad', 'flight', `${p.name} ends about ${toTime(end)}, too close to flight ${dep.no} at ${dep.depTime}.`);
    rows.push({ place: p, leg, start, end, open });
    here = p; t = end;
  }
  const bed = day.sleep ? baseOn(trip, route, day.date, day.sleep) : null;
  const back = here && bed ? drive(trip, here, bed) : null;
  const finish = t + (back?.min || 0);
  if (rows.length && finish > DAY_END) issues.push({ id: `full:${day.date}`, level: 'warn', kind: 'full', date: day.date, text: `${fmtShort(day.date)} is too full: it runs to about ${toTime(finish)}${finish >= 1440 ? ' the next day' : ''}.` });
  return { rows, back, bed, finish, issues, arr, dep };
}

export function analyse(trip) {
  const route = buildRoute(trip);
  const issues = [];
  const days = route.days.map((d) => { const s = scheduleDay(trip, route, d); issues.push(...s.issues); return { ...d, ...s }; });
  // Between-city drives
  const legs = route.stops.slice(1).map((s, i) => ({ from: route.stops[i], to: s, leg: drive(trip, route.stops[i], s) }));
  for (const l of legs) {
    if (l.leg?.none) issues.push({ id: `sea:${l.from.id}:${l.to.id}`, level: 'warn', kind: 'sea', text: `No road from ${l.from.name} to ${l.to.name}. You need a flight, ferry or train.` });
    else if (l.leg && l.leg.min > 360) issues.push({ id: `long:${l.from.id}:${l.to.id}`, level: 'warn', kind: 'long', text: `${l.from.name} to ${l.to.name} is a long drive: about ${fmtDur(l.leg.min)}.` });
  }
  // Places
  for (const p of list(trip.places)) {
    const why = blockedReason(p);
    if (why) issues.push({ id: `rule:${p.id}`, level: 'bad', kind: 'rule', placeId: p.id, text: `${p.name} breaks your rules: ${why}. Remove it.` });
    const s = route.byId[p.stopId];
    if (p.day == null) continue;
    if (!s) issues.push({ id: `fit:${p.id}`, level: 'bad', kind: 'fit', placeId: p.id, text: `${p.name} no longer fits: ${trip.stops?.[p.stopId]?.name || 'its city'} is not on your route.` });
    else if (placeDate(p, route) == null) issues.push({ id: `fit:${p.id}`, level: 'bad', kind: 'fit', placeId: p.id, text: `${p.name} no longer fits: it was on day ${p.day + 1} in ${s.name}, and you now have ${s.nights} ${s.nights === 1 ? 'night' : 'nights'} there.` });
    else if (hasLoc(p) && hasLoc(s) && distKm(p, s) > FAR_KM) issues.push({ id: `far:${p.id}`, level: 'warn', kind: 'far', placeId: p.id, text: `${p.name} is ${Math.round(distKm(p, s))} km from ${s.name}, where you are on ${fmtShort(placeDate(p, route))}.` });
  }
  // Stays
  for (const h of list(trip.stays)) {
    if (h.idea) continue;
    const d = stayDates(h, route);
    const base = { stayId: h.id };
    if (!d) { issues.push({ ...base, id: `stay:${h.id}`, level: 'bad', kind: 'stay', text: `${h.name}: ${trip.stops?.[h.stopId]?.name || 'its city'} is no longer on your route. Cancel or move this booking.` }); continue; }
    if (d.over) issues.push({ ...base, id: `stay:${h.id}`, level: 'bad', kind: 'stay', text: `${h.name} no longer fits your ${d.stop.nights} ${d.stop.nights === 1 ? 'night' : 'nights'} in ${d.stop.name}.` });
    else if (h.bookedFrom && (h.bookedFrom !== d.in || h.bookedTo !== d.out)) issues.push({ ...base, id: `stay:${h.id}`, level: 'bad', kind: 'stay', text: `${h.name} is booked for ${fmtRange(h.bookedFrom, h.bookedTo)}, but your route now needs ${fmtRange(d.in, d.out)}. Change it with the hotel.` });
    if (h.parking !== 'yes') for (let x = d.in, i = 0; x < d.out && i < 90; x = addDays(x, 1), i++) if (carNight(trip, x)) {
      issues.push(h.parking === 'no' ? { ...base, id: `park:${h.id}`, level: 'warn', kind: 'park', text: `${h.name} has no parking, and you have the car that night.` } : { ...base, id: `park:${h.id}`, level: 'info', kind: 'park', text: `${h.name}: parking is not confirmed. Ask before you arrive with the car.` });
      break;
    }
  }
  for (const s of route.stops) {
    const nights = new Set();
    for (const h of list(trip.stays)) { const d = !h.idea && stayDates(h, route); if (d && h.stopId === s.id) for (let x = d.in, i = 0; x < d.out && i < 90; x = addDays(x, 1), i++) nights.add(x); }
    let miss = 0;
    const ideas = list(trip.stays).filter((h) => h.idea && h.stopId === s.id).length;
    for (let i = 0; i < s.nights; i++) if (!nights.has(addDays(s.start, i))) miss++;
    if (miss) issues.push({ id: `bed:${s.id}`, level: 'info', kind: 'bed', stopId: s.id, text: `No hotel yet for ${miss} ${miss === 1 ? 'night' : 'nights'} in ${s.name}${ideas ? `. ${ideas} ${ideas === 1 ? 'idea' : 'ideas'} saved` : ''}.` });
  }
  // Flights
  const moves = new Set([route.start, route.end, ...route.stops.map((s) => s.start)]);
  for (const x of list(trip.flights)) {
    const a = x.depDate, b = x.arrDate || a;
    if (!a || moves.has(a) || moves.has(b)) continue;
    const text = b < route.start ? `Flight ${x.no} lands ${fmtDM(b)}, before your route starts on ${fmtDM(route.start)}.`
      : a > route.end ? `Flight ${x.no} leaves ${fmtDM(a)}, after your route ends on ${fmtDM(route.end)}.`
        : `Flight ${x.no} is on ${fmtDM(a)}, in the middle of a stay.`;
    issues.push({ id: `fly:${x.id}`, level: 'bad', kind: 'fly', flightId: x.id, text });
  }
  // Car
  for (const c of list(trip.cars)) if ((c.pickupDate && (c.pickupDate < route.start || c.pickupDate > route.end)) || (c.dropDate && (c.dropDate > route.end || c.dropDate < route.start)))
    issues.push({ id: `car:${c.id}`, level: 'warn', kind: 'car', carId: c.id, text: `${c.company}: the car dates fall outside your trip (${fmtRange(route.start, route.end)}).` });
  const rank = { bad: 0, warn: 1, info: 2 };
  issues.sort((x, y) => rank[x.level] - rank[y.level] || (x.date || '').localeCompare(y.date || ''));
  return { route, days, legs, issues };
}
// What a route change broke: problems that exist after but not before (or whose meaning changed).
export function newIssues(before, after) {
  const seen = new Map(before.issues.map((i) => [i.id, i]));
  return after.issues.filter((i) => i.level !== 'info' && (!seen.has(i.id) || seen.get(i.id).text !== i.text));
}
// Every pair of points whose real drive time the plan needs.
export function neededLegs(trip, a = analyse(trip)) {
  const out = [];
  const push = (x, y) => { if (hasLoc(x) && hasLoc(y)) { const d = drive(trip, x, y); if (d?.est) out.push([x, y]); } };
  for (const l of a.legs) push(l.from, l.to);
  for (const d of a.days) {
    let here = null;
    const slept = d.date === a.route.start ? null : a.route.stops.find((s) => s.start < d.date && d.date <= s.end);
    if (slept) here = baseOn(trip, a.route, addDays(d.date, -1), slept);
    for (const r of d.rows) { if (here) push(here, r.place); here = r.place; }
    if (here && d.bed) push(here, d.bed);
  }
  return out;
}
export const nearestStop = (p, stops) => (hasLoc(p) ? [...stops].filter(hasLoc).sort((a, b) => distKm(p, a) - distKm(p, b))[0] || stops[0] : stops[0]);
export { activeStops, isFood };
