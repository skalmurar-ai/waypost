import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { lockBroken, optionList, viewOf } from './core/options.js';
import { analyse, neededLegs, newIssues } from './core/plan.js';
import { activeStops, addStop, buildRoute, list, uid } from './core/route.js';
import { setHolidayProvider } from './core/hours.js';
import { legKey } from './core/geo.js';
import { clone } from './core/diff.js';
import { cleanTrip } from './core/importer.js';
import { fmtDMY, fmtRange, isDate, today } from './core/dates.js';
import { driveLeg, refreshHours } from './services.js';
import * as store from './store.js';
import { Dialog, Field, Form, clearToast, Icon, stopColor, toast, Toasts, useOnline, useStore } from './ui/bits.jsx';
import { Finder, PlaceSheet } from './ui/places.jsx';
import { MapView } from './ui/mapview.jsx';
import { PlanView } from './ui/planview.jsx';
import { FlightsView, StaysView } from './ui/bookings.jsx';
import { CostsView } from './ui/costs.jsx';
import { CitySearch, RouteEditor, RouteRibbon } from './ui/route.jsx';
import { CompareOptions, OptionSwitch } from './ui/options.jsx';

const parse = () => { const [, t, id, tab] = location.hash.split('/'); return t === 'trip' && id ? { id, tab: tab || 'plan' } : {}; };
const go = (h) => { location.hash = h; };
function useHash() {
  const [r, set] = useState(parse());
  useEffect(() => { const f = () => { set(parse()); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}
const SYNC = { device: 'On this device only', connecting: 'Connecting…', synced: 'Synced', saving: 'Saving…', offline: 'Offline, changes will sync later', blocked: 'Sync is blocked on this device', error: 'Sync problem: sign in again' };
const HELP = {
  offline: ['This device cannot reach your account. Your trips still open, and changes are kept here until the internet is back.', 'If other websites work, turn off any VPN and try again.'],
  blocked: ['Your internet works and your account answers, but something on this device is blocking live sync. Your changes are safe here until it gets through.', 'It is usually an ad blocker, a VPN or security software. Turn it off for this website, then try again. In a browser, a private window without extensions is a quick way to test.'],
  error: ['Your account did not accept this device’s sign-in. Your trips still open here.', 'If trying again does not help, sign out from the Trips page and sign in again. If it warns about unsynced changes, choose “Stay signed in” and save your trip to a file first.'],
};
function Sync({ s }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), help = HELP[s.sync];
  return <><span role="status">{help ? <button class={`sync ${s.sync}`} onClick={() => setOpen(true)}>{SYNC[s.sync]}</button> : <span class={`sync ${s.sync}`}>{SYNC[s.sync]}</span>}</span>
    {open && <Dialog title={help ? SYNC[s.sync] : 'Sync'} onClose={() => setOpen(false)}>{help ? help.map((x) => <p key={x} class="para">{x}</p>) : <p>{s.sync === 'synced' ? 'Everything is synced.' : 'Connecting to your account…'}</p>}
      <div class="actions">{s.sync !== 'synced' && <button class="btn primary" disabled={busy} onClick={async () => { setBusy(true); await store.auth.retry(); setBusy(false); }}>{busy ? 'Trying…' : 'Try again'}</button>}<button class="btn" onClick={() => setOpen(false)}>Close</button></div></Dialog>}</>;
}

let installEvent = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; store.set({}); });
addEventListener('appinstalled', () => { installEvent = null; store.set({}); });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
function InstallHint() {
  if (standalone()) return null;
  if (installEvent) return <p class="install"><span>Install this app to open it from your desktop.</span><button class="btn small" onClick={() => installEvent.prompt()}>Install</button></p>;
  if (isIOS()) return <p class="install">To install: tap Share in Safari, then “Add to Home Screen”.</p>;
  return null;
}

