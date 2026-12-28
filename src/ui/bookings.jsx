import { useState } from 'preact/hooks';
import { allStops, list, stayDates, uid } from '../core/route.js';
import { addDays, diffDays, fmtDMY, fmtRange, fmtShort, today } from '../core/dates.js';
import { gmapsTo, hasLoc } from '../core/geo.js';
import { carNight } from '../core/plan.js';
import { safeUrl } from '../core/safety.js';
import { searchPlace } from '../services.js';
import { fitStay, namesToTry, readBooking, sameHotel } from '../core/bookinglink.js';
import { fmtMoney, isAmount, mainCur, owed } from '../core/money.js';
import { update } from '../store.js';
import { MoneyFields, moneyFrom } from './costs.jsx';
import { Dialog, ExtLink, Field, Form, Icon, NOTES_HINT, stopColor, toast } from './bits.jsx';

const Issues = ({ a, k, id }) => a.issues.filter((i) => i[k] === id).map((i) => <p key={i.id} class={`msg ${i.level}`}>{i.text}</p>);
const remover = (tripId, coll, id, name, done) => () => { const u = update(tripId, (t) => { delete t[coll][id]; }); done(); toast(`${name} removed`, u); };
const save = (tripId, coll, id, v) => update(tripId, (t) => { t[coll] ||= {}; const k = id || uid(); t[coll][k] = { ...t[coll][k], ...v }; });

export function FlightsView({ trip, tripId, a }) {
  const [ed, setEd] = useState(null);
  const flights = list(trip.flights).sort((x, y) => `${x.depDate}${x.depTime}`.localeCompare(`${y.depDate}${y.depTime}`));
  const f = ed && (trip.flights?.[ed] || {});
  const close = () => setEd(null);
  return (
    <div class="page">
      <header class="page-head"><h2>Flights</h2><button class="btn primary" onClick={() => setEd('new')}><Icon n="plus" />Add flight</button></header>
      {!flights.length && <div class="empty"><p>No flights yet. Add the flight number, date and times. Your first and last days are planned around them.</p></div>}
      <ul class="cards">{flights.map((x) => <li key={x.id} class="card flight">
        <button class="cardbtn" onClick={() => setEd(x.id)} aria-label={`Edit flight ${x.no}`}>
          <span class="fno">{x.no}</span>
          <span class="fseg"><b>{x.depTime || '--:--'}</b><span>{x.from || 'From'}</span><small>{fmtShort(x.depDate)}</small></span>
          <span class="fline"><Icon n="plane" /></span>
          <span class="fseg"><b>{x.arrTime || '--:--'}</b><span>{x.to || 'To'}</span><small>{fmtShort(x.arrDate)}</small></span>
        </button>
        {x.notes && <p class="notes">{x.notes}</p>}
        {x.locked && <p class="locked"><Icon n="lock" size={16} />Locked</p>}
        <Issues a={a} k="flightId" id={x.id} />
        <ExtLink class="sub" href={`https://www.google.com/search?q=${encodeURIComponent(`flight ${x.no}`)}`}>Check live status</ExtLink>
      </li>)}</ul>
      {ed && <Dialog title={ed === 'new' ? 'Add flight' : `Flight ${f.no}`} onClose={close}>
        {f.locked ? <><p>This flight is locked, so it cannot be changed by mistake.</p><div class="actions"><button class="btn primary" onClick={close}>Keep it locked</button><button class="btn" onClick={() => save(tripId, 'flights', ed, { locked: undefined })}>Unlock to edit</button></div></> : <Form onCancel={close} danger={ed !== 'new' && <button type="button" class="btn danger" onClick={remover(tripId, 'flights', ed, f.no, close)}>Remove</button>}
          onSave={(v) => {
            const no = v.no.toUpperCase().replace(/[\s-]/g, '');
            if (!/^([A-Z]{2}|[A-Z]\d|\d[A-Z]|[A-Z]{3})\d{1,4}[A-Z]?$/.test(no)) throw new Error('Flight number: use the airline code and number, like TK1025.');
            const arrDate = v.arrDate || v.depDate;
            if (diffDays(v.depDate, arrDate) < -1 || diffDays(v.depDate, arrDate) > 3) throw new Error('Check the dates: the arrival does not match the departure.');
            save(tripId, 'flights', ed === 'new' ? null : ed, { ...v, no, arrDate, locked: v.locked ? true : undefined }); close();
          }}>
          <Field label="Flight number"><input name="no" required defaultValue={f.no} placeholder="TK1025" autocapitalize="characters" autocomplete="off" /></Field>
          <div class="grid2">
            <Field label="From"><input name="from" defaultValue={f.from} placeholder="City or airport" /></Field>
            <Field label="To"><input name="to" defaultValue={f.to} placeholder="City or airport" /></Field>
            <Field label="Departure date"><input name="depDate" type="date" required defaultValue={f.depDate || (flights.length ? a.route.end : a.route.start)} /></Field>
            <Field label="Departure time"><input name="depTime" type="time" required defaultValue={f.depTime} /></Field>
            <Field label="Arrival date" hint="Leave empty if it is the same day"><input name="arrDate" type="date" defaultValue={f.arrDate} /></Field>
            <Field label="Arrival time"><input name="arrTime" type="time" required defaultValue={f.arrTime} /></Field>
          </div>
          <p class="hint">Use local times at each airport.</p>
          <Field label="Notes" hint={NOTES_HINT}><textarea name="notes" rows="2" defaultValue={f.notes} /></Field>
          <label class="check"><input type="checkbox" name="locked" /><span>Lock this flight</span></label>
        </Form>}
      </Dialog>}
    </div>
  );
}

