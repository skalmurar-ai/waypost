import { applyDiff, clone, diffTrip, invert } from './core/diff.js';
import { uid } from './core/route.js';
import { toStored, viewOf } from './core/options.js';
const subs = new Set();
let version = 0;
export const state = {
  mode: 'local',        // 'local' (this device only) | 'cloud'
  auth: 'ready',        // 'loading' | 'signedout' | 'ready'
  user: null,
  raw: {},              // trips as stored
  trips: {},            // the same trips with their chosen route option applied
  loaded: false,
  sync: 'device',       // device | connecting | synced | saving | offline | blocked | error
};
export const subscribe = (fn) => (subs.add(fn), () => subs.delete(fn));
export const getVersion = () => version;
export function set(patch) {
  if (patch.trips) patch = { ...patch, raw: patch.trips, trips: Object.fromEntries(Object.entries(patch.trips).map(([id, t]) => [id, viewOf(t)])) };
  Object.assign(state, patch); version++; subs.forEach((f) => f());
}

const PREFIX = 'waypost:trip:';
export const localTrips = () => {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k.startsWith(PREFIX)) try { out[k.slice(PREFIX.length)] = JSON.parse(localStorage.getItem(k)); } catch { /* skip damaged entry */ }
  }
  return out;
};
const local = {
  write(id, _changes, trip) { localStorage.setItem(PREFIX + id, JSON.stringify(trip)); },
  create(id, trip) { localStorage.setItem(PREFIX + id, JSON.stringify(trip)); },
  remove(id) { localStorage.removeItem(PREFIX + id); },
};
export const clearLocalTrips = () => Object.keys(localTrips()).forEach((id) => local.remove(id));
let backend = local;
let forget = null;

export async function init(config) {
  forget = config?.money ? async () => (await import('./moneylink.js')).disconnect(config.money) : null;
  if (config?.firebase) {
    set({ mode: 'cloud', auth: 'loading', sync: 'connecting' });
    const cloud = await import('./cloud.js');
    backend = cloud.start(config, { set, state });
  } else {
    set({ trips: localTrips(), loaded: true });
    addEventListener('storage', (e) => { if (!e.key || e.key.startsWith(PREFIX)) set({ trips: localTrips() }); });
  }
  navigator.storage?.persist?.().catch(() => {});
}
export const auth = {
  signIn: (e, p) => backend.signIn(e, p),
  reset: (e) => backend.reset(e),
  retry: () => backend.retry?.(),
  signOut: (force) => backend.signOut(force, forget),
};
function commit(id, changes, next) {
  backend.write(id, changes, next); // throws before state changes if the device is full
  set({ trips: { ...state.raw, [id]: next } });
}
/** Edit a trip through a draft. Returns an undo function, or null if nothing changed. */
export function update(id, fn) {
  const cur = state.trips[id];
  if (!cur) return null;
  const draft = clone(cur);
  fn(draft);
  const raw = state.raw[id];
  const changes = toStored(raw, diffTrip(cur, draft));
  if (!changes.length) return null;
  commit(id, changes, applyDiff(raw, changes));
  return () => {
    const now = state.raw[id];
    if (now) { const back = invert(changes); commit(id, back, applyDiff(now, back)); }
  };
}
export function createTrip(data) {
  const id = uid() + uid();
  const trip = clone({ dayStart: '09:00', stops: {}, flights: {}, stays: {}, cars: {}, places: {}, legs: {}, created: Date.now(), ...data });
  backend.create(id, trip);
  set({ trips: { ...state.raw, [id]: trip } });
  return id;
}
export function deleteTrip(id) {
  const old = state.raw[id];
  backend.remove(id);
  const { [id]: _, ...rest } = state.raw;
  set({ trips: rest });
  return () => { backend.create(id, old); set({ trips: { ...state.raw, [id]: old } }); };
}
