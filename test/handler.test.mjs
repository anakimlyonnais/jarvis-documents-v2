import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DocumentStore } from '../src/core/store.mjs';
import { createDocumentsHandler, parts } from '../src/core/handler.mjs';
import { createServer, CSP } from '../src/server.mjs';
import { validateConfig } from '../src/config.mjs';
import { docx, pdf, pptx, LINK, fakeDropbox } from './fixtures.mjs';

const tree = () => new Map([
  ['Guides', { type: 'folder' }], ['Guides/Profond', { type: 'folder' }],
  ['Guides/Profond/Réclamation.docx', { type: 'file', data: docx(['Formulaire bénéficiaire', 'Étape deux']) }],
  ['Guides/Prime.pdf', { type: 'file', data: pdf('Indice de prime garantie') }],
  ['Guides/Plan.pptx', { type: 'file', data: pptx(['Plan de carrière']) }],
  ['Lisez-moi.md', { type: 'file', data: Buffer.from('# Titre\n<script>alert(1)</script>') }],
  ['Video.mp4', { type: 'file', data: Buffer.from('xxxx') }],
]);
const sources = [{ id: 'wfg', title: 'WFG', kind: 'dropbox-shared-link', url: LINK, access: 'all-users', credentialEnv: 'TEST_TOKEN' },
  { id: 'secret', title: 'Admins', kind: 'dropbox-shared-link', url: LINK, access: 'admins', credentialEnv: 'TEST_TOKEN' }];
const users = { u: { id: 'u', admin: false }, a: { id: 'a', admin: true } };
const authorize = req => users[req.headers.get('x-user')] || null;

async function setup() {
  const t = tree(), db = fakeDropbox(t);
  const store = new DocumentStore(':memory:');
  const h = createDocumentsHandler({ store, sources, authorize, fetch: db.fetch, env: { TEST_TOKEN: 'tok' }, syncOptions: { delayMs: 0 } });
  const call = (who, qs, init = {}) => h.handle(new Request('https://jarvis.test/api/v5/documents?' + qs, { ...init, headers: { 'x-user': who, ...(init.headers || {}) } }));
  return { t, db, store, h, call };
}