export function StaysView({ trip, tripId, a }) {
  const [ed, setEd] = useState(null);
  const [car, setCar] = useState(null);
  const { route } = a;
  const stays = list(trip.stays), cars = list(trip.cars);
  const roomsUrl = (s) => `https://www.booking.com/searchresults.html?${new URLSearchParams({ ss: `${s.name}${s.country ? `, ${s.country}` : ''}`, checkin: s.start, checkout: s.end, group_adults: trip.people || 2, no_rooms: 1 })}`;
  const needsCar = (s) => { for (let x = s.start; x < s.end; x = addDays(x, 1)) if (carNight(trip, x)) return true; return false; };
  const lost = stays.filter((s) => !route.byId[s.stopId]);
  const Stay = (h) => {
    const d = stayDates(h, route);
    const booked = d && h.bookedFrom === d.in && h.bookedTo === d.out;
    return <li key={h.id} class="card" style={{ '--c': stopColor(trip, h.stopId) }}>
      <button class="cardbtn stay" onClick={() => setEd({ id: h.id })} aria-label={`Edit ${h.name}`}>{h.idea && <span class="tagline">Idea, not booked</span>}<b>{h.name}</b>{h.address && <span class="sub">{h.address}</span>}</button>
      {d && <p class="inout"><span><small>Check in</small>{fmtShort(d.in)}{h.checkInTime && `, ${h.checkInTime}`}</span><span><small>Check out</small>{fmtShort(d.out)}{h.checkOutTime && `, ${h.checkOutTime}`}</span><span><small>Nights</small>{d.nights}</span>{isAmount(h.cost) && <span><small>Paid</small>{fmtMoney(h.cost, h.cur || mainCur(trip))}</span>}{owed(h) > 0 && <span><small>Left to pay</small><b class="owe">{fmtMoney(owed(h), h.cur || mainCur(trip))}</b></span>}</p>}
      {(h.parking || h.parkingUrl || (d && needsCar(d.stop))) && <p class="park"><Icon n="car" size={18} /><span><b class={h.parking === 'yes' ? 'ok-t' : h.parking === 'no' ? 'bad-t' : 'warn-t'}>{h.parking === 'yes' ? 'Parking: yes' : h.parking === 'no' ? 'Parking: no' : 'Parking: unconfirmed'}</b>{h.parkingNote && ` ${h.parkingNote}`}{h.parkingUrl && <> <ExtLink href={h.parkingUrl}>{new URL(h.parkingUrl).hostname.replace(/^www\./, '')}</ExtLink></>}{h.parkingChecked && `, checked ${fmtDMY(h.parkingChecked)}`}</span></p>}
      <Issues a={a} k="stayId" id={h.id} />
      {h.notes && <p class="notes">{h.notes}</p>}
      <div class="actions">
        {hasLoc(h) ? <ExtLink class="btn small" href={gmapsTo(h)}><Icon n="go" size={18} />Directions</ExtLink> : <button class="btn small" onClick={() => setEd({ id: h.id })}>Add map position</button>}
        {h.website && <ExtLink class="btn small" href={h.website}>Website</ExtLink>}
        {h.bookingUrl && <ExtLink class="btn small" href={h.bookingUrl}>Booking.com</ExtLink>}
        {h.phone && <a class="btn small" href={`tel:${h.phone.replace(/[^+\d]/g, '')}`}>Call</a>}
        {d && !d.over && (booked ? <span class="ok-t">Booked for these dates</span> : <button class="btn small" onClick={() => { const u = update(tripId, (t) => Object.assign(t.stays[h.id], { bookedFrom: d.in, bookedTo: d.out, idea: undefined })); toast(`${h.name} marked as booked for ${fmtRange(d.in, d.out)}`, u); }}>{h.idea ? 'I booked this one' : 'Mark these dates as booked'}</button>)}
        {!(booked || h.bookedFrom) && <button class="btn small danger" aria-label={`Remove ${h.name}`} onClick={remover(tripId, 'stays', h.id, h.name, () => {})}>Remove</button>}
      </div>
    </li>;
  };
  return (
    <div class="page">
      <header class="page-head"><h2>Stays</h2>{route.stops.length > 0 && <button class="btn primary" onClick={() => setEd({ stopId: route.stops[0].id })}><Icon n="plus" />Add hotel</button>}</header>
      {!route.stops.length && <div class="empty"><p>Add a city to your route first. Hotel dates come from it.</p></div>}
      {lost.length > 0 && <section><h3>Not on your route</h3><ul class="cards">{lost.map(Stay)}</ul></section>}
      {route.stops.map((s) => {
        const mine = stays.filter((h) => h.stopId === s.id).sort((x, y) => (x.idea ? 1 : 0) - (y.idea ? 1 : 0) || (x.from | 0) - (y.from | 0));
        const ideas = mine.filter((h) => h.idea);
        return <section key={s.id} class="citygroup" style={{ '--c': stopColor(trip, s.id) }}>
          <h3><i />{s.name}<span class="sub">{fmtRange(s.start, s.end)}</span></h3>
          {mine.length > 0 && <ul class="cards">{mine.map(Stay)}</ul>}
          {ideas.length > 1 && <button class="link danger" onClick={() => { const u = update(tripId, (t) => { for (const h of ideas) delete t.stays[h.id]; }); toast(`${ideas.length} hotel ideas in ${s.name} removed`, u); }}>Remove all {ideas.length} hotel ideas in {s.name}</button>}
          {!mine.some((h) => !h.idea) && <button class="btn dashed" onClick={() => setEd({ stopId: s.id })}><Icon n="plus" />Add hotel in {s.name}</button>}
          {!mine.some((h) => !h.idea) && s.nights > 0 && <p class="rooms"><ExtLink href={roomsUrl(s)}>See rooms and prices for {fmtRange(s.start, s.end)}</ExtLink><span class="hint"> on Booking.com{trip.people ? `, ${trip.people} people` : ''}</span></p>}
        </section>;
      })}
      <header class="page-head second"><h2>Car</h2><button class="btn" onClick={() => setCar('new')}><Icon n="plus" />Add car</button></header>
      {!cars.length && <div class="empty"><p>No car yet. Add who it is from, pick-up and drop-off.</p></div>}
      <ul class="cards">{cars.map((c) => <li key={c.id} class="card">
        <button class="cardbtn stay" onClick={() => setCar(c.id)} aria-label={`Edit car from ${c.company}`}><b>{c.company}</b>{c.model && <span class="sub">{c.model}</span>}</button>
        <p class="inout"><span><small>Pick up</small>{fmtShort(c.pickupDate)}{c.pickupTime && `, ${c.pickupTime}`}<em>{c.pickupPlace}</em></span><span><small>Drop off</small>{fmtShort(c.dropDate)}{c.dropTime && `, ${c.dropTime}`}<em>{c.dropPlace}</em></span></p>
        <Issues a={a} k="carId" id={c.id} />
        {c.notes && <p class="notes">{c.notes}</p>}
        {c.phone && <div class="actions"><a class="btn small" href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}>Call</a></div>}
      </li>)}</ul>
      {ed && <StayForm key={ed.id || 'new'} trip={trip} tripId={tripId} route={route} id={ed.id} stopId={ed.stopId} onClose={() => setEd(null)} />}
      {car && <CarForm trip={trip} tripId={tripId} route={route} id={car} onClose={() => setCar(null)} />}
    </div>
  );
}
function StayForm({ trip, tripId, route, id, stopId, onClose }) {
  const h = (id && trip.stays[id]) || { stopId };
  const [sid, setSid] = useState(h.stopId);
  const [name, setName] = useState(h.name || '');
  const [addr, setAddr] = useState(h.address || '');
  const [site, setSite] = useState(h.website || '');
  const [tel, setTel] = useState(h.phone || '');
  const [loc, setLoc] = useState(hasLoc(h) ? { lat: h.lat, lon: h.lon } : null);
  const [found, setFound] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const s = route.byId[sid];
  const dates0 = stayDates(h, route), was = h.idea ? 'idea' : dates0 && h.bookedFrom === dates0.in && h.bookedTo === dates0.out ? 'booked' : '';
  const [from, setFrom] = useState(String(h.from | 0));
  const [nights, setNightsN] = useState(h.nights == null ? '' : String(h.nights));
  const [link, setLink] = useState(h.bookingUrl);
  const [read, setRead] = useState(null);
  const city = (x) => { setSid(x); setFrom('0'); setNightsN(''); };
  const take = (p, keepName) => { setLoc({ lat: p.lat, lon: p.lon }); if (!keepName) setName(p.name); setAddr(p.address || addr); setSite(p.website || site); setTel(p.phone || tel); setFound(null); };
  // Fills the form from a pasted Booking.com message or link.
  const paste = async (text) => {
    const b = readBooking(text);
    setErr(''); setFound(null); setRead(null);
    if (!b) { if (/https?:|www\./i.test(text)) setErr('That is not a Booking.com link. Type the hotel name instead.'); return; }
    if (!b.url) { setErr('Use the link of the hotel’s own page, not your booking or confirmation page.'); return; }
    setLink(b.url);
    if (!b.name) { setErr('This short link does not say which hotel it is. Paste the whole message from Booking.com (“Check out … on Booking.com!”), or type the hotel name below.'); return; }
    const fit = fitStay(trip, b, sid), stopId = fit.stopId || sid, stop = route.byId[stopId] || trip.stops[stopId];
    setName(b.name); if (stopId !== sid) city(stopId);
    if (fit.from !== undefined) { setFrom(String(fit.from)); setNightsN(fit.nights === null ? '' : String(fit.nights)); }
    const got = ['name', ...(fit.known ? ['city'] : []), ...(fit.from !== undefined ? ['dates'] : [])];
    const clash = !fit.known ? 'The link does not say which city. Check the city below.' : fit.clash ? `The link is for ${fmtRange(b.in, b.out)}, which does not fit your route. Check the dates.` : '';
    setBusy(true);
    try {
      let hits = [];
      for (const n of namesToTry(b.name, stop?.name)) {
        hits = (await searchPlace(n, stop)).places;
        const same = hits.filter((p) => sameHotel(b.name, p.name, stop?.name)), hit = same.find((p) => p.isHotel) || same[0];
        if (hit) { take(hit, true); setRead({ got: [...got, 'address', 'map position'], clash }); return; }
        if (hits.some((p) => p.isHotel)) break;
      }
      setRead({ got, clash }); hits = hits.filter((p) => p.isHotel);
      if (hits.length) setFound(hits); setErr(hits.length ? 'Is it one of these? If not, type the street address below and tap “Find on map”.' : 'Not found on the map by name. Type the street address below, then tap “Find on map”.');
    } catch (e) { setRead({ got, clash }); setErr(e.message); } finally { setBusy(false); }
  };
  const find = async () => {
    if (!name.trim()) return setErr('Type the hotel name first.');
    setBusy(true); setErr(''); setFound(null);
    try {
      const near = s || trip.stops[sid], r = await searchPlace(name, near);
      if (r.places.length) setFound(r.places);
      else {
        // A small guest house is often missing by name, but its street address is there.
        const at = addr.trim() ? (await searchPlace(addr, near)).places[0] : null;
        if (at) setLoc({ lat: at.lat, lon: at.lon }); else setErr(addr.trim() ? 'Not found on the map. Try only the street, number and town.' : 'Not found on the map. Type its street address below, then try again.');
      }
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <Dialog title={id ? `Edit ${h.name}` : 'Add hotel'} onClose={onClose}>
      <Form onCancel={onClose} skip={['website', 'stopId', 'cost', 'full', 'pay', 'cur', 'status']} danger={id && <button type="button" class="btn danger" onClick={remover(tripId, 'stays', id, h.name, onClose)}>Remove</button>}
        onSave={(v) => {
          const website = v.website ? safeUrl(v.website) : undefined;
          if (v.website && !website) throw new Error('Website: that is not a web address.');
          const d = stayDates({ stopId: sid, from: +v.from || 0, nights: v.nights === '' ? null : +v.nights }, route);
          if (v.status === 'booked' && (!d || d.over)) throw new Error('These nights do not fit your route, so they cannot be marked as booked. Check the city, first night and nights.');
          save(tripId, 'stays', id, { name: v.name, stopId: sid, address: v.address || undefined, website, phone: v.phone || undefined, notes: v.notes || undefined, ...moneyFrom(v), from: +v.from || 0, nights: v.nights === '' ? null : +v.nights, bookingUrl: link, idea: v.status === 'idea' ? true : undefined, ...(v.status === 'booked' ? { bookedFrom: d.in, bookedTo: d.out } : v.status !== was || v.status === 'idea' ? { bookedFrom: undefined, bookedTo: undefined } : {}), parking: v.parking || undefined, parkingNote: v.parkingNote || undefined, ...(v.parking !== (h.parking || '') ? { parkingUrl: undefined, parkingChecked: v.parking ? today() : undefined } : {}), checkInTime: v.checkInTime || undefined, checkOutTime: v.checkOutTime || undefined, lat: loc?.lat, lon: loc?.lon });
          onClose();
        }}>
        <Field label="Paste from Booking.com" hint="In Booking.com, tap Share, then Copy. Paste the whole message here."><input type="text" autocomplete="off" placeholder="Check out … on Booking.com!" onInput={(e) => { if (/booking\.com\/\S/i.test(e.currentTarget.value)) paste(e.currentTarget.value); }} /></Field>
        {read && <p class="msg info" role="status">Filled in: {read.got.join(', ')}. Check they match your booking. Booking.com does not share prices, parking or check-in times, so add those yourself.</p>}
        {read?.clash && <p class="msg warn">{read.clash}</p>}
        <Field label="Hotel name"><input name="name" required value={name} onInput={(e) => setName(e.currentTarget.value)} autocomplete="off" /></Field>
        <div class="actions tight"><button type="button" class="btn small" onClick={find} disabled={busy}>{busy ? 'Looking…' : loc ? 'Find on map again' : 'Find on map'}</button><span class={loc ? 'ok-t' : 'hint'}>{loc ? 'Map position set' : 'Fills in the address and drive times'}</span></div>
        {err && <p class="msg warn">{err}</p>}
        {found?.length > 0 && <ul class="results">{found.map((p) => <li key={p.osm}><div class="r-main"><b>{p.name}</b><span class="sub">{p.address}</span></div><button type="button" class="btn small" onClick={() => { take(p, !!read); setErr(''); }}>Use this</button></li>)}</ul>}
        <div class="grid2">
          <Field label="City"><select value={sid} onChange={(e) => city(e.currentTarget.value)}>{allStops(trip).map((x) => <option key={x.id} value={x.id}>{x.name}{x.removed ? ' (not on route)' : ''}</option>)}</select></Field>
          <Field label="Address"><input name="address" value={addr} onInput={(e) => setAddr(e.currentTarget.value)} /></Field>
          <Field label="First night"><select name="from" key={'f' + sid} value={from} onChange={(e) => setFrom(e.currentTarget.value)}>{Array.from({ length: Math.max(1, s?.nights || 1, +from + 1) }, (_, i) => <option key={i} value={i} selected={i === +from}>{s ? fmtShort(addDays(s.start, i)) : `Night ${i + 1}`}</option>)}</select></Field>
          <Field label="Nights" hint="Dates follow your route"><select name="nights" key={'n' + sid} value={nights} onChange={(e) => setNightsN(e.currentTarget.value)}><option value="" selected={nights === ''}>All nights there</option>{Array.from({ length: Math.max(s?.nights || 1, +nights) }, (_, i) => <option key={i} value={i + 1} selected={+nights === i + 1}>{i + 1}</option>)}</select></Field>
          <Field label="Status" class="span"><select name="status"><option value="" selected={!was}>Not marked as booked</option><option value="booked" selected={was === 'booked'}>Booked for these dates</option><option value="idea" selected={was === 'idea'}>Only an idea</option></select></Field>
          <MoneyFields trip={trip} item={h} />
          <Field label="Parking"><select name="parking"><option value="">Unconfirmed</option><option value="yes" selected={h.parking === 'yes'}>Yes</option><option value="no" selected={h.parking === 'no'}>No</option></select></Field>
          <Field label="Parking details"><input name="parkingNote" defaultValue={h.parkingNote} placeholder="Price, height limit" /></Field>
          <Field label="Check-in from"><input name="checkInTime" type="time" defaultValue={h.checkInTime} /></Field>
          <Field label="Check-out by"><input name="checkOutTime" type="time" defaultValue={h.checkOutTime} /></Field>
          <Field label="Phone"><input name="phone" type="tel" value={tel} onInput={(e) => setTel(e.currentTarget.value)} /></Field>
          <Field label="Website"><input name="website" inputmode="url" value={site} onInput={(e) => setSite(e.currentTarget.value)} /></Field>
        </div>
        <Field label="Notes" hint={NOTES_HINT}><textarea name="notes" rows="2" defaultValue={h.notes} /></Field>
      </Form>
    </Dialog>
  );
}
function CarForm({ trip, tripId, route, id, onClose }) {
  const c = trip.cars?.[id] || {};
  return (
    <Dialog title={id === 'new' ? 'Add car' : `Edit ${c.company}`} onClose={onClose}>
      <Form onCancel={onClose} danger={id !== 'new' && <button type="button" class="btn danger" onClick={remover(tripId, 'cars', id, c.company, onClose)}>Remove</button>}
        onSave={(v) => { if (`${v.dropDate}${v.dropTime}` < `${v.pickupDate}${v.pickupTime}`) throw new Error('The drop-off is before the pick-up.'); save(tripId, 'cars', id === 'new' ? null : id, v); onClose(); }}>
        <div class="grid2">
          <Field label="Hire company or person"><input name="company" required defaultValue={c.company} /></Field>
          <Field label="Car type"><input name="model" defaultValue={c.model} /></Field>
          <Field label="Pick-up place" class="span"><input name="pickupPlace" defaultValue={c.pickupPlace} /></Field>
          <Field label="Pick-up date"><input name="pickupDate" type="date" required defaultValue={c.pickupDate || route.start} /></Field>
          <Field label="Pick-up time"><input name="pickupTime" type="time" defaultValue={c.pickupTime} /></Field>
          <Field label="Drop-off place" class="span"><input name="dropPlace" defaultValue={c.dropPlace} /></Field>
          <Field label="Drop-off date"><input name="dropDate" type="date" required defaultValue={c.dropDate || route.end} /></Field>
          <Field label="Drop-off time"><input name="dropTime" type="time" defaultValue={c.dropTime} /></Field>
          <Field label="Phone"><input name="phone" type="tel" defaultValue={c.phone} /></Field>
        </div>
        <Field label="Notes" hint={NOTES_HINT}><textarea name="notes" rows="2" defaultValue={c.notes} /></Field>
      </Form>
    </Dialog>
  );
}
export { fmtDMY };
