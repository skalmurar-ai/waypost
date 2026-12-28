// Prices and totals across two signed-in devices. Needs the Firebase emulator and dist-emu, like e2e.mjs.
import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { serve } from './serve.mjs'; import { SAMPLE, stub } from './fixtures.mjs';
const { chromium } = createRequire('/')('playwright');
const PROJECT = 'demo-waypost', email = `costs${Date.now()}@example.com`, pw = 'correct-horse';
await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
const s = await serve('dist-emu', 4192, { emulator: '127.0.0.1', firebase: { apiKey: 'x', authDomain: 'x', projectId: PROJECT, appId: 'x' } }), b = await chromium.launch(), U = 'http://127.0.0.1:4192/trips/';
const ok = (m) => console.log('ok  ', m);
const device = async (o) => { const c = await b.newContext(o); await stub(c); const p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); process.exitCode = 1; });
  await p.goto(U); await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill(pw); await p.getByRole('button', { name: 'Sign in' }).click(); await p.getByText('No trips yet').waitFor(); return { c, p }; };
const TRIP = structuredClone(SAMPLE); TRIP.people = 4; TRIP.flights.f.locked = true; TRIP.stays.z = { name: 'Idea One', stopId: 'c', from: 0, nights: null, idea: true, cost: 999 };
const total = (p, t) => p.locator('.big', { hasText: t }).waitFor({ timeout: 40000 });
const price = async (p, name, amount, cur) => { await p.getByRole('button', { name: new RegExp(`price (for|of) ${name}$`) }).click(); const d = p.locator('dialog'); await d.getByLabel('Amount paid').fill(amount); if (cur) await d.getByLabel('Currency').selectOption(cur); await d.getByRole('button', { name: 'Save' }).click(); };
try {
  const [{ p }, { p: q, c: qc }] = await Promise.all([device({ viewport: { width: 1300, height: 1200 } }), device({ viewport: { width: 390, height: 844 } })]);
  await p.locator('input[type=file]').setInputFiles({ name: 't.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(TRIP)) }); await p.locator('.station').first().waitFor(); await q.getByText('Sample trip').click();
  for (const x of [p, q]) await x.getByRole('link', { name: 'Costs' }).click();
  await p.getByText('2 hotels have no price yet').waitFor(); assert.equal(await p.getByText('Idea One').count(), 0); await price(p, 'Test Hotel', '1.234,50'); await total(p, '€1,234.50'); await total(q, '€1,234.50'); ok('hotel price adds to the total on both devices; ideas do not count');
  await p.getByRole('button', { name: /price for Test Guesthouse/ }).click(); await p.locator('dialog').getByLabel('Amount paid').fill('lots'); await p.locator('dialog').getByRole('button', { name: 'Save' }).click(); await p.getByText('type only the number').waitFor(); await p.locator('dialog').getByRole('button', { name: 'Cancel' }).click(); ok('a price that is not a number is refused');
  await price(p, 'TK1025', '400', 'AED'); await total(p, /€1,234.50 \+ AED.400/); await p.getByLabel('1 EUR in AED').fill('4'); await p.getByLabel('1 EUR in AED').press('Tab'); await total(p, '€1,334.50'); await total(q, '€1,334.50'); await p.getByText('€333.63 each, split between 4').waitFor(); ok('locked flight can have a price; other currency converts once a rate is typed');
  await q.waitForTimeout(500); await qc.setOffline(true); await q.getByRole('button', { name: 'Add spending' }).click(); const d = q.locator('dialog'); await d.getByLabel('What was it for?').fill('Lunch'); await d.getByLabel('Amount paid').fill('20'); await d.getByRole('button', { name: 'Save' }).click(); await total(q, '€1,354.50');
  await price(p, 'Test Guesthouse', '100'); await total(p, '€1,434.50'); await qc.setOffline(false); await total(q, '€1,454.50'); await total(p, '€1,454.50'); ok('spending added offline joins a price added elsewhere');
  await p.getByRole('button', { name: 'Edit price of Lunch' }).click(); await p.locator('dialog').getByRole('button', { name: 'Remove' }).click(); await total(p, '€1,434.50'); await p.getByRole('button', { name: 'Undo' }).click(); await total(p, '€1,454.50'); ok('spending can be removed and brought back');
  await p.getByLabel('Show the total in').selectOption('AED'); await total(p, /5,818/); await p.getByLabel('Show the total in').selectOption('EUR'); await total(p, '€1,454.50'); ok('total switches currency and back without changing any price');
  await p.getByRole('link', { name: 'Stays and car' }).click(); await p.locator('.card', { hasText: 'Test Hotel' }).getByText('€1,234.50').waitFor();
  await p.getByRole('button', { name: 'Add hotel in Gammaport' }).click(); assert.equal(await p.locator('dialog').getByLabel('City').inputValue(), 'c'); await p.getByLabel('Hotel name').fill('New Place'); await p.getByLabel('Amount paid').fill('50'); await p.locator('dialog').getByRole('button', { name: 'Save' }).click(); await p.locator('.card', { hasText: 'New Place' }).getByText('€50').waitFor(); await p.getByRole('link', { name: 'Costs' }).click(); await total(p, '€1,504.50'); ok('a hotel is added to the right city with its price in one go');
  console.log('ALL PASSED');
} catch (e) { console.log('FAIL', e.message.slice(0, 1200)); for (const [i, c] of b.contexts().entries()) await c.pages()[0]?.screenshot({ path: `test/shots/costs-fail${i}.png` }); process.exitCode = 1; }
await b.close(); s.close();
