import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentStore } from '../src/core/store.mjs';
import { syncSource } from '../src/core/sync.mjs';
import { extractText, officeOutline, previewKind } from '../src/core/extract.mjs';
import { buildSnapshot } from '../src/core/snapshot.mjs';
import { publicDownload, SourceError } from '../src/core/dropbox.mjs';
import { zip, docx, pptx, xlsx, pdf, LINK, fileLink, fakeDropbox } from './fixtures.mjs';

const source = { id: 'wfg', url: LINK };
const T = (() => { let i = 0; return () => `2026-12-16T10:00:${String(i++ % 60).padStart(2, '0')}Z`; })();
const opts = { delayMs: 0, now: T };

function deepTree() {
  const t = new Map([
    ['Assurance', { type: 'folder' }], ['Assurance/Vie', { type: 'folder' }],
    ['Assurance/Vie/Guides', { type: 'folder' }], ['Assurance/Vie/Guides/2024', { type: 'folder' }],
    ['Assurance/Vie/Guides/2024/Très profond', { type: 'folder' }],
    ['Assurance/Vie/Guides/2024/Très profond/Procédure réclamation.docx', { type: 'file', data: docx(['Procédure de réclamation', 'Remplir le formulaire bénéficiaire'] ) }],
    ['Assurance/Vie/Guide.pdf', { type: 'file', data: pdf('Indice de prime garantie') }],
    ['Assurance/notes.txt', { type: 'file', data: Buffer.from('Rendez-vous client à préparer') }],
    ['Recrutement', { type: 'folder' }],
    ['Recrutement/Présentation.pptx', { type: 'file', data: pptx(['Opportunité d’affaires', 'Plan de carrière']) }],
    ['Recrutement/Calcul.xlsx', { type: 'file', data: xlsx(['Commission', 'Taux horaire']) }],
    ['Recrutement/logo.png', { type: 'file', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }],
    ['Lisez-moi.md', { type: 'file', data: Buffer.from('# Bienvenue\nCommencez par **Assurance**.') }],
  ]);
  return t;
}

test('extraction: Office outlines, PDF text, plain text, preview kinds', async () => {
  assert.match((await extractText(docx(['Bonjour', 'Épargne']), 'docx')).text, /Bonjour[\s\S]*Épargne/);
  assert.match((await extractText(pptx(['Diapo un', 'Diapo deux']), 'pptx')).text, /Diapo un[\s\S]*Diapo deux/);
  assert.match((await extractText(xlsx(['Commission', 'Taux']), 'xlsx')).text, /Commission[\s\S]*Taux/);
  assert.match((await extractText(pdf('Indice de prime'), 'pdf')).text, /Indice de prime/);
  assert.equal((await extractText(Buffer.from('caf\xe9', 'latin1'), 'txt')).text, 'café');
  const o = officeOutline(pptx(['A', 'B']), 'pptx');
  assert.equal(o.kind, 'slides'); assert.equal(o.slides.length, 2);
  assert.deepEqual(['pdf', 'image', 'markdown', 'text', 'office', 'none'].map(k => k),
    ['pdf', 'png', 'md', 'csv', 'docx', 'zip'].map(previewKind));
  await assert.rejects(() => extractText(Buffer.from('PK nope'), 'docx'));
});

test('zip bomb and oversized entries are refused', async () => {
  const big = zip({ 'word/document.xml': '<w:t>' + 'a'.repeat(30 * 1024 * 1024) + '</w:t>' });
  await assert.rejects(() => extractText(big, 'docx'));
});

