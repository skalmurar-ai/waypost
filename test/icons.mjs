import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/')('playwright');
const svg = readFileSync('public/icon.svg', 'utf8');
const b = await chromium.launch(), p = await b.newPage();
for (const [f, s, square, scale] of [['icon-192', 192], ['icon-512', 512], ['icon-180', 180, 1], ['icon-maskable-512', 512, 1, 0.8]]) {
  await p.setViewportSize({ width: s, height: s });
  const x = square ? svg.replace('rx="104"', '') : svg;
  await p.setContent(`<body style="margin:0;background:${square ? '#0B5D48' : 'transparent'}"><div style="width:${s}px;height:${s}px;transform:scale(${scale || 1})">${x}</div>`);
  await p.screenshot({ path: `public/${f}.png`, omitBackground: true });
}
await b.close();
