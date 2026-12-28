import { useMemo, useState } from 'preact/hooks';
import { duration, isFood, nearestStop, TYPES } from '../core/plan.js';
import { activeStops, allStops, buildRoute, list, movePlace, placeDate, uid } from '../core/route.js';
import { checkOpen, DAY_NAMES, fmtIntervals, hoursToWeek, weekToHours } from '../core/hours.js';
import { HALAL_METHODS, halalStatus } from '../core/halal.js';
import { blockedReason, safeUrl } from '../core/safety.js';
import { addDays, fmtDMY, fmtDur, fmtLong, fmtShort, isDate, today } from '../core/dates.js';
import { distKm, gmapsTo, hasLoc } from '../core/geo.js';
import { nearby, searchPlace } from '../services.js';
import { update } from '../store.js';
import { Dialog, ExtLink, Field, Form, Icon, NOTES_HINT, stopColor, toast } from './bits.jsx';

// Inside a tappable row the source is plain text; the link is on the place's own screen.
export function HalalBadge({ place, full, plain }) {
  if (!isFood(place)) return null;
  const h = halalStatus(place);
  return (
    <div class={`halal ${h.confirmed ? 'yes' : ''}`}>
      <strong>{h.label}</strong>
      <span>{h.url && !plain ? <ExtLink href={h.url}>{h.source}</ExtLink> : h.source}{h.checked ? `, checked ${fmtDMY(h.checked)}` : ', not checked'}</span>
      {full && h.stale && <span class="bad-t">Checked over a year ago. Check it again.</span>}
      {full && place.alcoholFree && <span>Listed as alcohol-free.</span>}
      {full && !h.confirmed && <span>Ask the restaurant before you go, then record it with “Edit”.</span>}
    </div>
  );
}
/** How a place's hours line up with every day you are in its city. */
export function openOnStay(place, stop) {
  const days = [];
  for (let i = 0; i <= stop.nights; i++) days.push(addDays(stop.start, i));
  const r = days.map((d) => ({ d, ...checkOpen(place, d, stop.cc) }));
  const shut = r.filter((x) => x.state === 'closed'), unk = r.some((x) => x.state === 'unknown');
  if (unk) return { level: 'info', text: `Opening hours not confirmed: ${r.find((x) => x.state === 'unknown').why}` };
  if (!shut.length) return { level: 'ok', text: `Open every day you are in ${stop.name}` };
  if (shut.length === r.length) return { level: 'bad', text: `Closed on all your dates in ${stop.name}` };
  return { level: 'warn', text: `Closed ${shut.map((x) => fmtShort(x.d)).join(', ')}` };
}
export function DaySelect({ trip, route, place, onPick, ideas = true, label = 'Move to day' }) {
  const cur = placeDate(place, route);
  const names = (d) => d.covering.map((s) => s.name).join(' → ');
  return (
    <select aria-label={`${label}: ${place.name || ''}`} value={cur || (place.day == null ? '' : 'x')} onChange={(e) => onPick(e.currentTarget.value || null)}>
      {place.day != null && !cur && <option value="x" disabled>Choose a new day</option>}
      {ideas && <option value="">Ideas (no day yet)</option>}
      {route.days.filter((d) => d.covering.length).map((d) => <option key={d.date} value={d.date}>Day {d.n}, {fmtShort(d.date)}, {names(d)}</option>)}
    </select>
  );
}
export function doMove(tripId, id, date, index) {
  let msg = '';
  const undo = update(tripId, (t) => {
    movePlace(t, id, date, index, nearestStop);
    msg = date ? `${t.places[id].name} moved to ${fmtShort(date)}` : `${t.places[id].name} moved to Ideas`;
  });
  if (undo) toast(msg, undo);
}

