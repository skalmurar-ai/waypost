import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { extname, join, normalize } from 'node:path'; import { pathToFileURL } from 'node:url';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
// Served under a sub-path, the way GitHub Pages does it.
export const serve = (dir, port, config) => new Promise((ok) => { const s = createServer(async (q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^\/trips/, '') || '/';
  if (config && p === '/config.js') { r.writeHead(200, { 'content-type': T['.js'] }); return r.end(`window.WAYPOST_CONFIG=${JSON.stringify(config)}`); }
  try { const b = await readFile(join(dir, p.endsWith('/') ? 'index.html' : p)); r.writeHead(200, { 'content-type': T[extname(p) || '.html'] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(port, '127.0.0.1', () => ok(s)); });
if (import.meta.url === pathToFileURL(process.argv[1]).href) { await serve('dist', 4173); console.log('http://127.0.0.1:4173/trips/'); }
