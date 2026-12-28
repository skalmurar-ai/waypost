import { useEffect, useRef, useState } from 'preact/hooks';
import Sortable from 'sortablejs';
import { addStop, allStops, deleteStop, list, moveStop, removeStop, restoreStop, setNights } from '../core/route.js';
import { addDays, diffDays, fmtDur, fmtLong, fmtRange, fmtShort, toMin } from '../core/dates.js';
import { stretchStart, usedElsewhere } from '../core/options.js';
import { searchCity } from '../services.js';
import { Dialog, Field, Icon, stopColor } from './bits.jsx';

const legText = (l) => (!l ? '' : l.none ? 'No road' : `${l.est ? '~' : ''}${fmtDur(l.min)}`);
export const Nights = ({ stop, change }) => (stop.locked ? <span class="locked"><Icon n="lock" size={16} />{stop.nights} {stop.nights === 1 ? 'night' : 'nights'}, locked</span> :
  <span class="stepper">
    <button aria-label={`One night less in ${stop.name}`} disabled={stop.nights <= 0} onClick={() => change(`${stop.name}: ${stop.nights - 1} nights`, (t) => setNights(t, stop.id, stop.nights - 1))}><Icon n="minus" size={18} /></button>
    <output>{stop.nights} {stop.nights === 1 ? 'night' : 'nights'}</output>
    <button aria-label={`One night more in ${stop.name}`} onClick={() => change(`${stop.name}: ${stop.nights + 1} nights`, (t) => setNights(t, stop.id, stop.nights + 1))}><Icon n="plus" size={18} /></button>
  </span>
);
export function RouteRibbon({ trip, a, change, onEdit, children }) {
  return (
    <nav class="ribbon" aria-label="Route">
      {children}
      <ol>{a.route.stops.map((s, i) => [
        i > 0 && <li key={s.id + 'l'} class={`hop ${a.legs[i - 1].leg?.none ? 'none' : ''}`}><span>{legText(a.legs[i - 1].leg)}</span></li>,
        <li key={s.id} class="station" style={{ '--c': stopColor(trip, s.id) }}><b>{s.name}</b><small>{fmtRange(s.start, s.end)}</small><Nights stop={s} change={change} /></li>,
      ])}</ol>
      <button class="btn small" onClick={onEdit}>{a.route.stops.length ? 'Edit route' : 'Add your first city'}</button>
    </nav>
  );
}
export function CitySearch({ onPick, label = 'Add a city' }) {
  const [q, setQ] = useState(''), [res, setRes] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async (e) => {
    e.preventDefault(); e.stopPropagation();
    if (!q.trim()) return;
    setBusy(true); setErr(''); setRes(null);
    try { const r = await searchCity(q.trim()); setRes(r); if (!r.length) setErr('No city found with that name. Check the spelling.'); } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  return (
    <div class="citysearch">
      <form class="finder" onSubmit={go}><Field label={label} class="grow"><input value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="City name" autocomplete="off" /></Field><button class="btn" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button></form>
      {err && <p class="msg warn" role="alert">{err}</p>}
      {res?.length > 0 && <ul class="results">{res.map((c, i) => <li key={i}><div class="r-main"><b>{c.name}</b><span class="sub">{c.region}</span></div><button class="btn small" onClick={() => { onPick(c); setRes(null); setQ(''); }}>Add</button></li>)}</ul>}
    </div>
  );
}
const plural = (n) => `${n} ${n === 1 ? 'night' : 'nights'}`;
/** A new start date can mean two things, so it asks: more nights in the first city, or the whole trip on other days. */
function NewStart({ trip, a, date, change, onDone }) {
  const first = a.route.stops[0], n = first.nights + diffDays(date, trip.startDate), locked = a.route.stops.some((s) => s.locked);
  const hotels = list(trip.stays).filter((h) => h.stopId === first.id && h.bookedFrom === trip.startDate), flights = list(trip.flights).filter((f) => (f.arrDate || f.depDate) === trip.startDate);
  const [also, setAlso] = useState({}), tick = (k) => <input type="checkbox" checked={!!also[k]} onChange={(e) => setAlso({ ...also, [k]: e.currentTarget.checked })} />;
  const leaves = (f) => { const day = addDays(f.depDate, diffDays(trip.startDate, date)); return `${f.no} leaves ${f.depTime ? `at ${f.depTime} ` : ''}on ${fmtShort(day)} instead${toMin(f.depTime) != null && toMin(f.depTime) < 300 ? `, so you go to the airport on ${fmtLong(addDays(day, -1)).split(' ')[0]} night` : ''}`; };
  return <section class="newstart" aria-label="New start date"><h3>Start on {fmtShort(date)}</h3>
    {n >= 1 && <>{hotels.map((h) => <label key={h.id} class="tick">{tick(h.id)}<span>{h.name} is booked from {fmtShort(date)} too</span></label>)}
      {flights.map((f) => <label key={f.id} class="tick">{tick(f.id)}<span>{leaves(f)}</span></label>)}
      <button class="btn primary" onClick={() => { const on = (x) => x.filter((y) => also[y.id]).map((y) => y.id); change(`${first.name} is now ${fmtRange(date, first.end)}, ${plural(n)}`, (t) => stretchStart(t, date, { stays: on(hotels), flights: on(flights) }), first.id); onDone(); }}>Change only {first.name}, to {plural(n)}</button>
      <p class="hint">Your other cities and planned days keep their dates.</p></>}
    {!locked && <button class="btn" onClick={() => { change('Start date changed', (t) => { t.startDate = date; }); onDone(); }}>Move the whole trip</button>}
    {n < 1 && locked && <p class="msg warn">A city is locked to its dates. Unlock it first to move the trip.</p>}
    <button class="link" onClick={onDone}>Keep {fmtShort(trip.startDate)}</button></section>;
}
export function RouteEditor({ raw, trip, a, change, onClose }) {
  const [start, setStart] = useState(null);
  const ref = useRef(), latest = useRef(change);
  latest.current = change;
  const stops = a.route.stops, parked = allStops(trip).filter((s) => s.removed);
  useEffect(() => {
    if (!ref.current) return;
    const s = Sortable.create(ref.current, { handle: '.grip', animation: 150, draggable: 'li', onEnd(e) {
      if (e.oldIndex === e.newIndex) return;
      const id = e.item.dataset.id, name = e.item.dataset.name;
      e.item.remove(); e.from.insertBefore(e.item, e.from.children[e.oldIndex] || null);
      latest.current(`${name} moved`, (t) => moveStop(t, id, e.newIndex));
    } });
    return () => s.destroy();
  }, []);
  const count = (id) => list(trip.places).filter((p) => p.stopId === id).length + list(trip.stays).filter((p) => p.stopId === id).length;
  return (
    <Dialog title="Edit route" onClose={onClose} footer={<button class="btn primary" onClick={onClose}>Done</button>}>
      <Field label="Trip starts"><input type="date" value={start || trip.startDate} onChange={(e) => { const v = e.currentTarget.value; if (!v || v < '2000') return; if (stops.length) setStart(v === trip.startDate ? null : v); else change('Start date changed', (t) => { t.startDate = v; }); }} /></Field>
      {start && stops.length > 0 && <NewStart key={start} trip={trip} a={a} date={start} change={change} onDone={() => setStart(null)} />}
      <ol class="stops" ref={ref}>{stops.map((s, i) => (
        <li key={s.id} data-id={s.id} data-name={s.name} style={{ '--c': stopColor(trip, s.id) }}>
          <span class="grip" aria-hidden="true"><Icon n="grip" /></span>
          <span class="r-main"><b>{s.name}</b><span class="sub">{fmtRange(s.start, s.end)}</span></span>
          <Nights stop={s} change={change} />
          <span class="ord">
            <button class="icon-btn" aria-label={s.locked ? `Unlock ${s.name}` : `Lock ${s.name} to these dates`} aria-pressed={!!s.locked} onClick={() => change(s.locked ? `${s.name} unlocked` : `${s.name} locked to ${fmtRange(s.start, s.end)}`, (t) => { if (s.locked) delete t.stops[s.id].locked; else t.stops[s.id].locked = true; })}><Icon n={s.locked ? 'lock' : 'unlock'} /></button>
            <button class="icon-btn" aria-label={`Move ${s.name} earlier`} disabled={i === 0} onClick={() => change(`${s.name} moved`, (t) => moveStop(t, s.id, i - 1))}><Icon n="up" /></button>
            <button class="icon-btn" aria-label={`Move ${s.name} later`} disabled={i === stops.length - 1} onClick={() => change(`${s.name} moved`, (t) => moveStop(t, s.id, i + 1))}><Icon n="down" /></button>
            <button class="icon-btn" aria-label={`Take ${s.name} off the route`} onClick={() => change(`${s.name} taken off the route`, (t) => removeStop(t, s.id))}><Icon n="close" /></button>
          </span>
        </li>))}</ol>
      <CitySearch label={stops.length ? 'Add a city' : 'Add your first city'} onPick={(c) => change(`${c.name} added`, (t) => addStop(t, { name: c.name, country: c.country, cc: c.cc, lat: c.lat, lon: c.lon, added: Date.now() }))} />
      {parked.length > 0 && <section><h3>Off the route</h3><p class="hint">Their places and hotels are kept in case you switch back.</p>
        <ul class="results">{parked.map((s) => <li key={s.id}><div class="r-main"><b>{s.name}</b><span class="sub">{count(s.id)} saved</span></div><button class="btn small" onClick={() => change(`${s.name} is back on the route`, (t) => restoreStop(t, s.id))}>Put back</button>{usedElsewhere(raw, s.id).length ? <span class="hint">In option {usedElsewhere(raw, s.id).join(', ')}</span> : <button class="btn small danger" onClick={() => change(`${s.name} deleted`, (t) => deleteStop(t, s.id))}>Delete</button>}</li>)}</ul></section>}
    </Dialog>
  );
}