/** Takes a saved idea off the trip in one tap. Undo brings it back. */
export const RemoveIdea = ({ tripId, place }) => <button class="icon-btn" aria-label={`Remove ${place.name}`} title="Remove" onClick={() => { const undo = update(tripId, (t) => { delete t.places[place.id]; }); toast(`${place.name} removed`, undo); }}><Icon n="close" size={18} /></button>;
export function PlaceSheet({ trip, tripId, id, a, onClose, onSwap }) {
  const [edit, setEdit] = useState(false);
  const p = trip.places[id] && { id, ...trip.places[id] };
  if (!p) return null;
  const stop = a.route.byId[p.stopId], date = placeDate(p, a.route);
  const open = date && checkOpen(p, date, stop?.cc);
  const stay = !date && stop && openOnStay(p, stop);
  const issues = a.issues.filter((i) => i.placeId === id);
  if (edit) return <Dialog title={`Edit ${p.name}`} onClose={() => setEdit(false)}><PlaceForm trip={trip} place={p} onCancel={() => setEdit(false)} onSave={(v) => { update(tripId, (t) => { t.places[id] = { ...t.places[id], ...v }; }); setEdit(false); }} /></Dialog>;
  const patch = (o) => update(tripId, (t) => Object.assign(t.places[id], o));
  return (
    <Dialog title={p.name} onClose={onClose} footer={<>
      {hasLoc(p) && <ExtLink class="btn primary" href={gmapsTo(p)}><Icon n="go" />Directions</ExtLink>}
      <button class="btn" onClick={() => onSwap(p)}>Swap</button>
      <button class="btn" onClick={() => setEdit(true)}>Edit</button>
      <span class="grow" />
      <button class="btn danger" onClick={() => { const undo = update(tripId, (t) => { delete t.places[id]; }); onClose(); toast(`${p.name} removed`, undo); }}>Remove</button>
    </>}>
      <p class="sub">{TYPES[p.type]?.one}{p.cuisine ? `, ${p.cuisine}` : ''} in <b style={{ color: 'var(--ink)' }}>{trip.stops[p.stopId]?.name || 'no city'}</b>{p.address ? <><br />{p.address}</> : null}</p>
      {issues.map((i) => <p key={i.id} class={`msg ${i.level}`}>{i.text}</p>)}
      <HalalBadge place={p} full />
      <dl class="facts">
        <dt>{date ? fmtShort(date) : 'Opening'}</dt>
        <dd>{open ? (open.state === 'open' ? `Open ${fmtIntervals(open.intervals)}` : open.state === 'closed' ? 'Closed' : `Not confirmed: ${open.why}`) : stay ? stay.text : 'Pick a day to check'}</dd>
        <dt>Hours from</dt>
        <dd>{p.hours ? <>{p.hoursUrl ? <ExtLink href={p.hoursUrl}>{p.hoursSource || 'Source'}</ExtLink> : p.hoursSource || 'Entered by you'}{p.hoursChecked && `, checked ${fmtDMY(p.hoursChecked)}`}</> : 'No source yet'}</dd>
        {p.website && <><dt>Website</dt><dd><ExtLink href={p.website}>{new URL(p.website).hostname.replace(/^www\./, '')}</ExtLink></dd></>}
        {p.phone && <><dt>Phone</dt><dd><a href={`tel:${p.phone.replace(/[^+\d]/g, '')}`}>{p.phone}</a></dd></>}
        {p.url && <><dt>Listing</dt><dd><ExtLink href={p.url}>View on OpenStreetMap</ExtLink></dd></>}
      </dl>
      {p.hours && <details class="week"><summary>Weekly hours</summary>{hoursToWeek(p.hours).exact ? <table>{hoursToWeek(p.hours).week.map((v, i) => <tr key={i}><th>{DAY_NAMES[i]}</th><td>{v || 'not listed'}</td></tr>)}</table> : <p>{p.hours}</p>}</details>}
      <div class="grid2">
        <Field label="Day" class="span"><DaySelect trip={trip} route={a.route} place={p} onPick={(d) => doMove(tripId, id, d)} /></Field>
        <Field label="Set time" hint="Optional"><input type="time" value={p.time || ''} onChange={(e) => patch({ time: e.currentTarget.value || undefined })} /></Field>
        <Field label="Time there"><select value={duration(p)} onChange={(e) => patch({ dur: +e.currentTarget.value })}>{[...new Set([15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480, duration(p)])].sort((x, y) => x - y).map((m) => <option key={m} value={m}>{fmtDur(m)}</option>)}</select></Field>
      </div>
      {p.notes && <p class="notes">{p.notes}</p>}
    </Dialog>
  );
}

