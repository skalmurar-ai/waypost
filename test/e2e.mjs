// Drives the real app against the Firebase emulator (auth 9099, firestore 8080). See README.
import { createRequire } from 'node:module'; import assert from 'node:assert/strict'; import { serve } from './serve.mjs'; import { SAMPLE, stub } from './fixtures.mjs';
const { chromium } = createRequire('/')('playwright');
const PROJECT = 'demo-waypost', A = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1', F = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const post = (u, b, h = {}) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
const mk = async (email) => (await post(`${A}/accounts:signUp?key=x`, { email, password: 'correct-horse', returnSecureToken: true })).json();
await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
const me = await mk('owner@example.com'), other = await mk('stranger@example.com');
const s = await serve('dist-emu', 4190, { emulator: '127.0.0.1', firebase: { apiKey: 'x', authDomain: 'x', projectId: PROJECT, appId: 'x' } });
const URL0 = 'http://127.0.0.1:4190/trips/';
const b = await chromium.launch();
const ok = (m) => console.log('ok  ', m);
const device = async (opt = {}) => { const c = await b.newContext({ viewport: { width: 1300, height: 1500 }, ...opt }); const log = await stub(c); const p = await c.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); process.exitCode = 1; }); p.on('console', (m) => /Content Security|Refused/.test(m.text()) && !m.text().includes('cleardot.gif') && (console.log('CSP', m.text()), process.exitCode = 1)); return { c, p, log }; };
const login = async (p, pw = 'correct-horse') => { await p.goto(URL0); await p.getByLabel('Email').fill('owner@example.com'); await p.getByLabel('Password').fill(pw); await p.getByRole('button', { name: 'Sign in' }).click(); };
const count = async (l, n) => { for (let i = 0; i < 40 && (await l.count()) !== n; i++) await new Promise((r) => setTimeout(r, 50)); assert.equal(await l.count(), n); };
const synced = (p) => p.locator('.sync.synced').waitFor();
try {
  const d1 = await device(), d2 = await device({ viewport: { width: 390, height: 844 } }), p = d1.p, q = d2.p;
  await login(p, 'wrong-password'); await p.getByText('do not match').waitFor(); ok('wrong password refused');
  await login(p); await p.getByText('No trips yet').waitFor(); await login(q); await q.getByText('No trips yet').waitFor(); ok('sign in on two devices');

  await p.getByRole('button', { name: 'New trip' }).click(); await p.getByPlaceholder('City name').fill('alpha'); await p.getByRole('button', { name: 'Search' }).click(); await p.getByRole('button', { name: 'Add', exact: true }).click();
  await p.getByLabel('Trip name').fill('Spring'); await p.getByLabel('First day').fill('2027-05-03'); await p.getByRole('button', { name: 'Create trip' }).click();
  await p.locator('.station').getByText('Alphaville').waitFor(); await q.getByText('Spring').click(); await q.locator('.station').getByText('Alphaville').waitFor(); ok('new trip appears on the other device');

  await p.getByRole('button', { name: 'Edit route' }).click(); await p.getByPlaceholder('City name').fill('beta'); await p.getByRole('button', { name: 'Search' }).click(); await p.getByRole('button', { name: 'Add', exact: true }).click(); await p.getByRole('button', { name: 'Done' }).click();
  await p.locator('.hop').getByText('2 h 10 min').waitFor(); await q.locator('.hop').getByText('2 h 10 min').waitFor(); ok('second city, real drive time fetched and synced');
  await p.getByRole('button', { name: 'Keep' }).click();

  await p.getByRole('link', { name: 'Map' }).click(); await p.locator('.fabs').getByRole('button', { name: 'Add place' }).click(); await p.getByRole('button', { name: 'Search' }).click(); await p.locator('dialog .results').getByText('Test Grill', { exact: true }).waitFor();
  await count(p.locator('dialog .results > li'), 3); await count(p.locator('dialog').getByText(/Bar|Lounge/), 0); await p.getByText('2 left out').waitFor(); ok('places with alcohol are left out of results');
  await count(p.locator('dialog .halal strong', { hasText: 'Unconfirmed' }), 3); ok('map-tagged halal shows as unconfirmed, with source and date');
  await p.locator('dialog .results li', { hasText: 'Test Grill' }).getByRole('button', { name: 'Add' }).click(); await p.locator('dialog .results li', { hasText: 'Test Kebab' }).getByRole('button', { name: 'Add' }).click();
  await p.locator('dialog').getByLabel('Type').selectOption('museum'); await p.locator('dialog').getByLabel('Add to').selectOption('2027-05-05'); await p.getByRole('button', { name: 'Search' }).click(); await p.locator('dialog .results li', { hasText: 'Test Museum' }).getByRole('button', { name: 'Add' }).click();
  await p.locator('dialog').getByRole('button', { name: 'Close' }).click(); await q.getByRole('button', { name: /Test Museum/ }).waitFor(); ok('added places sync');

  await d1.c.route(/\/api\/interpreter/, (r) => r.abort()); await p.locator('.fabs').getByRole('button', { name: 'Add place' }).click(); await p.getByRole('button', { name: 'Search' }).click(); await p.getByText('no halal information').waitFor({ timeout: 15000 }); await count(p.locator('dialog .results > li'), 1); assert.match(await p.locator('dialog .results').innerText(), /Test Diner[\s\S]*Unconfirmed[\s\S]*No halal source found/); await p.locator('dialog').getByRole('button', { name: 'Close' }).click(); ok('backup search when the nearby service is down, clearly unconfirmed');
  await p.getByRole('button', { name: 'Halal restaurants' }).click(); await count(p.locator('.maplist li'), 2); await count(p.locator('.pin'), 2);
  await p.locator('.filters').getByRole('button', { name: 'Betatown' }).click(); await p.getByText('No places match').waitFor(); await p.getByRole('button', { name: 'All cities' }).click(); await p.getByRole('button', { name: 'Everything' }).click(); ok('map filters by city and type');
  await p.locator('.maplist').getByRole('button', { name: /^Test Grill/ }).click(); assert.match(await p.locator('dialog').getByRole('link', { name: 'Directions' }).getAttribute('href'), /google\.com\/maps\/dir\/\?api=1&destination=43\.8583/); ok('Directions opens Google Maps');
  await p.locator('dialog').getByLabel(/Move to day/).selectOption('2027-05-04'); await p.getByRole('button', { name: 'Swap' }).click(); await p.locator('dialog li', { hasText: 'Test Kebab' }).first().getByRole('button', { name: 'Swap in' }).click();
  await p.getByRole('link', { name: 'Plan', exact: true }).click(); await p.locator('#day-2027-05-04').getByText('Test Kebab House').waitFor(); await p.locator('.trays').getByText('Test Grill').waitFor(); ok('swap puts the new place in the same slot');

  // drag between days
  const from = p.locator('#day-2027-05-04 .grip').first(), to = p.locator('#day-2027-05-06 .drop'); const A1 = await from.boundingBox(), B1 = await to.boundingBox();
  await p.mouse.move(A1.x + 10, A1.y + 20); await p.mouse.down(); await p.mouse.move(A1.x + 20, A1.y + 60, { steps: 5 }); await p.mouse.move(B1.x + 60, B1.y + 15, { steps: 15 }); await p.waitForTimeout(250); await p.mouse.up();
  await p.locator('#day-2027-05-06').getByText('Test Kebab House').waitFor(); await q.locator('#day-2027-05-06').getByText('Test Kebab House').waitFor(); await count(p.locator('#day-2027-05-04 .drop li'), 0); ok('drag a place to another day');

  // hotel with automatic dates + booking reference refusal
  await p.getByRole('link', { name: 'Stays and car' }).click(); await p.getByRole('button', { name: 'Add hotel in Alphaville' }).click(); await p.getByLabel('Hotel name').fill('Test Hotel'); await p.getByRole('button', { name: 'Find on map' }).click(); await p.getByRole('button', { name: 'Use this' }).click(); await p.getByText('Map position set').waitFor();
  await p.getByLabel('Notes').fill('Booking ref X7K2PQ'); await p.getByRole('button', { name: 'Save' }).click(); await p.getByText('looks like a booking reference').waitFor(); await p.getByLabel('Notes').fill('Sea view'); await p.getByRole('button', { name: 'Save' }).click(); await p.getByRole('button', { name: 'Mark these dates as booked' }).click(); ok('booking reference refused, hotel saved');
  await p.getByRole('link', { name: 'Flights' }).click(); await p.getByRole('button', { name: 'Add flight' }).click(); await p.getByLabel('Flight number').fill('tk 1026'); await p.getByLabel('Departure date').fill('2027-05-08'); await p.getByLabel('Departure time').fill('18:00'); await p.getByLabel('Arrival time').fill('21:00'); await p.getByRole('button', { name: 'Save' }).click(); await p.getByText('TK1026').waitFor(); ok('flight added');

  // switch the route: museum (Wed) lands on nothing, hotel and flight clash
  await p.getByRole('button', { name: 'One night less in Alphaville' }).click(); await p.getByText('Alphaville: 2 nights.').waitFor(); const txt = await p.locator('.changed').innerText();
  assert.match(txt, /Test Hotel is booked for 3–6 May, but your route now needs 3–5 May/); assert.match(txt, /TK1026/); assert.match(txt, /Test Kebab House no longer fits/); ok('shorter stay: hotel, flight and place warnings');
  await p.getByRole('button', { name: 'Undo' }).click(); await p.locator('.station', { hasText: 'Alphaville' }).getByText('3 nights').waitFor();
  await p.getByRole('button', { name: 'Edit route' }).click(); await p.getByRole('button', { name: 'Move Betatown earlier' }).click(); await p.getByRole('button', { name: 'Done' }).click();
  await p.locator('.station').first().getByText('Betatown').waitFor(); await p.getByText(/Test Hotel is booked for 3–6 May, but your route now needs 5–8 May/).waitFor(); await q.locator('.station').first().getByText('Betatown').waitFor(); ok('reorder cities moves hotel dates and plan everywhere');
  await p.getByRole('button', { name: 'Undo' }).click(); await p.getByRole('button', { name: 'Edit route' }).click(); await p.getByRole('button', { name: 'Move Alphaville later' }).click(); await p.getByLabel('Trip starts').fill('2027-05-08'); await p.getByRole('button', { name: 'Move the whole trip' }).click(); await p.getByRole('button', { name: 'Done' }).click();
  // Alphaville now 10-13 May: museum on Wed 12 stays open; move start so it falls on Monday
  await p.getByRole('button', { name: 'Edit route' }).click(); await p.getByLabel('Trip starts').fill('2027-05-06'); await p.getByRole('button', { name: 'Move the whole trip' }).click(); await p.getByRole('button', { name: 'Done' }).click(); await p.locator('.changed').getByText(/Test Museum is closed on Mon 10 May/).waitFor(); ok('warns when a place is closed on its new day');
  await synced(p);

  // offline: reload with no network, edit, come back
  await q.evaluate(() => navigator.serviceWorker.ready); await q.waitForTimeout(800); await d2.c.setOffline(true); await q.reload(); await q.getByText('Spring').first().waitFor(); await q.locator('.station').first().waitFor(); ok('app and trip open with no internet');
  await q.getByRole('link', { name: 'Map', exact: true }).click(); await q.getByText('background map needs internet').waitFor(); await q.getByRole('button', { name: 'One night more in Betatown' }).click(); await q.locator('.station', { hasText: 'Betatown' }).getByText('3 nights').waitFor(); await count(p.locator('.station', { hasText: 'Betatown' }).getByText('3 nights'), 0);
  await p.getByRole('button', { name: 'One night more in Alphaville' }).click(); // different field, edited meanwhile
  await d2.c.setOffline(false); await p.locator('.station', { hasText: 'Betatown' }).getByText('3 nights').waitFor({ timeout: 40000 }); await q.locator('.station', { hasText: 'Alphaville' }).getByText('4 nights').waitFor({ timeout: 40000 }); ok('offline edits merge with edits made elsewhere');

  // privacy
  const path = `${F}/users/${me.localId}/trips`; assert.equal((await fetch(path)).status, 403); assert.equal((await fetch(path, { headers: { authorization: `Bearer ${other.idToken}` } })).status, 403); const mine = await fetch(path, { headers: { authorization: `Bearer ${me.idToken}` } }); assert.equal(mine.status, 200); assert.ok(!(await mine.text()).includes('X7K2PQ')); ok('strangers and signed-out visitors cannot read trips; no booking reference stored');
  await synced(p); await p.goto(URL0); await p.getByRole('button', { name: 'Sign out' }).click(); await p.getByText('Sign in to see your trips').waitFor(); ok('sign out');
  console.log('ALL PASSED');
} catch (e) { console.log('FAILED', e.message.slice(0, 900)); for (const [i, c] of b.contexts().entries()) await c.pages()[0]?.screenshot({ path: `test/shots/fail${i}.png` }); process.exitCode = 1; }
await b.close(); s.close();
