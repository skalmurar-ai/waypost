// A read-only link to Money Tracker, a separate app of the same owner. The person signs in with that app's login;
// the password goes straight to its own sign-in service and is never stored here. Only trip spending is ever asked for.
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';

let auth = null;
function open(config) {
  if (auth) return auth;
  auth = initializeAuth(initializeApp(config.firebase, 'money'), { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  if (config.emulator) connectAuthEmulator(auth, config.emulator.auth, { disableWarnings: true });
  return auth;
}
export async function connected(config) { const a = open(config); await a.authStateReady(); return !!a.currentUser; }
export async function connect(config, email, password) {
  try { await signInWithEmailAndPassword(open(config), email.trim(), password); } catch (e) {
    throw new Error(/invalid-credential|wrong-password|user-not-found|invalid-email|user-disabled/.test(e.code) ? 'That email and password do not match your Money Tracker login.'
      : /too-many/.test(e.code) ? 'Too many tries. Wait a few minutes, then try again.' : 'Could not reach Money Tracker. Check your internet and try again.');
  }
}
export async function disconnect(config) { const a = open(config); await a.authStateReady(); if (a.currentUser) await signOut(a); }

const value = (v) => ('integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? Number(v.doubleValue) : 'stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : null);
const read = (d) => ({ ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, value(v)])), id: d.name.split('/').at(-1) });
async function ask(config, collection, fields, filters) {
  const user = open(config).currentUser, stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
  const lost = () => Object.assign(new Error('Money Tracker wants you to sign in again.'), { signin: true });
  if (!user) throw lost();
  try {
    const token = await user.getIdToken();
    const url = `${config.emulator?.store || 'https://firestore.googleapis.com'}/v1/projects/${config.firebase.projectId}/databases/(default)/documents/users/${user.uid}:runQuery`;
    const where = filters && { compositeFilter: { op: 'AND', filters: Object.entries(filters).map(([f, v]) => ({ fieldFilter: { field: { fieldPath: f }, op: 'EQUAL', value: { stringValue: v } } })) } };
    const r = await fetch(url, { method: 'POST', cache: 'no-store', signal: stop.signal, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: collection }], select: { fields: fields.map((fieldPath) => ({ fieldPath })) }, ...(where && { where }) } }) });
    if (r.status === 401 || r.status === 403) throw lost();
    const rows = r.ok ? await r.json() : null;
    // A half answer must never look like a short list.
    if (!Array.isArray(rows) || rows.some((x) => x.error)) throw new Error('Money Tracker did not answer. Try again shortly.');
    return rows.filter((x) => x.document).map((x) => read(x.document));
  } catch (e) {
    if (e.signin) throw e;
    if (/token-expired|user-disabled|user-not-found|invalid-user-token/.test(e.code || '')) throw lost();
    throw new Error(/^Money Tracker/.test(e.message) ? e.message : 'Could not reach Money Tracker. Check your internet and try again.');
  } finally { clearTimeout(t); }
}
export const readTrips = (config) => ask(config, 'trips', ['name', 'start', 'end', 'currency', 'rate', 'closed']);
export const readSpending = (config, tripId) => ask(config, 'tx', ['type', 'tripId', 'cat', 'amount', 'cur', 'orig', 'date', 'note', 'created'], { type: 'tripcost', tripId });
