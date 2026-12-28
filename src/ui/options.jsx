import { useMemo } from 'preact/hooks';
import { analyse } from '../core/plan.js';
import { addOption, dropOption, optionList, optionOf, viewOf } from '../core/options.js';
import { list, stayDates } from '../core/route.js';
import { fmtDur, fmtRange, fmtShort } from '../core/dates.js';
import { Dialog, Icon, stopColor } from './bits.jsx';

/** One tap changes which saved route the whole app shows. */
export function OptionSwitch({ trip, change, onCompare }) {
  const opts = optionList(trip);
  if (opts.length < 2) return null; // one route left: nothing to switch
  const cur = optionOf(trip);
  return (
    <div class="optswitch">
      <div class="seg" role="group" aria-label="Route option">{opts.map((o) => <button key={o.id} aria-pressed={o.id === cur} onClick={() => o.id !== cur && change(`Option ${o.name} is now your route`, (t) => { t.option = o.id; })}>{opts.length < 4 ? 'Option ' : ''}{o.name}</button>)}</div>
      <button class="link" onClick={onCompare}>Compare</button>
    </div>
  );
}
const driven = (d) => d.rows.reduce((n, r) => n + (r.leg?.min || 0), 0) + (d.back?.min || 0);
const guessed = (d) => d.rows.some((r) => r.leg?.est) || d.back?.est;

export function CompareOptions({ raw, trip, change, onClose }) {
  const opts = optionList(raw), cur = optionOf(raw);
  const cols = useMemo(() => (opts.length ? opts : [{ id: null, name: 'Your route' }]).map((o) => { const t = viewOf(raw, o.id); return { ...o, t, a: analyse(t) }; }), [raw]);
  // Days up to the end of a locked city are the same everywhere, so the comparison starts after it.
  const lockedEnd = cols[0].a.route.stops.filter((s) => s.locked).map((s) => s.end).sort().at(-1) || cols[0].a.route.start;
  const dates = [...new Set(cols.flatMap((c) => c.a.days.map((d) => d.date)))].filter((d) => d >= lockedEnd).sort();
  const total = (c) => { const d = c.a.days.filter((x) => x.date >= lockedEnd); return `${d.some(guessed) ? 'about ' : ''}${fmtDur(d.reduce((n, x) => n + driven(x), 0))}`; };
  const cells = (label, fn, cls = '') => <div class={`cmp-row ${cls}`} role="row"><div class="cmp-l" role="rowheader">{label}</div>{cols.map((c) => <div key={c.id} class={`cmp-c ${c.id === cur ? 'on' : ''}`} role="cell">{fn(c)}</div>)}</div>;
  return (
    <Dialog title="Compare options" wide onClose={onClose} footer={<>
      <button class="btn" onClick={() => change('New option saved, copied from the one you were on', (t) => { addOption(t); })}><Icon n="plus" />Save a new option</button>
    </>}>
      {opts.length < 2 && <p>You have one route so far. Save a new option to try other nights or another order, then compare the two here. Your current route is kept.</p>}
      {opts.length > 1 && <>
        <p class="hint">Flights, places and hotels are shared. Each option keeps its own nights and day plan.{lockedEnd > cols[0].a.route.start ? ` Days before ${fmtShort(lockedEnd)} are locked and the same in every option.` : ''}</p>
        <div class="cmp" role="table" aria-label="Options side by side" style={{ '--n': cols.length }}>
          {cells('', (c) => <><b class="cmp-h">Option {c.name}</b>{c.id === cur ? <span class="ok-t">In use</span> : <button class="btn small primary" onClick={() => { change(`Option ${c.name} is now your route`, (t) => { t.option = c.id; }); onClose(); }}>Use {c.name}</button>}</>, 'head')}
          {cells('Delete', (c) => c.id === cur ? <small>You are using this one</small> : <button class="btn small danger" onClick={() => { change(`Option ${c.name} deleted, your route is unchanged`, (t) => dropOption(t, c.id)); onClose(); }}>Delete {c.name}</button>)}
          {cells('Hotel nights', (c) => <ul>{c.a.route.stops.filter((s) => !s.locked).map((s) => <li key={s.id}><i style={{ background: stopColor(trip, s.id) }} /><span><b>{s.name}</b> {s.nights}<small>{fmtRange(s.start, s.end)}</small></span></li>)}</ul>)}
          {cells('City to city', (c) => <ul>{c.a.legs.map((l) => <li key={l.to.id}><span>{l.from.name} to {l.to.name}<small>{!l.leg ? 'not known' : l.leg.none ? 'No road' : `${l.leg.est ? 'about ' : ''}${fmtDur(l.leg.min)}, ${Math.round(l.leg.km)} km`}</small></span></li>)}</ul>)}
          {cells('All driving', (c) => <><b>{total(c)}</b><small>with stops on the way, {fmtRange(lockedEnd, c.a.route.end)}</small></>)}
          {dates.map((date) => cells(fmtShort(date), (c) => {
            const d = c.a.days.find((x) => x.date === date);
            if (!d) return <small>Not in this option</small>;
            return <><small class="where">{d.travel ? `${d.from.name} to ${d.to.name}` : d.to?.name}{driven(d) >= 1 ? `, ${guessed(d) ? 'about ' : ''}${fmtDur(driven(d))} driving` : ''}</small>{d.rows.length ? <ul>{d.rows.map((r) => <li key={r.place.id}><span>{r.place.name}</span></li>)}</ul> : <small>Nothing planned</small>}</>;
          }))}
          {cells('Problems', (c) => { const p = c.a.issues.filter((i) => i.level !== 'info'), n = c.a.issues.length - p.length; return <>{p.length ? <ul>{p.map((i) => <li key={i.id} class={`${i.level}-t`}>{i.text}</li>)}</ul> : <span class="ok-t">Nothing clashes</span>}{n > 0 && <small>{n} to check</small>}</>; })}
          {cells('Hotels booked', (c) => { const b = list(c.t.stays).filter((h) => !h.idea && stayDates(h, c.a.route)); return b.length ? <ul>{b.map((h) => <li key={h.id}><span>{h.name}</span></li>)}</ul> : <small>None yet</small>; })}
        </div>
      </>}
    </Dialog>
  );
}
