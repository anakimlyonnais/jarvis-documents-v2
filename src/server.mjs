#!/usr/bin/env node
// Standalone Documents server (clean install, outside JARVIS). Serves the web app and the API.
//   node src/server.mjs            (config: config/default.json or $JARVIS_DOCUMENTS_CONFIG)
// Binds to 127.0.0.1 by default; put it behind your own HTTPS reverse proxy to share it.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig, MODULE_DIR } from './config.mjs';
import { DocumentStore } from './core/store.mjs';
import { loadSnapshot } from './core/snapshot.mjs';
import { createDocumentsHandler } from './core/handler.mjs';
import { Users } from './users.mjs';
import { createRequire } from 'node:module';

// Packaged module: web/vendor/*. Inside the JARVIS repository the same prebuilt files are read
// from public/v5/vendor/documents-explorer-v2 (one source, no copy to keep in sync).
// pdf.js is served unmodified from the pinned pdfjs-dist dependency (already installed for text
// extraction), so the package carries no copy of it.
const REPO_VENDOR = '../../public/v5/vendor/documents-explorer-v2/';
const PDFJS = (() => { try { return path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')) + '/build/'; } catch { return null; } })();
const STATIC = { '/': ['web/index.html'], '/app.js': ['web/app.js'], '/app.css': ['web/app.css'],
  '/explorer.js': ['web/vendor/documents-explorer.js', REPO_VENDOR + 'documents-explorer-v2.js'],
  '/explorer.css': ['web/vendor/documents-explorer.css', REPO_VENDOR + 'documents-explorer-v2.css'],
  '/pdf.mjs': [PDFJS && PDFJS + 'pdf.min.mjs', REPO_VENDOR + 'pdfjs/pdf.min.mjs'].filter(Boolean),
  '/pdf.worker.mjs': [PDFJS && PDFJS + 'pdf.worker.min.mjs', REPO_VENDOR + 'pdfjs/pdf.worker.min.mjs'].filter(Boolean) };
async function readStatic(candidates) {
  for (const f of candidates) { try { return { file: f, body: await readFile(path.resolve(MODULE_DIR, f)) }; } catch {} }
  return null;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
// Strict CSP: no inline script, no third-party origin. Previews use blob: (PDF worker data) and data: icons.
export const CSP = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

export async function createServer(config = loadConfig(), { fetch = globalThis.fetch, env = process.env } = {}) {
  const store = new DocumentStore(path.join(config.dataDir, 'documents.sqlite'));
  const users = new Users(config.dataDir);
  const docs = createDocumentsHandler({ store, sources: config.sources, fetch, env,
    authorize: req => users.authorize(req),
    snapshotFor: s => s.snapshot?.length ? loadSnapshot(s.snapshot, s.url) : null,
    syncOptions: { contentLimit: config.sync.contentPerRun, recheckLimit: config.sync.recheckPerRun, delayMs: config.sync.delayMs },
    log: m => console.log('[documents]', m) });
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://local');
      if (u.pathname === '/api/documents') {
        const host = req.headers.host || 'local';
        const request = new Request(new URL(req.url, `http://${host}`), { method: req.method, headers: req.headers });
        const r = await docs.handle(request);
        res.writeHead(r.status, Object.fromEntries(r.headers));
        res.end(Buffer.from(await r.arrayBuffer()));
        return;
      }
      const found = req.method === 'GET' && STATIC[u.pathname] ? await readStatic(STATIC[u.pathname]) : null;
      if (!found) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Introuvable'); return; }
      const { file, body } = found;
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch (e) { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Erreur interne'); console.error(e); }
  });
  let timer = null;
  const every = Number(config.sync.intervalMinutes) || 0;
  const tick = () => { for (const s of config.sources) docs.startSync(s).catch(e => console.error('[documents] sync', e)); };
  return { server, store, users, docs,
    listen: () => new Promise(r => server.listen(config.listen.port, config.listen.host, () => {
      if (every > 0) { setTimeout(tick, 5000).unref(); timer = setInterval(tick, every * 60_000); timer.unref(); }
      r(server.address());
    })),
    close: () => new Promise(r => { clearInterval(timer); server.close(() => { store.close(); r(); }); }) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const app = await createServer();
  const a = await app.listen();
  console.log(`JARVIS Documents : http://${a.address}:${a.port}/`);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => app.close().then(() => process.exit(0)));
}
