import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { clearIndexedDbPersistence, collection, connectFirestoreEmulator, deleteDoc, deleteField, disableNetwork, doc, enableNetwork, FieldPath, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, setDoc, terminate, updateDoc, waitForPendingWrites } from 'firebase/firestore';

export function start(config, { set, state }) {
  const app = initializeApp(config.firebase);
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  // Trips are kept on the device, so they open and can be edited with no internet.
  const db = initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  if (config.emulator) {
    connectAuthEmulator(auth, `http://${config.emulator}:9099`, { disableWarnings: true });
    connectFirestoreEmulator(db, config.emulator, 8080);
  }
  let stop = null, user = null, pending = false, cached = true;
  // The browser's own online flag can be wrong (a VPN is enough), so what the server does always wins:
  // “synced” means it answered, and “offline” is only said once a real request has failed.
  let why = 'connecting', timer = 0, checking = null, tries = 0;
  const waiting = () => cached || pending;
  const badge = () => {
    if (!user) return;
    if (!waiting()) { why = 'connecting'; tries = 0; clearTimeout(timer); timer = 0; set({ sync: 'synced' }); return; }
    set({ sync: why === 'connecting' && !cached ? 'saving' : why });
    timer ||= setTimeout(() => { timer = 0; check(); }, why === 'connecting' ? 5000 : 20000);
  };
  const base = config.emulator ? `http://${config.emulator}:8080` : 'https://firestore.googleapis.com';
  const probe = async () => {
    const stopAt = new AbortController(), t = setTimeout(() => stopAt.abort(), 9000);
    try {
      const token = await Promise.race([user.getIdToken(), new Promise((_, no) => setTimeout(no, 8000))]);
      const r = await fetch(`${base}/v1/projects/${config.firebase.projectId}/databases/(default)/documents/users/${user.uid}/trips?pageSize=1&mask.fieldPaths=name`, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store', signal: stopAt.signal });
      return r.ok ? 'blocked' : r.status === 401 || r.status === 403 ? 'error' : 'offline';
    } catch (e) { return /token|disabled|not-found|expired/.test(e?.code || '') ? 'error' : 'offline'; } finally { clearTimeout(t); }
  };
  // Finds out what is wrong and starts the live connection again. The server answering while live sync does not
  // is first treated as a hiccup; only after a restart has not helped is it reported as blocked.
  const check = (lost) => checking ||= (async () => {
    if (!user || (!waiting() && lost !== true)) return;
    const found = await probe();
    if (lost === true && found === 'offline') cached = true;
    if (!user || !waiting()) return;
    if (found !== 'offline') { await disableNetwork(db).catch(() => {}); await enableNetwork(db).catch(() => {}); }
    if (found === 'blocked') { why = tries++ ? 'blocked' : 'connecting'; } else { why = found; tries = 0; }
  })().finally(() => { checking = null; clearTimeout(timer); timer = 0; badge(); });
  addEventListener('online', () => check());
  addEventListener('offline', () => check(true));
  addEventListener('visibilitychange', () => { if (!document.hidden) check(); });

  onAuthStateChanged(auth, (u) => {
    stop?.();
    user = u;
    if (!u) { clearTimeout(timer); timer = 0; set({ auth: 'signedout', user: null, trips: {}, loaded: false }); return; }
    pending = false; cached = true; why = 'connecting'; tries = 0;
    set({ auth: 'ready', user: { email: u.email } });
    badge();
    stop = onSnapshot(collection(db, 'users', u.uid, 'trips'), { includeMetadataChanges: true }, (snap) => {
      pending = snap.metadata.hasPendingWrites; cached = snap.metadata.fromCache;
      if (snap.docChanges().length || !state.loaded) set({ trips: Object.fromEntries(snap.docs.map((d) => [d.id, d.data()])), loaded: true });
      badge();
    }, () => set({ sync: 'error', loaded: true }));
  });
  const ref = (id) => doc(db, 'users', user.uid, 'trips', id);
  // Promises only settle once the server answers, so they are never awaited: writes queue offline.
  const watch = (p) => p.catch(() => set({ sync: 'error' }));
  return {
    write(id, changes) {
      const args = changes.flatMap(({ path, value }) => [new FieldPath(...path), value === undefined ? deleteField() : value]);
      watch(updateDoc(ref(id), ...args));
    },
    create(id, trip) { watch(setDoc(ref(id), trip)); },
    remove(id) { watch(deleteDoc(ref(id))); },
    retry: () => check(),
    signIn: (e, p) => signInWithEmailAndPassword(auth, e.trim(), p),
    reset: (e) => sendPasswordResetEmail(auth, e.trim()),
    async signOut(force, before) {
      if (!force) {
        const done = await Promise.race([waitForPendingWrites(db).then(() => true), new Promise((r) => setTimeout(() => r(false), 2500))]);
        if (!done) return false;
      }
      stop?.();
      await before?.().catch(() => {});
      await signOut(auth);
      // Leave nothing private behind on a shared computer.
      await terminate(db);
      await clearIndexedDbPersistence(db).catch(() => {});
      location.reload();
      return true;
    },
  };
}