test('auth, origin and admin-only sync', async () => {
  const { call, h } = await setup();
  assert.equal((await call('nobody', 'op=status')).status, 401);
  assert.equal((await call('u', 'op=status', { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('u', 'op=status', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
  assert.equal((await call('u', 'op=sync&source=wfg', { method: 'POST' })).status, 403);
  const r = await call('a', 'op=sync&source=wfg', { method: 'POST' });
  assert.equal(r.status, 202);
  await h.running.get('wfg');
  const st = await (await call('u', 'op=status')).json();
  assert.deepEqual(st.sources.map(s => s.id), ['wfg'], 'admins-only source hidden from users');
  assert.equal(st.sources[0].exhaustive, true); assert.equal(st.sources[0].counts.files, 5);
  assert.equal(st.readOnly, true); assert.equal(st.canSync, false);
  assert.equal((await call('u', 'op=list&source=secret')).status, 404);
  assert.equal(r.headers.get('cache-control'), 'private, no-store, max-age=0');
});

test('list, search with safe snippet parts, entry, previews, content, download', async () => {
  const { call, h } = await setup();
  await call('a', 'op=sync&source=wfg', { method: 'POST' }); await h.running.get('wfg');
  const root = await (await call('u', 'op=list&source=wfg')).json();
  assert.deepEqual(root.items.map(i => i.name), ['Guides', 'Lisez-moi.md', 'Video.mp4']);
  assert.equal((await call('u', 'op=list&source=wfg&path=../etc')).status, 404);
  const s = await (await call('u', 'op=search&q=beneficiaire')).json();
  assert.equal(s.total, 1); assert.equal(s.results[0].match, 'content');
  assert.ok(s.results[0].snippet.some(p => p.hit && p.text === 'bénéficiaire'));
  const e = await (await call('u', 'op=entry&source=wfg&path=Guides/Prime.pdf')).json();
  assert.equal(e.preview, 'pdf'); assert.equal(e.content.status, 'indexed'); assert.equal(e.size, pdf('Indice de prime garantie').length);
  const md = await (await call('u', 'op=preview&source=wfg&path=Lisez-moi.md')).json();
  assert.equal(md.kind, 'markdown'); assert.match(md.text, /<script>/, 'raw text returned as data; the client renders it safely');
  const off = await (await call('u', 'op=preview&source=wfg&path=Guides/Plan.pptx')).json();
  assert.equal(off.outline.kind, 'slides');
  assert.equal((await call('u', 'op=preview&source=wfg&path=Video.mp4')).status, 415);
  const c = await call('u', 'op=content&source=wfg&path=Guides/Prime.pdf');
  assert.equal(c.status, 200); assert.equal(c.headers.get('content-type'), 'application/pdf');
  assert.match(c.headers.get('content-security-policy'), /sandbox/); assert.equal(c.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await call('u', 'op=content&source=wfg&path=Lisez-moi.md')).status, 415);
  const d = await call('u', 'op=download&source=wfg&path=Video.mp4');
  assert.equal(d.status, 200, 'API-only item: proxied as attachment');
  assert.match(d.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''Video\.mp4$/);
  assert.equal((await call('u', 'op=entry&source=wfg&path=Nope')).status, 404);
  assert.deepEqual(parts('a\u0001b\u0002c'), [{ text: 'a', hit: false }, { text: 'b', hit: true }, { text: 'c', hit: false }]);
});

test('preview of a file removed from Dropbox reports it, never a fake preview', async () => {
  const { call, h, t } = await setup();
  await call('a', 'op=sync&source=wfg', { method: 'POST' }); await h.running.get('wfg');
  t.delete('Guides/Plan.pptx');
  const r = await call('u', 'op=preview&source=wfg&path=Guides/Plan.pptx');
  assert.equal(r.status, 404); assert.match((await r.json()).error, /plus disponible/);
});

test('config validation', () => {
  assert.throws(() => validateConfig({ sources: [{ id: 'X Y', kind: 'ftp', url: 'http://x', access: 'everyone' }] }), /id invalide[\s\S]*kind[\s\S]*url[\s\S]*access/);
  assert.equal(validateConfig({ sources: [{ id: 'a', kind: 'dropbox-shared-link', url: LINK, access: 'all-users' }] }).sources[0].credentialEnv, 'JARVIS_DOCUMENTS_DROPBOX_TOKEN');
});

test('standalone server: access keys, strict CSP on pages, API behind auth', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jdocs-'));
  try {
    const t = tree(), db = fakeDropbox(t);
    const config = validateConfig({ dataDir: dir, listen: { host: '127.0.0.1', port: 0 }, sync: { intervalMinutes: 0, contentPerRun: 10, recheckPerRun: 5, delayMs: 0 },
      sources: [{ id: 'wfg', kind: 'dropbox-shared-link', url: LINK, access: 'all-users', credentialEnv: 'TEST_TOKEN' }] });
    const app = await createServer(config, { fetch: db.fetch, env: { TEST_TOKEN: 'tok' } });
    const key = app.users.add('admin', { admin: true });
    const a = await app.listen(); const base = `http://127.0.0.1:${a.port}`;
    const nf = globalThis.fetch;
    assert.equal((await nf(base + '/api/documents?op=status')).status, 401);
    assert.equal((await nf(base + '/api/documents?op=status', { headers: { authorization: 'Bearer jdk_wrong' } })).status, 401);
    const auth = { authorization: 'Bearer ' + key };
    assert.equal((await nf(base + '/api/documents?op=sync&source=wfg', { method: 'POST', headers: auth })).status, 202);
    await app.docs.running.get('wfg');
    const s = await (await nf(base + '/api/documents?op=search&q=carriere', { headers: auth })).json();
    assert.equal(s.total, 1);
    const page = await nf(base + '/');
    assert.equal(page.headers.get('content-security-policy'), CSP);
    assert.equal((await nf(base + '/../config/default.json')).status, 404);
    assert.ok(!JSON.stringify(app.users.list()).includes(key), 'only the hash is stored');
    await app.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('config override: inherited paths stay in the module, override paths follow the override file', async () => {
  const { loadConfig, MODULE_DIR } = await import('../src/config.mjs');
  const { writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(path.join(tmpdir(), 'jd-cfg-'));
  try {
    const f = path.join(dir, 'o.json');
    writeFileSync(f, JSON.stringify({ sync: { intervalMinutes: 0 } }));
    let c = loadConfig({ JARVIS_DOCUMENTS_CONFIG: f });
    assert.equal(c.dataDir, path.join(MODULE_DIR, 'data'));
    assert.equal(c.sources[0].snapshot[0], path.join(MODULE_DIR, 'seed/wfg-snapshot.json'));
    assert.equal(c.sync.intervalMinutes, 0); assert.equal(c.sync.contentPerRun, 60);
    writeFileSync(f, JSON.stringify({ dataDir: './d' }));
    c = loadConfig({ JARVIS_DOCUMENTS_CONFIG: f, JARVIS_DOCUMENTS_PORT: '9001' });
    assert.equal(c.dataDir, path.join(dir, 'd')); assert.equal(c.listen.port, 9001);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
