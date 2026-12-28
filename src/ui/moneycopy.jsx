import { useEffect, useRef, useState } from 'preact/hooks';
import { applyCopy, choose, COPY, nothingToDo, pickTrip, planCopy, readEntry } from '../core/moneycopy.js';
import { fmtMoney } from '../core/money.js';
import { fmtRange, fmtShort } from '../core/dates.js';
import * as store from '../store.js';
import { Dialog, Field, toast } from './bits.jsx';

const things = (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
const last = {}; // per trip: when it was last read on this device, and what came back

/** Copies trip spending from Money Tracker by itself whenever Costs is open, leaving out what is already here. */
export function MoneyCopy({ trip, tripId, route }) {
  const config = globalThis.WAYPOST_CONFIG?.money;
  const [on, setOn] = useState(null), [form, setForm] = useState(false), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const [seen, setSeen] = useState(last[tripId] || null), running = useRef(false), alive = useRef(true), api = useRef(null);
  const dates = useRef(route); dates.current = route;
  const run = async (asked, pick) => {
    if (running.current || !api.current) return;
    running.current = true; setBusy(true); setErr('');
    try {
      const trips = await api.current.readTrips(config), now = () => store.state.trips[tripId];
      const src = pick ? trips.find((t) => t.id === pick) : pickTrip(trips, dates.current, now()?.money?.src);
      if (!src) { keepSeen({ at: Date.now(), trips, src: null, entries: [] }); return; }
      const entries = (await api.current.readSpending(config, src.id)).map(readEntry).filter(Boolean);
      if (!now()) return;
      const p = planCopy(now(), src, entries);
      if (!nothingToDo(p, now())) {
        const undo = store.update(tripId, (t) => applyCopy(t, p)), n = p.add.length;
        const said = [n && `${things(n)} copied`, p.change.length && `${p.change.length} updated`, p.drop.length && `${p.drop.length} taken out`].filter(Boolean).join(', ');
        // Undone copies stay out, or the next look at Money Tracker would bring them straight back.
        if (said) toast(`Money Tracker: ${said}`, undo && (() => { undo(); store.update(tripId, (t) => { for (const e of p.add) choose(t, e.id, 'skip'); t.money.src = src.id; }); }));
      } else if (asked) toast('Nothing new in Money Tracker');
      keepSeen({ at: Date.now(), trips, src, entries });
    } catch (e) { if (alive.current) { if (e.signin) { setOn(false); } setErr(e.message); } } finally { running.current = false; if (alive.current) setBusy(false); }
  };
  const keepSeen = (x) => { last[tripId] = x; if (alive.current) setSeen(x); };
  useEffect(() => {
    if (!config) return;
    alive.current = true;
    const look = () => { if (!document.hidden && api.current && Date.now() - (last[tripId]?.at || 0) > 20000) api.current.connected(config).then((yes) => yes && run()); };
    import('../moneylink.js').then(async (m) => { api.current = m; const yes = await m.connected(config); if (!alive.current) return; setOn(yes); if (yes) look(); }).catch(() => alive.current && setOn(false));
    addEventListener('online', look); addEventListener('visibilitychange', look);
    return () => { alive.current = false; removeEventListener('online', look); removeEventListener('visibilitychange', look); };
  }, [tripId]);
  if (!config || on === null) return null;

  const plan = on && seen?.src ? planCopy(trip, seen.src, seen.entries) : null, held = plan?.held || [];
  const copied = Object.keys(trip.costs || {}).filter((k) => k.startsWith(COPY)).length;
  const keep = (e, v, more) => { store.update(tripId, (t) => { choose(t, e.id, v); more?.(t); applyCopy(t, planCopy(t, seen.src, seen.entries)); }); };
  const leave = async () => { await api.current.disconnect(config); delete last[tripId]; setSeen(null); setErr(''); setOn(false); };
  return (
    <section class="card moneycopy" aria-label="Money Tracker">
      <h3>Money Tracker</h3>
      {!on && <><p>{copied ? `${things(copied)} copied so far. Connect this device to copy new ones.` : 'Log your trip spending in Money Tracker, and it is copied here by itself. Anything already here is left out.'}</p>
        {err && <p class="msg warn" role="alert">{err}</p>}
        <button class="btn primary" onClick={() => { setErr(''); setForm(true); }}>Copy from Money Tracker</button></>}
      {on && <>
        {seen && !seen.src ? <Choose trips={seen.trips} lost={!!trip.money?.src} onPick={(id) => run(true, id)} busy={busy} />
          : <p role="status">{busy ? 'Checking…' : seen ? `${copied ? things(copied) : 'Nothing'} copied from “${seen.src.name}”. New spending is added when you open Costs.` : err ? 'Not checked yet.' : 'Checking…'}</p>}
        {err && <p class="msg warn" role="alert">{err}</p>}
        <div class="actions">{(!seen || seen.src || err) && <button class="btn" disabled={busy} onClick={() => run(true)}>Copy now</button>}
          {held.length > 0 && <button class="btn" onClick={() => setShow(true)}>{held.length} left out</button>}
          <button class="link" onClick={leave}>Disconnect</button></div></>}
      {form && <Connect onClose={() => setForm(false)} onSave={async (e, p) => { await api.current.connect(config, e, p); setForm(false); setOn(true); run(); }} />}
      {show && <Dialog title="Left out" onClose={() => setShow(false)}>
        <p class="hint">These are in Money Tracker but look like something already in this trip, so they are not counted twice.</p>
        {held.length ? <ul class="heldlist">{held.map((h) => { const s = h.rest && trip.stays?.[h.id]; return <li key={h.e.id}><div><b>{h.e.name}</b> {fmtMoney(h.e.cost, h.e.cur)}<small>{[h.e.date && fmtShort(h.e.date), h.text].filter(Boolean).join('. ')}</small></div>
          <span class="held-btns">{s && <button class="btn small primary" onClick={() => keep(h.e, h.ref, (t) => { t.stays[h.id].cost = t.stays[h.id].full; delete t.stays[h.id].full; })}>Mark as paid</button>}
            <button class="btn small" onClick={() => keep(h.e, 'add')}>Add anyway</button></span></li>; })}</ul> : <p>Nothing is left out now.</p>}
      </Dialog>}
    </section>
  );
}
function Choose({ trips, lost, onPick, busy }) {
  if (!trips.length) return <p>There is no trip in Money Tracker yet. Make one there under Savings, New trip, then tap “Copy now”.</p>;
  return <><p>{lost ? 'The trip you copied from is no longer in Money Tracker. What was copied stays here.' : 'Which Money Tracker trip is this one?'}</p>
    <div class="actions">{trips.map((t) => <button key={t.id} class="btn" disabled={busy} onClick={() => onPick(t.id)}>{t.name}{t.start && t.end ? `, ${fmtRange(t.start, t.end)}` : ''}</button>)}</div></>;
}
function Connect({ onSave, onClose }) {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async (e) => { e.preventDefault(); const f = new FormData(e.target); setErr(''); setBusy(true); try { await onSave(f.get('email'), f.get('password')); } catch (x) { setErr(x.message); setBusy(false); } };
  return <Dialog title="Connect Money Tracker" onClose={onClose}><form onSubmit={go}>
    <p>Sign in with your <b>Money Tracker</b> login. You only do this once on this device.</p>
    <Field label="Money Tracker email"><input name="email" type="email" required autocomplete="off" /></Field>
    <Field label="Money Tracker password"><input name="password" type="password" required autocomplete="off" /></Field>
    <p class="hint">Waypost only reads your trip spending. It never changes Money Tracker, and your password is not saved.</p>
    {err && <p class="msg bad" role="alert">{err}</p>}
    <div class="actions"><button class="btn primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button><button type="button" class="btn" onClick={onClose}>Cancel</button></div>
  </form></Dialog>;
}