function SignIn() {
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [email, setEmail] = useState('');
  const submit = async (e) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await store.auth.signIn(email, new FormData(e.target).get('password')); } catch (x) {
      setErr(/network/.test(x.code) ? 'No internet. You need it the first time you sign in on a device.' : /too-many/.test(x.code) ? 'Too many tries. Wait a few minutes, then try again.' : 'That email and password do not match.');
    }
    setBusy(false);
  };
  return <main class="signin"><h1>Waypost</h1><p>Sign in to see your trips.</p>
    <form onSubmit={submit}>
      <Field label="Email"><input type="email" required autocomplete="username" value={email} onInput={(e) => setEmail(e.currentTarget.value)} /></Field>
      <Field label="Password"><input name="password" type="password" required autocomplete="current-password" /></Field>
      {err && <p class="msg bad" role="alert">{err}</p>}
      <button class="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <button type="button" class="link" onClick={async () => { if (!email) return setErr('Type your email first.'); try { await store.auth.reset(email); } catch { /* same message either way */ } setErr(''); toast('If that email has an account, a reset link is on its way.'); }}>Forgot password</button>
    </form></main>;
}

function Home({ s }) {
  const [add, setAdd] = useState(false), [first, setFirst] = useState(null), [out, setOut] = useState(false);
  const file = useRef();
  const local = s.mode === 'cloud' ? store.localTrips() : {};
  const trips = Object.entries(s.trips).filter(([, t]) => t.name && isDate(t.startDate)).map(([id, t]) => ({ id, t, r: buildRoute(t) })).sort((x, y) => x.t.startDate.localeCompare(y.t.startDate));
  const now = today();
  const open = async (e) => {
    const f = e.currentTarget.files[0]; e.currentTarget.value = '';
    if (!f) return;
    try { const { trip, dropped } = cleanTrip(JSON.parse(await f.text())); const id = store.createTrip(trip); toast(dropped.length ? `Opened. ${dropped.length} left out: ${dropped[0]}` : `${trip.name} opened`); go(`#/trip/${id}`); } catch (x) { toast(x instanceof SyntaxError ? 'That file could not be read.' : x.message); }
  };
  const Card = ({ id, t, r }) => <li><a class="tripcard" href={`#/trip/${id}`}><h3>{t.name}</h3><p>{fmtRange(r.start, r.end)} {r.end.slice(0, 4)}</p><div class="strip">{r.stops.map((x) => <span key={x.id} style={{ '--c': stopColor(t, x.id), flexGrow: Math.max(1, x.nights) }}>{x.name}</span>)}</div></a></li>;
  const groups = [['Coming up', trips.filter((x) => x.r.end >= now)], ['Past trips', trips.filter((x) => x.r.end < now).reverse()]];
  return <main class="home">
    <header class="page-head"><h1>Trips</h1><button class="btn" onClick={() => file.current.click()}>Open trip file</button><button class="btn primary" onClick={() => { setFirst(null); setAdd(true); }}><Icon n="plus" />New trip</button></header>
    <input ref={file} type="file" accept=".json,application/json" hidden onChange={open} />
    <InstallHint />
    {s.mode === 'local' && <p class="msg info">Trips are saved on this device only. Sync turns on once your private sign-in is set up.</p>}
    {Object.keys(local).length > 0 && <p class="msg warn act"><span>{Object.keys(local).length} trip{Object.keys(local).length > 1 ? 's' : ''} on this device {Object.keys(local).length > 1 ? 'are' : 'is'} not in your account yet.</span><button class="btn small" onClick={() => { Object.values(local).forEach((t) => store.createTrip(t)); store.clearLocalTrips(); store.set({}); toast('Moved to your account'); }}>Move to my account</button></p>}
    {!s.loaded ? <p class="hint">Loading your trips…</p> : !trips.length && <div class="empty"><p>No trips yet. Start with a name, a date and your first city.</p></div>}
    {groups.map(([l, x]) => x.length > 0 && <section key={l}><h2>{l}</h2><ul class="trips">{x.map((y) => <Card key={y.id} {...y} />)}</ul></section>)}
    <footer class="foot"><Sync s={s} />{s.user && <><span>{s.user.email}</span><button class="link" onClick={async () => { if (!(await store.auth.signOut())) setOut(true); }}>Sign out</button></>}</footer>
    {out && <Dialog title="Some changes have not synced" onClose={() => setOut(false)}><p>This device has changes that have not reached your account. Signing out now loses them. Connect to the internet and wait for “Synced” to keep them.</p><div class="actions"><button class="btn primary" onClick={() => setOut(false)}>Stay signed in</button><button class="btn danger" onClick={() => store.auth.signOut(true)}>Sign out and lose them</button></div></Dialog>}
    {add && <Dialog title="New trip" onClose={() => setAdd(false)}>
      {first ? <p class="picked"><span>First city: <b>{first.name}</b></span><button class="link" onClick={() => setFirst(null)}>Change</button></p> : <CitySearch label="First city (optional)" onPick={setFirst} />}
      <Form saveLabel="Create trip" onCancel={() => setAdd(false)} onSave={(v) => {
        const t = { name: v.name, startDate: v.startDate, stops: {} };
        if (first) addStop(t, { name: first.name, country: first.country, cc: first.cc, lat: first.lat, lon: first.lon, added: Date.now(), nights: 3 });
        const id = store.createTrip(t); setAdd(false); go(`#/trip/${id}`);
      }}><div class="grid2"><Field label="Trip name"><input name="name" required maxlength="80" /></Field><Field label="First day"><input name="startDate" type="date" required /></Field></div></Form>
    </Dialog>}
  </main>;
}

