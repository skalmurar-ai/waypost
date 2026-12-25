import { createRequire } from 'node:module'; import { mkdirSync } from 'node:fs'; import { serve } from './serve.mjs'; import { SAMPLE, stub } from './fixtures.mjs';
const { chromium } = createRequire('/')('playwright');
mkdirSync('test/shots', { recursive: true });
const s = await serve('dist', 4180), b = await chromium.launch();
const run = async (n, opt) => {
  const c = await b.newContext({ serviceWorkers: 'block', ...opt }); await stub(c);
  const p = await c.newPage(); p.on('pageerror', (e) => console.log(n, 'ERR', e.message)); p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(n, m.text()));
  await p.addInitScript((t) => localStorage.getItem('waypost:trip:demo') || localStorage.setItem('waypost:trip:demo', JSON.stringify(t)), SAMPLE);
  for (const t of ['', '#/trip/demo/flights', '#/trip/demo/stays', '#/trip/demo/map', '#/trip/demo/plan']) { await p.goto('http://127.0.0.1:4180/trips/' + t); await p.waitForTimeout(700); await p.screenshot({ path: `test/shots/${n}-${t.split('/').pop() || 'home'}.png` });
    const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); if (over > 0) console.log(n, t, 'overflow', over); }
  await p.getByRole('button', { name: 'One night more in Alphaville' }).click(); await p.waitForTimeout(300); await p.screenshot({ path: `test/shots/${n}-changed.png` });
  await p.getByRole('button', { name: 'Keep' }).click(); await p.getByRole('button', { name: 'Test Grill', exact: false }).first().click(); await p.waitForTimeout(400); await p.screenshot({ path: `test/shots/${n}-place.png` });
  await p.getByRole('button', { name: 'Close' }).click(); await p.getByRole('button', { name: 'Edit route' }).click(); await p.waitForTimeout(400); await p.screenshot({ path: `test/shots/${n}-route.png` });
  await c.close();
};
await Promise.all([run('desk', { viewport: { width: 1360, height: 860 } }), run('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }), run('dark', { viewport: { width: 820, height: 1180 }, colorScheme: 'dark' })]);
await b.close(); s.close();