test('API mode: recursive listing without depth limit, pagination, content search', async () => {
  const tree = deepTree(); const db = fakeDropbox(tree);
  const store = new DocumentStore(':memory:');
  const r = await syncSource({ store, source, token: 'tok', fetch: db.fetch, ...opts });
  assert.equal(r.status, 'ok'); assert.equal(r.complete, 1); assert.equal(r.mode, 'api');
  assert.equal(r.discovered, tree.size); assert.equal(r.added, tree.size); assert.equal(r.errors, 0);
  assert.equal(r.folders_listed, 7); // root + 6 folders
  const c = store.counts('wfg');
  assert.equal(c.files, 7); assert.equal(c.folders, 6);
  assert.equal(c.content_indexed, 6); // png skipped
  assert.equal(c.content_skipped, 1);
  assert.ok(db.calls.some(x => x.url.endsWith('/list_folder/continue')), 'pagination used');
  // depth 5 file found by content, accent-insensitive
  const s = store.search('beneficiaire');
  assert.equal(s.total, 1); assert.equal(s.results[0].name, 'Procédure réclamation.docx'); assert.equal(s.results[0].match, 'content');
  assert.match(s.results[0].snippet, /\u0001bénéficiaire\u0002/);
  assert.equal(store.search('prime garantie').results[0].name, 'Guide.pdf');
  assert.equal(store.search('procedure').results[0].match, 'name');
  assert.equal(store.search('assurance vie').total >= 3, true, 'location matches');
  assert.equal(store.search('commission').results[0].name, 'Calcul.xlsx');
  assert.equal(store.search('').total, 0);
  assert.equal(store.search('"; drop table entries; --').total, 0);
});

test('API mode incremental: new, modified, deleted (file and whole folder), unchanged', async () => {
  const tree = deepTree(); const db = fakeDropbox(tree);
  const store = new DocumentStore(':memory:');
  await syncSource({ store, source, token: 'tok', fetch: db.fetch, ...opts });
  tree.set('Assurance/Nouveau.txt', { type: 'file', data: Buffer.from('tarification nouvelle') });
  tree.set('Assurance/notes.txt', { type: 'file', data: Buffer.from('Rendez-vous annulé, voir hypothèque') });
  for (const p of [...tree.keys()]) if (p.startsWith('Recrutement')) tree.delete(p);
  db.calls.length = 0;
  const r = await syncSource({ store, source, token: 'tok', fetch: db.fetch, ...opts });
  assert.equal(r.added, 1); assert.equal(r.updated, 1); assert.equal(r.removed, 4); assert.equal(r.complete, 1);
  assert.equal(store.search('tarification').total, 1);
  assert.equal(store.search('hypotheque').total, 1);
  assert.equal(store.search('rendez-vous client').total, 0, 'old content gone');
  assert.equal(store.search('commission').total, 0, 'deleted folder content gone');
  assert.equal(store.get('wfg', 'Recrutement'), null);
  // only the 2 changed files were downloaded again
  assert.equal(db.calls.filter(c => c.url.endsWith('get_shared_link_file')).length, 2);
});

test('API mode: 429 retried; a failing folder makes the run partial and protects its items', async () => {
  const tree = deepTree();
  const rate = { '/files/list_folder': { count: 2 } };
  const db = fakeDropbox(tree, { rate });
  const store = new DocumentStore(':memory:');
  const r1 = await syncSource({ store, source, token: 'tok', fetch: db.fetch, ...opts });
  assert.equal(r1.complete, 1, '429 recovered');
  const db2 = fakeDropbox(tree, { failList: new Set(['Assurance/Vie']) });
  const r2 = await syncSource({ store, source, token: 'tok', fetch: db2.fetch, ...opts });
  assert.equal(r2.status, 'partial'); assert.equal(r2.complete, 0); assert.equal(r2.errors, 1);
  assert.equal(r2.removed, 0, 'unlisted subtree kept');
  assert.ok(store.get('wfg', 'Assurance/Vie/Guide.pdf'));
  assert.equal(r2.errorsDetail[0].path, 'Assurance/Vie');
});

test('API mode: bad token fails explicitly and changes nothing', async () => {
  const tree = deepTree(); const store = new DocumentStore(':memory:');
  await syncSource({ store, source, token: 'tok', fetch: fakeDropbox(tree).fetch, ...opts });
  const before = store.counts('wfg');
  const r = await syncSource({ store, source, token: 'wrong', fetch: fakeDropbox(tree).fetch, ...opts });
  assert.equal(r.status, 'failed'); assert.equal(r.complete, 0);
  assert.equal(r.errorsDetail[0].code, 'unauthorized');
  assert.deepEqual(store.counts('wfg'), before);
});