const parseLoc = (s) => {
  if (!s) return {};
  const m = s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m || Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) throw new Error('Map position: paste numbers like 43.8563, 18.4131.');
  return { lat: +m[1], lon: +m[2] };
};
export function PlaceForm({ trip, place = {}, onSave, onCancel, stopId, isNew }) {
  const [type, setType] = useState(place.type || 'sight');
  const [conf, setConf] = useState(!!place.halal?.confirmed);
  const [method, setMethod] = useState(place.halal?.method || 'website');
  const wk = useMemo(() => hoursToWeek(place.hours), []);
  const [week, setWeek] = useState(wk.week);
  const [raw, setRaw] = useState(!wk.exact);
  const food = type === 'food' || type === 'cafe';
  const save = (v) => {
    const out = { name: v.name, type: v.type, stopId: v.stopId, address: v.address || undefined, notes: v.notes || undefined, phone: v.phone || undefined };
    if (!v.name) throw new Error('Give the place a name.');
    const why = blockedReason({ ...place, ...out });
    if (why) throw new Error(`Not saved. Your rules leave out bars, clubs, alcohol and gambling, and ${why}.`);
    Object.assign(out, { lat: undefined, lon: undefined }, parseLoc(v.loc));
    out.website = v.website ? safeUrl(v.website) : undefined;
    if (v.website && !out.website) throw new Error('Website: that is not a web address.');
    out.hours = (raw ? v.rawHours : weekToHours(week)) || undefined;
    const typed = out.hours !== place.hours;
    if (out.hours) {
      if (checkOpen({ hours: out.hours }, today(), null).why === 'opening hours could not be read') throw new Error('Opening hours: that format could not be read.');
      const url = v.hoursUrl ? safeUrl(v.hoursUrl) : undefined;
      if (v.hoursUrl && !url) throw new Error('Hours source: that is not a web address.');
      out.hoursUrl = url; out.hoursChecked = v.hoursChecked || today();
      out.hoursSource = !typed && url === place.hoursUrl ? place.hoursSource : url ? new URL(url).hostname.replace(/^www\./, '') : 'Entered by you';
    } else Object.assign(out, { hoursUrl: undefined, hoursChecked: undefined, hoursSource: undefined });
    const cd = (v.closedDates || '').split(/[\s,;]+/).filter(Boolean);
    if (!cd.every(isDate)) throw new Error('Closed dates: write them like 2027-05-01.');
    out.closedDates = cd.length ? cd : undefined;
    if (food) {
      const url = v.halalUrl ? safeUrl(v.halalUrl) : undefined;
      if (v.halalUrl && !url) throw new Error('Halal source: that is not a web address.');
      if (conf) {
        if (!v.halalDate || v.halalDate > today()) throw new Error('Halal status: add the date you checked, today or earlier.');
        if ((method === 'certifier' || method === 'website') && !url) throw new Error('Halal status: add the web page that confirms it, or leave it unconfirmed.');
        out.halal = { confirmed: true, method, url, checked: v.halalDate };
      } else out.halal = place.halal && !place.halal.confirmed ? place.halal : { source: 'No halal source found', checked: today() };
    } else out.halal = undefined;
    onSave(out);
  };
  const stops = allStops(trip);
  return (
    <Form onSave={save} onCancel={onCancel} saveLabel={isNew ? 'Add place' : 'Save'} skip={['loc', 'rawHours', 'closedDates', 'website', 'type', 'stopId']}>
      <Field label="Name"><input name="name" required defaultValue={place.name} autocomplete="off" /></Field>
      <div class="grid2">
        <Field label="Type"><select name="type" value={type} onChange={(e) => setType(e.currentTarget.value)}>{Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.one}</option>)}</select></Field>
        <Field label="City"><select name="stopId" defaultValue={place.stopId || stopId}>{stops.map((s) => <option key={s.id} value={s.id} selected={s.id === (place.stopId || stopId)}>{s.name}{s.removed ? ' (not on route)' : ''}</option>)}</select></Field>
        <Field label="Address" class="span"><input name="address" defaultValue={place.address} /></Field>
        <Field label="Map position" class="span" hint="In Google Maps, press and hold the place, then copy the numbers. Needed for the map and drive times."><input name="loc" inputmode="text" placeholder="43.8563, 18.4131" defaultValue={hasLoc(place) ? `${place.lat}, ${place.lon}` : ''} /></Field>
        <Field label="Website"><input name="website" inputmode="url" defaultValue={place.website} /></Field>
        <Field label="Phone"><input name="phone" type="tel" defaultValue={place.phone} /></Field>
      </div>
      {food && <fieldset><legend>Halal status</legend>
        <label class="check"><input type="checkbox" checked={conf} onChange={(e) => setConf(e.currentTarget.checked)} />I have checked that this place is halal</label>
        {conf ? <div class="grid2">
          <Field label="How you checked"><select value={method} onChange={(e) => setMethod(e.currentTarget.value)}>{Object.entries(HALAL_METHODS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Field>
          <Field label="Date checked"><input name="halalDate" type="date" max={today()} defaultValue={place.halal?.confirmed ? place.halal.checked : today()} /></Field>
          <Field label="Web page that confirms it" class="span" hint={method === 'asked' || method === 'seen' ? 'Optional' : 'Required'}><input name="halalUrl" inputmode="url" defaultValue={place.halal?.confirmed ? place.halal.url : ''} /></Field>
        </div> : <p class="hint">It will show as “Unconfirmed”.</p>}
      </fieldset>}
      <fieldset><legend>Opening hours</legend>
        {raw ? <Field label="Hours" hint="These hours have seasons or special dates, so they are shown in map format."><input name="rawHours" defaultValue={place.hours} /></Field>
          : <div class="weekgrid">{DAY_NAMES.map((d, i) => <label key={d}><span>{d}</span><input value={week[i]} placeholder={i ? '' : '09:00-17:00, or closed'} aria-label={`${d} hours`} onInput={(e) => { const w = [...week]; w[i] = e.currentTarget.value; setWeek(w); }} />{i === 0 && <button type="button" class="link" onClick={() => setWeek(Array(7).fill(week[0]))}>Copy to all</button>}</label>)}</div>}
        {!wk.exact && <button type="button" class="link" onClick={() => setRaw(!raw)}>{raw ? 'Replace with simple weekly hours' : 'Keep the original hours'}</button>}
        <div class="grid2">
          <Field label="Where you found them" hint="Web page"><input name="hoursUrl" inputmode="url" defaultValue={place.hoursUrl} /></Field>
          <Field label="Date checked"><input name="hoursChecked" type="date" max={today()} defaultValue={place.hoursChecked || today()} /></Field>
          <Field label="Closed on these dates" class="span" hint="For example 2027-05-01, 2027-05-16"><input name="closedDates" defaultValue={(place.closedDates || []).join(', ')} /></Field>
        </div>
      </fieldset>
      <Field label="Notes" hint={NOTES_HINT}><textarea name="notes" rows="2" defaultValue={place.notes} /></Field>
    </Form>
  );
}

