import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { clearIndexedDbPersistence, collection, connectFirestoreEmulator, deleteDoc, deleteField, doc, FieldPath, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, setDoc, terminate, updateDoc, waitForPendingWrites } from 'firebase/firestore';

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
  const badge = () => set({ sync: !navigator.onLine ? 'offline' : pending ? 'saving' : cached ? 'offline' : 'synced' });
  addEventListener('online', badge);
  addEventListener('offline', badge);

  onAuthStateChanged(auth, (u) => {
    stop?.();
    user = u;
    if (!u) { set({ auth: 'signedout', user: null, trips: {}, loaded: false }); return; }
    set({ auth: 'ready', user: { email: u.email } });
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
    signIn: (e, p) => signInWithEmailAndPassword(auth, e.trim(), p),
    reset: (e) => sendPasswordResetEmail(auth, e.trim()),
    async signOut(force) {
      if (!force) {
        const done = await Promise.race([waitForPendingWrites(db).then(() => true), new Promise((r) => setTimeout(() => r(false), 2500))]);
        if (!done) return false;
      }
      stop?.();
      await signOut(auth);
      // Leave nothing private behind on a shared computer.
      await terminate(db);
      await clearIndexedDbPersistence(db).catch(() => {});
      location.reload();
      return true;
    },
  };
}
