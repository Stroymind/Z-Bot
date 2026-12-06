// Serves Zbot on this computer at http://127.0.0.1:<port> (default 5173).
// Loopback origins are what "Sign in with ChatGPT" accepts as redirect targets, and the
// desktop bridge accepts them as browser origins. /auth/callback (the OAuth redirect) is
// forwarded into the app, which finishes the sign-in.
//
//   node scripts/serve-local.mjs [port]
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.PORT || 5173);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf'
};

createServer((req, res) => {
  let url;
  try { url = new URL(req.url, `http://127.0.0.1:${port}`); } catch { res.writeHead(400).end(); return; }
  if (url.pathname === '/auth/callback') {
    const q = new URLSearchParams(url.search);
    q.set('siwc', '1');
    res.writeHead(302, { Location: `/index.html?${q.toString()}` }).end();
    return;
  }
  let name = decodeURIComponent(url.pathname);
  if (name === '/') name = '/index.html';
  const file = path.resolve(root, '.' + name);
  if (!file.startsWith(root + path.sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end('Not found'); return; }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache');
  createReadStream(file).on('error', () => res.destroy()).pipe(res);
}).listen(port, '127.0.0.1', () => {
  console.log(`Zbot: http://127.0.0.1:${port}/`);
});
