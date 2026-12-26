// Local server. No packages to install: run `node server.js`.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './lib/api.js';

try { process.loadEnvFile(fileURLToPath(new URL('.env', import.meta.url))); } catch { /* .env is optional */ }
const root = fileURLToPath(new URL('public', import.meta.url));
const port = Number(process.env.PORT) || 8080;
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.png': 'image/png', '.jpg': 'image/jpeg' };
const resolve = async (host) => (await lookup(host.replace(/^\[|\]$/g, ''), { all: true })).map((a) => a.address);

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 1e5) { res.writeHead(413).end(); return; } chunks.push(c); }
    const r = await handleApi(new Request(url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || '' }, body: chunks.length ? Buffer.concat(chunks) : undefined }), process.env, { resolve });
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
    return;
  }
  const file = normalize(join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  try {
    if (!file.startsWith(root + sep)) throw new Error('outside');
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': `${types[extname(file)] || 'application/octet-stream'}; charset=utf-8`, 'Cache-Control': 'no-cache' }).end(data);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`HearMySite is running at http://localhost:${port}`));
