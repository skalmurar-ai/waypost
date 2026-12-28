// What the sync message says on two signed-in devices. Needs the Firebase emulator and dist-emu, like e2e.mjs.
import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { serve } from './serve.mjs'; import { SAMPLE, stub } from './fixtures.mjs';
const { chromium } = createRequire('/')('playwright');
const PROJECT = 'demo-waypost', email = `sync${Date.now()}@example.com`, pw = 'correct-horse';
await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
const s = await serve('dist-emu', 4193, { emulator: '127.0.0.1', firebase: { apiKey: 'x', authDomain: 'x', projectId: PROJECT, appId: 'x' } }), b = await chromium.launch(), U = 'http://127.0.0.1:4193/trips/';
const ok = (m) => console.log('ok  ', m);
const device = async (o) => { const c = await b.newContext(o); await stub(c); const p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); process.exitCode = 1; });
  await p.goto(U); await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill(pw); await p.getByRole('button', { name: 'Sign in' }).click(); await p.getByText('No trips yet').waitFor(); return { c, p }; };
const says = (p, t, ms = 30000) => p.locator('.sync', { hasText: t }).first().waitFor({ timeout: ms });
const signIn = async (c) => { const p = await c.newPage(); p.setDefaultTimeout(6000); await p.goto(U); await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill(pw); await p.getByRole('button', { name: 'Sign in' }).click(); return p; };
try {
  await Promise.all([
    (async () => { const c = await b.newContext(); await c.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false })); const p = await signIn(c); await says(p, 'Synced', 8000); await p.evaluate(() => dispatchEvent(new Event('offline'))); await p.waitForTimeout(2000); await says(p, 'Synced', 100); await p.reload(); await says(p, 'Synced', 8000); ok('says Synced when the browser wrongly claims to be offline'); })(),
    (async () => { const c = await b.newContext(); await c.route(/Listen\/channel/, (r) => r.abort('blockedbyclient')); const p = await signIn(c); await says(p, 'Connecting', 4000); await says(p, 'Sync is blocked on this device'); assert.equal(await p.getByText('Offline').count(), 0); ok('a blocker is named as the reason, not “offline”');
      await p.getByRole('button', { name: 'Sync is blocked' }).click(); await p.getByText(/ad blocker, a VPN/).waitFor(); await c.unroute(/Listen\/channel/); await p.getByRole('button', { name: 'Try again' }).click(); await says(p, 'Synced'); ok('Try again reconnects once the blocker is off'); })(),
    (async () => { const { c, p } = await device(); await says(p, 'Synced'); await c.setOffline(true); await says(p, 'Offline', 6000); await c.setOffline(false); await says(p, 'Synced'); ok('really offline says so, and recovers by itself'); })(),
    (async () => { const c = await b.newContext(); let block = true; await c.route(/Listen\/channel/, (r) => (block ? r.abort() : r.continue())); const p = await signIn(c); await says(p, 'Sync is blocked'); block = false; await says(p, 'Synced', 45000); ok('recovers from a stuck connection without being touched'); })(),
  ]);
  console.log('ALL PASSED');
} catch (e) { console.log('FAIL', e.message.slice(0, 900)); process.exitCode = 1; }
await b.close(); s.close();