// Real drive times are fetched in the background, one at a time, whenever the plan needs new ones.
const failed = new Map();
let working = false;
async function fillLegs(tripId) {
  if (working) return;
  working = true;
  try {
    for (let guard = 0; guard < 200; guard++) {
      // Every saved option needs its drive times, so they can be compared.
      const t = store.state.raw[tripId], opts = t ? optionList(t) : [];
      const next = t && (opts.length ? opts.map((o) => viewOf(t, o.id)) : [t]).flatMap((v) => neededLegs(v)).find(([x, y]) => Date.now() - (failed.get(legKey(x, y)) || 0) > 120000);
      if (!next) break;
      const k = legKey(...next);
      try {
        const leg = await driveLeg(...next);
        store.update(tripId, (d) => { d.legs ||= {}; if (Object.keys(d.legs).length > 400) d.legs = {}; d.legs[k] = leg; });
      } catch { failed.set(k, Date.now()); if (!navigator.onLine) break; }
    }
  } finally { working = false; }
}

const TABS = [['flights', 'Flights', 'plane'], ['stays', 'Stays and car', 'bed'], ['map', 'Map', 'map'], ['plan', 'Plan', 'plan'], ['costs', 'Costs', 'wallet']];
function Trip({ s, id, tab }) {
  const trip = s.trips[id];
  const online = useOnline();
  const a = useMemo(() => trip && analyse(trip), [trip, s.holidays]);
  const [sheet, setSheet] = useState(null), [finder, setFinder] = useState(null), [routing, setRouting] = useState(false);
  const [changed, setChanged] = useState(null), [menu, setMenu] = useState(false), [alerts, setAlerts] = useState(false), [checking, setChecking] = useState(false), [comparing, setComparing] = useState(false);
  useEffect(() => { if (trip) fillLegs(id); }, [trip, online]);
  useEffect(() => { document.title = trip ? `${trip.name} · Waypost` : 'Waypost'; }, [trip?.name]);
  if (!trip) return <main class="home"><p>{s.loaded ? 'This trip is not here any more.' : 'Loading your trip…'}</p><a class="btn" href="#/">All trips</a></main>;
  // Route edits are compared with how things stood before, so new problems are shown straight away.
  const change = (label, fn, free) => {
    const after = clone(trip);
    fn(after);
    const stop = after.option === trip.option && lockBroken(trip, after, free);
    if (stop) { toast(stop); return; }
    const before = changed?.before || a;
    const undo = store.update(id, fn);
    if (!undo) return;
    clearToast();
    setChanged({ before, label, undos: [...(changed?.undos || []), undo] });
  };
  const fresh = changed ? newIssues(changed.before, a) : [];
  const undoOne = () => { changed.undos.at(-1)(); const undos = changed.undos.slice(0, -1); setChanged(undos.length ? { ...changed, undos, label: 'Last change undone' } : null); };
  const openIssue = (i) => { setAlerts(false); if (i.placeId) setSheet(i.placeId); else if (i.stayId || i.carId || i.stopId) go(`#/trip/${id}/stays`); else if (i.flightId) go(`#/trip/${id}/flights`); else if (i.date) { go(`#/trip/${id}/plan`); setTimeout(() => document.getElementById(`day-${i.date}`)?.scrollIntoView(), 60); } else setRouting(true); };
  const problems = a.issues.filter((i) => i.level !== 'info'), checks = a.issues.filter((i) => i.level === 'info');
  const recheck = async () => {
    setChecking(true);
    try {
      const mine = list(trip.places).filter((p) => p.osm && (!p.hours || p.hoursSource === 'OpenStreetMap'));
      if (!mine.length) { toast('No map listings to check.'); return; }
      const r = await refreshHours(mine.map((p) => p.osm));
      const gone = []; let n = 0;
      store.update(id, (t) => { for (const p of mine) { const x = r.get(p.osm), q = t.places[p.id]; if (!q) continue; if (!x?.found || x.closed) { gone.push(p.name); continue; } if ((x.hours || undefined) !== q.hours) n++; if (x.hours) Object.assign(q, { hours: x.hours, hoursSource: 'OpenStreetMap', hoursUrl: q.url, hoursChecked: today() }); else for (const k of ['hours', 'hoursSource', 'hoursUrl', 'hoursChecked']) delete q[k]; } });
      toast(`Checked ${mine.length}. ${n} changed.${gone.length ? ` No longer listed: ${gone.slice(0, 3).join(', ')}.` : ''}`);
    } catch (e) { toast(e.message); } finally { setChecking(false); }
  };
  const exportFile = () => { const u = URL.createObjectURL(new Blob([JSON.stringify(s.raw[id], null, 1)], { type: 'application/json' })); const l = Object.assign(document.createElement('a'), { href: u, download: `${trip.name.replace(/[^\w -]/g, '') || 'trip'}.json` }); l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); };
  return <div class={`trip tab-${tab}`}>
    <header class="top">
      <a class="icon-btn" href="#/" aria-label="All trips"><Icon n="back" /></a>
      <div class="title"><h1>{trip.name}</h1><span class="sub">{fmtRange(a.route.start, a.route.end)}{trip.people > 0 && `, ${trip.people} ${trip.people === 1 ? 'person' : 'people'}`}</span></div>
      <nav class="tabs" aria-label="Trip">{TABS.map(([k, l, ic]) => <a key={k} href={`#/trip/${id}/${k}`} aria-current={tab === k ? 'page' : undefined}><Icon n={ic} /><span>{l}</span></a>)}</nav>
      <Sync s={s} />
      <button class="icon-btn" aria-label="Trip options" onClick={() => setMenu(true)}><Icon n="more" /></button>
    </header>
    <RouteRibbon trip={trip} a={a} change={change} onEdit={() => setRouting(true)}><OptionSwitch trip={trip} change={change} onCompare={() => setComparing(true)} /></RouteRibbon>
    {changed ? <section class={`changed ${fresh.length ? 'has' : ''}`} role="status">
      <div><b>{changed.label}.</b> {fresh.length ? `${fresh.length} thing${fresh.length > 1 ? 's' : ''} to fix:` : 'Dates, hotels, plan and drive times are updated. Nothing clashes.'}
        {fresh.length > 0 && <ul>{fresh.slice(0, 6).map((i) => <li key={i.id}><button class="link" onClick={() => openIssue(i)}>{i.text}</button></li>)}{fresh.length > 6 && <li>and {fresh.length - 6} more</li>}</ul>}</div>
      <span class="btns"><button class="btn small" onClick={undoOne}>Undo</button><button class="btn small" onClick={() => setChanged(null)}>Keep</button></span>
    </section> : a.issues.length > 0 && <button class={`alertbar ${problems.length ? 'has' : ''}`} onClick={() => setAlerts(true)}>{[problems.length && `${problems.length} to fix`, checks.length && `${checks.length} to check`].filter(Boolean).join(', ')}</button>}
    <main class="content">
      {tab === 'flights' && <FlightsView trip={trip} tripId={id} a={a} />}
      {tab === 'stays' && <StaysView trip={trip} tripId={id} a={a} />}
      {tab === 'costs' && <CostsView trip={trip} tripId={id} a={a} />}
      {tab === 'map' && <MapView trip={trip} tripId={id} a={a} openPlace={setSheet} addPlace={setFinder} />}
      {tab === 'plan' && (a.route.stops.length ? <PlanView trip={trip} tripId={id} a={a} openPlace={setSheet} addPlace={setFinder} /> : <div class="page"><div class="empty"><p>Your day plan is built from your route.</p><button class="btn primary" onClick={() => setRouting(true)}>Add your first city</button></div></div>)}
    </main>
    {sheet && trip.places[sheet] && !finder && <PlaceSheet key={sheet} trip={trip} tripId={id} id={sheet} a={a} onClose={() => setSheet(null)} onSwap={(p) => setFinder({ swap: p })} />}
    {finder && <Finder trip={trip} tripId={id} a={a} {...finder} onClose={(done) => { setFinder(null); if (done) setSheet(null); }} />}
    {comparing && <CompareOptions raw={s.raw[id]} trip={trip} change={change} onClose={() => setComparing(false)} />}
    {routing && <RouteEditor raw={s.raw[id]} trip={trip} a={a} change={change} onClose={() => setRouting(false)} />}
    {alerts && <Dialog title="To fix and check" onClose={() => setAlerts(false)}>
      {[['To fix', problems], ['To check', checks]].map(([l, x]) => x.length > 0 && <section key={l}><h3>{l}</h3><ul class="issues">{x.map((i) => <li key={i.id}><button class={`msg ${i.level}`} onClick={() => openIssue(i)}>{i.text}</button></li>)}</ul></section>)}
      <div class="actions"><button class="btn" disabled={checking} onClick={recheck}>{checking ? 'Checking…' : 'Check opening hours again'}</button></div>
    </Dialog>}
    {menu && <Dialog title="Trip options" onClose={() => setMenu(false)}>
      <Form onSave={(v) => { store.update(id, (t) => { t.name = v.name; t.dayStart = v.dayStartTime || '09:00'; if (+v.people > 0) t.people = Math.min(99, Math.round(+v.people)); else delete t.people; }); setMenu(false); }}>
        <div class="grid2"><Field label="Trip name"><input name="name" required maxlength="80" defaultValue={trip.name} /></Field><Field label="Days start at"><input name="dayStartTime" type="time" defaultValue={trip.dayStart || '09:00'} /></Field><Field label="People" hint="Used when you search for rooms"><input name="people" type="number" min="1" max="99" defaultValue={trip.people} /></Field></div>
      </Form>
      <div class="menu">
        <button class="btn" disabled={checking} onClick={recheck}>{checking ? 'Checking…' : 'Check opening hours again'}</button>
        <button class="btn" onClick={() => { setMenu(false); setComparing(true); }}>Compare route options</button>
        <button class="btn" onClick={() => { const n = store.createTrip({ ...clone(s.raw[id]), name: `${trip.name} (copy)`, created: Date.now() }); setMenu(false); go(`#/trip/${n}`); toast('Copy made'); }}>Copy trip</button>
        <button class="btn" onClick={exportFile}>Save trip to a file</button>
        <button class="btn danger" onClick={() => { const u = store.deleteTrip(id); go('#/'); toast(`${trip.name} deleted`, u); }}>Delete trip</button>
      </div>
      <p class="hint">Hours last checked: {(() => { const d = list(trip.places).map((p) => p.hoursChecked).filter(Boolean).sort(); return d.length ? `${fmtDMY(d[0])} at the earliest` : 'not yet'; })()}</p>
    </Dialog>}
  </div>;
}
function App() {
  const s = useStore(), r = useHash();
  return <>{s.auth === 'loading' ? <main class="signin"><h1>Waypost</h1><p>Opening your trips…</p></main> : s.auth === 'signedout' ? <SignIn /> : r.id ? <Trip key={r.id} s={s} id={r.id} tab={r.tab} /> : <Home s={s} />}<Toasts /></>;
}
render(<App />, document.getElementById('app'));
store.init(window.WAYPOST_CONFIG).catch(() => store.set({ sync: 'error' }));
import('./core/holidays.js').then((m) => { setHolidayProvider(m.holidayLookup); store.set({ holidays: true }); });
if ('serviceWorker' in navigator) {
  // A new version installs in the background. Show it at once, but never while someone is filling in a form.
  const sw = navigator.serviceWorker, updating = !!sw.controller;
  let ready = false;
  const show = () => { if (ready && !document.querySelector('dialog[open], [role=dialog]') && !document.activeElement?.matches('input, select, textarea')) { ready = false; location.reload(); } };
  sw.addEventListener('controllerchange', () => { ready = updating; show(); });
  sw.register('./sw.js').then((reg) => document.addEventListener('visibilitychange', () => { show(); if (!document.hidden) reg.update().catch(() => {}); })).catch(() => {});
}
export { activeStops, uid };