/** Find real places on the map, by type or by name, or type one in. Also used to swap. */
export function Finder({ trip, tripId, a, onClose, stopId, type: type0, swap, date: date0 }) {
  const stops = a.route.stops;
  const [mode, setMode] = useState('near');
  const [sid, setSid] = useState(stops.some((s) => s.id === (swap?.stopId || stopId)) ? swap?.stopId || stopId : stops[0]?.id);
  const [type, setType] = useState(swap?.type && swap.type !== 'other' ? swap.type : type0 || 'food');
  const [radius, setRadius] = useState(5);
  const [q, setQ] = useState('');
  const [day, setDay] = useState(date0 || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [res, setRes] = useState(null);
  const stop = a.route.byId[sid];
  const have = new Set(list(trip.places).map((p) => p.osm).filter(Boolean));
  const saved = swap ? list(trip.places).filter((p) => p.id !== swap.id && p.day == null && p.stopId === swap.stopId && isFood(p) === isFood(swap)) : [];

  const run = async (e) => {
    e?.preventDefault();
    if (!stop) return;
    setBusy(true); setErr(''); setRes(null);
    try {
      const r = mode === 'near' ? await nearby(type, stop, radius) : await searchPlace(q, stop);
      const rank = { ok: 0, warn: 1, info: 2, bad: 3 };
      r.places = r.places.filter((p) => !p.isHotel).map((p) => ({ p, open: openOnStay(p, stop) })).sort((x, y) => (mode === 'near' ? (rank[x.open.level] === 3) - (rank[y.open.level] === 3) : 0));
      setRes(r);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const add = (p) => {
    const { km, known, isHotel, ...clean } = p;
    const why = blockedReason(clean);
    if (why) return setErr(`Not added: ${why}.`);
    const undo = update(tripId, (t) => {
      const id = uid();
      t.places ||= {};
      t.places[id] = { ...clean, stopId: clean.stopId || sid, day: null };
      if (swap) take(t, id); else if (day) movePlace(t, id, day, undefined, nearestStop);
    });
    toast(swap ? `${swap.name} swapped for ${p.name}` : `${p.name} added${day ? ` to ${fmtShort(day)}` : ' to Ideas'}`, undo);
    if (swap) onClose(true);
  };
  // The new place takes the old one's day, position and time; the old one goes back to Ideas.
  const take = (t, id) => {
    const o = t.places[swap.id];
    Object.assign(t.places[id], { day: o.day ?? null, pos: o.pos ?? 0, stopId: o.stopId, time: o.time });
    o.day = null; delete o.time;
  };
  const useSaved = (p) => { const undo = update(tripId, (t) => take(t, p.id)); toast(`${swap.name} swapped for ${p.name}`, undo); onClose(true); };
  if (!stops.length) return <Dialog title="Add a place" onClose={() => onClose()}><p>Add a city to your route first, then you can look for places in it.</p></Dialog>;
  return (
    <Dialog wide title={swap ? `Swap ${swap.name}` : 'Add a place'} onClose={() => onClose()}>
      {saved.length > 0 && <section><h3>From your ideas</h3><ul class="results">{saved.map((p) => <li key={p.id}><div class="r-main"><b>{p.name}</b><HalalBadge place={p} /></div><button class="btn small" onClick={() => useSaved(p)}>Swap in</button></li>)}</ul></section>}
      <div class="seg" role="tablist">{[['near', 'Nearby'], ['name', 'By name'], ['own', 'Type it in']].map(([k, l]) => <button key={k} role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setRes(null); setErr(''); }}>{l}</button>)}</div>
      {mode === 'own' ? <PlaceForm trip={trip} isNew stopId={sid} place={{ type }} onCancel={() => onClose()} onSave={(v) => { add({ ...v, added: today() }); if (!swap) onClose(); }} /> : <>
        <form class="finder" onSubmit={run}>
          <Field label="City"><select value={sid} onChange={(e) => { setSid(e.currentTarget.value); setRes(null); }}>{stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          {mode === 'near' ? <>
            <Field label="Type"><select value={type} onChange={(e) => { setType(e.currentTarget.value); setRes(null); }}>{Object.entries(TYPES).filter(([k]) => k !== 'other').map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select></Field>
            <Field label="Within"><select value={radius} onChange={(e) => setRadius(+e.currentTarget.value)}>{[2, 5, 10, 25, 50].map((k) => <option key={k} value={k}>{k} km</option>)}</select></Field>
          </> : <Field label="Name" class="grow"><input required value={q} onInput={(e) => setQ(e.currentTarget.value)} autofocus /></Field>}
          {!swap && <Field label="Add to"><select value={day} onChange={(e) => setDay(e.currentTarget.value)}><option value="">Ideas</option>{a.route.days.map((d) => <option key={d.date} value={d.date}>Day {d.n}, {fmtShort(d.date)}</option>)}</select></Field>}
          <button class="btn primary" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
        </form>
        {err && <p class="msg bad" role="alert">{err}</p>}
        {res?.note && <p class="msg warn">{res.note}</p>}
        {res && <p class="hint" role="status">{res.places.length ? `${res.places.length} found.` : mode === 'near' ? 'Nothing found. Try a wider distance, or search by name.' : 'Nothing found near this city. Check the spelling, or use “Type it in”.'}{res.hidden ? ` ${res.hidden} left out: unnamed, closed for good, or against your rules.` : ''}</p>}
        {res && <ul class="results">{res.places.map(({ p, open }) => (
          <li key={p.osm}>
            <div class="r-main"><b>{p.name}</b>
              <span class="sub">{TYPES[p.type].one}{p.cuisine ? `, ${p.cuisine}` : ''}{p.km != null || hasLoc(stop) ? `, ${(p.km ?? distKm(stop, p)).toFixed(1)} km from centre` : ''}</span>
              <span class={`open ${open.level}`}>{open.text}</span>
              <HalalBadge place={p} />
              <ExtLink class="sub" href={p.url}>See the listing</ExtLink>
            </div>
            {have.has(p.osm) ? <span class="sub">On your trip</span> : p.halal?.no ? <span class="bad-t">Not halal</span> : <button class="btn small" onClick={() => add(p)}>{swap ? 'Swap in' : 'Add'}</button>}
          </li>))}</ul>}
        <p class="credit">Places from <ExtLink href="https://www.openstreetmap.org/copyright">OpenStreetMap</ExtLink>. Its hours can be out of date, so check the ones that matter most.</p>
      </>}
    </Dialog>
  );
}
export { fmtLong, activeStops, buildRoute, stopColor };