test('public mode: snapshot seeds names, content indexed by shared-link download, never complete', async () => {
  const tree = deepTree(); const db = fakeDropbox(tree);
  const files = [...tree].filter(([, v]) => v.type === 'file').map(([p]) => p).filter(p => p.split('/').length <= 3);
  const snap = buildSnapshot([{ indexedOn: '2026-11-17', entries: [
    ...files.map(p => ({ name: p.split('/').pop(), path: p, type: 'file', url: fileLink(p) })),
    { name: 'evil', path: '../x', type: 'file', url: fileLink('x') },
    { name: 'other', path: 'o.txt', type: 'file', url: 'https://www.dropbox.com/scl/fo/OTHER/x?rlkey=k1k2k3' },
  ] }], LINK);
  assert.equal(snap.rejected, 2);
  const store = new DocumentStore(':memory:');
  const r = await syncSource({ store, source, snapshot: snap, fetch: db.fetch, ...opts });
  assert.equal(r.mode, 'public'); assert.equal(r.complete, 0); assert.equal(r.status, 'ok');
  assert.match(r.note, /Nouveaux fichiers non détectables sans jeton API/);
  assert.equal(store.counts('wfg').files, files.length);
  assert.equal(store.search('prime').total, 1);
  assert.ok(db.calls.every(c => /^https:\/\/(www\.dropbox\.com|uc123\.dl\.dropboxusercontent\.com)\//.test(c.url)), 'only shared-link downloads');
  assert.ok(!db.calls.some(c => c.url.includes('dropboxapi.com')), 'no API without token');

  // modified (validator changes) and deleted (404) detected on the next run
  tree.set('Assurance/notes.txt', { type: 'file', data: Buffer.from('Nouvelle procédure hypothécaire') });
  tree.delete('Lisez-moi.md');
  const r2 = await syncSource({ store, source, snapshot: snap, fetch: db.fetch, ...opts });
  assert.equal(r2.updated, 1); assert.equal(r2.removed, 1);
  assert.equal(store.search('hypothecaire').total, 1);
  assert.equal(store.get('wfg', 'Lisez-moi.md'), null);
  // the removed file is not resurrected by the old snapshot
  const r3 = await syncSource({ store, source, snapshot: snap, fetch: db.fetch, ...opts });
  assert.equal(r3.added, 0); assert.equal(store.get('wfg', 'Lisez-moi.md'), null);
  assert.match(r3.note, /retiré/);
  // a non-text file (png) is also checked for removal by the one-byte probe
  tree.delete('Recrutement/logo.png');
  const r4 = await syncSource({ store, source, snapshot: snap, fetch: db.fetch, ...opts });
  assert.equal(r4.removed, 1); assert.equal(store.get('wfg', 'Recrutement/logo.png'), null);
  assert.ok(db.calls.filter(c => c.headers?.Range).length > 0, 'probe used');
});

test('public mode without snapshot: explicit failure, nothing invented', async () => {
  const store = new DocumentStore(':memory:');
  const r = await syncSource({ store, source, fetch: fakeDropbox(new Map()).fetch, ...opts });
  assert.equal(r.status, 'failed'); assert.equal(r.errorsDetail[0].code, 'no_listing');
  assert.equal(store.counts('wfg').discovered, 0);
});

test('public download refuses redirects outside Dropbox and HTML pages', async () => {
  const f1 = async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } });
  await assert.rejects(() => publicDownload(fileLink('a.txt'), { fetch: f1, maxBytes: 100 }), e => e.code === 'bad_redirect');
  const f2 = async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } });
  await assert.rejects(() => publicDownload(fileLink('a.txt'), { fetch: f2, maxBytes: 100 }), e => e.code === 'not_a_file');
  const f3 = async () => new Response('x'.repeat(500), { status: 200, headers: { 'content-type': 'application/binary' } });
  await assert.rejects(() => publicDownload(fileLink('a.txt'), { fetch: f3, maxBytes: 100 }), e => e.code === 'too_large');
  await assert.rejects(() => publicDownload('https://evil.example/', { fetch: f3, maxBytes: 100 }), e => e instanceof SourceError);
});
