// Route options across two signed-in devices. Needs the Firebase emulator and dist-emu, like e2e.mjs.
import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { serve } from './serve.mjs'; import { SAMPLE, stub } from './fixtures.mjs';
const { chromium } = createRequire('/')('playwright');
const PROJECT = 'demo-waypost', email = `options${Date.now()}@example.com`, pw = 'correct-horse';
await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
const s = await serve('dist-emu', 4191, { emulator: '127.0.0.1', firebase: { apiKey: 'x', authDomain: 'x', projectId: PROJECT, appId: 'x' } }), b = await chromium.launch(), U = 'http://127.0.0.1:4191/trips/';
const ok = (m) => console.log('ok  ', m);
const device = async (o) => { const c = await b.newContext(o); await stub(c); const p = await c.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); process.exitCode = 1; });
  await p.goto(U); await p.getByLabel('Email').fill(email); await p.getByLabel('Password').fill(pw); await p.getByRole('button', { name: 'Sign in' }).click(); await p.getByText('No trips yet').waitFor(); return { c, p }; };
const nights = (p, city, n) => p.locator('.station', { hasText: city }).getByText(n).waitFor({ timeout: 40000 });
const TRIP = JSON.parse(JSON.stringify(SAMPLE)); TRIP.stops.a.locked = true; TRIP.flights.f.locked = true; TRIP.people = 4; TRIP.stays = { x: { name: 'Idea One', stopId: 'b', from: 0, nights: null, idea: true }, y: { name: 'Idea Two', stopId: 'b', from: 0, nights: null, idea: true, parking: 'yes', parkingUrl: 'https://example.com/parking', parkingChecked: '2026-12-25' } };
try {
  const [{ p }, { p: q, c: qc }] = await Promise.all([device({ viewport: { width: 1300, height: 1200 } }), device({ viewport: { width: 390, height: 844 } })]);
  await p.locator('input[type=file]').setInputFiles({ name: 't.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(TRIP)) });
  await p.locator('.station').first().waitFor(); await q.getByText('Sample trip').click(); await q.locator('.station').first().waitFor(); ok('trip file opens and reaches the other device');
  assert.equal(await p.getByRole('button', { name: 'One night more in Alphaville' }).count(), 0); await p.getByRole('button', { name: 'Edit route' }).click(); await p.getByLabel('Trip starts').fill('2027-05-04'); await p.getByText(/Alphaville is locked to 3–6 May/).waitFor(); await p.getByRole('button', { name: 'Done' }).click(); ok('locked city refuses changes that would move it');
  await p.getByRole('link', { name: 'Flights' }).click(); await p.getByRole('button', { name: 'Edit flight TK1025' }).click(); await p.getByText('This flight is locked').waitFor(); await p.getByRole('button', { name: 'Keep it locked' }).click(); ok('locked flight cannot be edited by mistake');
  await p.getByRole('button', { name: 'Trip options' }).click(); await p.getByRole('button', { name: 'Compare route options' }).click(); await p.getByRole('button', { name: 'Save a new option' }).click(); await p.locator('.cmp-h', { hasText: 'Option B' }).waitFor(); await p.locator('dialog').getByRole('button', { name: 'Close' }).click();
  await p.getByRole('button', { name: 'One night more in Betatown' }).click(); await p.getByRole('button', { name: 'One night less in Gammaport' }).click(); await nights(p, 'Betatown', '3 nights'); await nights(q, 'Betatown', '3 nights'); ok('second option made and changed, seen on both devices');
  await q.getByRole('button', { name: 'Compare' }).click(); const row = await q.locator('.cmp-row', { hasText: 'Hotel nights' }).innerText(); assert.match(row, /Betatown 2[\s\S]*6–8 May[\s\S]*Betatown 3[\s\S]*6–9 May/); await q.getByRole('button', { name: 'Use A' }).click(); await nights(q, 'Betatown', '2 nights'); await nights(p, 'Betatown', '2 nights'); ok('compare shows both side by side, one tap switches everywhere');
  await p.getByRole('button', { name: 'Undo' }).click(); await p.getByRole('button', { name: 'Undo' }).click(); await nights(p, 'Betatown', '2 nights'); await p.getByRole('button', { name: 'Option B' }).click(); await nights(p, 'Betatown', '2 nights'); ok('undo goes back into the option it came from');
  await p.getByRole('button', { name: 'One night more in Betatown' }).click(); await nights(q, 'Betatown', '3 nights'); await p.getByRole('button', { name: 'Option A', exact: true }).click(); await nights(q, 'Betatown', '2 nights');
  // q edits A with no internet while p switches to B
  await q.waitForTimeout(500); await qc.setOffline(true); await q.getByRole('button', { name: 'One night more in Gammaport' }).click(); await nights(q, 'Gammaport', '4 nights');
  await p.getByRole('button', { name: 'Option B', exact: true }).click(); await p.locator('.sync.synced').waitFor(); await qc.setOffline(false); await q.getByRole('button', { name: 'Option B', exact: true, pressed: true }).waitFor({ timeout: 40000 });
  await nights(p, 'Gammaport', '3 nights'); await p.getByRole('button', { name: 'Option A', exact: true }).click(); await nights(p, 'Gammaport', '4 nights'); await nights(p, 'Betatown', '2 nights'); ok('offline edit to A stayed in A after a switch elsewhere');
  await p.getByRole('link', { name: 'Stays and car' }).click(); await p.getByText('Idea, not booked').nth(1).waitFor(); assert.equal(await p.getByText('Idea, not booked').count(), 2); await p.getByText('Parking: unconfirmed').waitFor(); await p.getByText('Parking: yes').waitFor();
  const href = await p.getByRole('link', { name: 'See rooms and prices for 6–8 May' }).getAttribute('href'); assert.match(href, /checkin=2027-05-06&checkout=2027-05-08&group_adults=4/);
  await p.locator('.card', { hasText: 'Idea Two' }).getByRole('button', { name: 'I booked this one' }).click(); await p.locator('.card', { hasText: 'Idea Two' }).getByText('Booked for these dates').waitFor(); ok('hotel ideas, parking and room search for the right dates');
  await p.getByRole('button', { name: 'Option B', exact: true }).click(); await p.locator('.changed').getByText(/Idea Two is booked for 6–8 May, but your route now needs 6–9 May/).waitFor(); ok('switching warns when a booked hotel no longer matches');
  console.log('ALL PASSED');
} catch (e) { console.log('FAIL', e.message.slice(0, 1200)); process.exitCode = 1; }
await b.close(); s.close();
