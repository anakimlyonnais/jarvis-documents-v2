// Documents HTTP API, framework-agnostic: (Request) => Response (WHATWG Fetch).
// Mounted by the standalone server (server.mjs) and by the JARVIS route app/api/v5/documents.
// Read-only for every user; only an administrator can start a synchronisation.
//   GET  ?op=status                         sources, counts, last sync, limits
//   GET  ?op=list&source=&path=             children of one folder
//   GET  ?op=search&q=&source=&scope=&limit=&offset=
//   GET  ?op=entry&source=&path=            one item + preview kind + links
//   GET  ?op=preview&source=&path=          text / Markdown / Office outline (JSON)
//   GET  ?op=content&source=&path=          file bytes for PDF and image previews (allowlisted types)
//   GET  ?op=download&source=&path=         redirect to the official Dropbox download (proxy only if no link)
//   POST ?op=sync&source=                   start a synchronisation (admin)
import { DropboxSharedLinkApi, publicDownload, downloadUrl, viewUrl, SourceError } from './dropbox.mjs';
import { previewKind, officeOutline, decodeText, extOf, MAX_TEXT } from './extract.mjs';
import { syncSource, credentialFor } from './sync.mjs';

const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const PREVIEW_MAX = { pdf: 40, image: 20, text: 5, markdown: 5, office: 40 };
const baseHeaders = { 'Cache-Control': 'private, no-store, max-age=0', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Vary': 'Cookie, Authorization' };
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...baseHeaders, ...extra } });
const fail = (status, code, message) => json({ error: message, code }, status);

/** Split FTS highlight markers into safe parts: [{text, hit}] (never HTML). */
export function parts(s) {
  const out = []; let hit = false, buf = '';
  for (const ch of String(s || '')) {
    if (ch === '\u0001' || ch === '\u0002') { if (buf) out.push({ text: buf, hit }); buf = ''; hit = ch === '\u0001'; }
    else buf += ch;
  }
  if (buf) out.push({ text: buf, hit });
  return out;
}

function item(source, r) {
  const ext = r.type === 'file' ? (r.ext || extOf(r.name)) : '';
  return { source: source.id, path: r.path, name: r.name, type: r.type, ext, parent: r.parent,
    size: r.size ?? null, modified: r.modified ?? null, origin: r.origin,
    content: r.type === 'file' ? { status: r.content_status, reason: r.content_reason || null, chars: r.content_chars ?? null } : null,
    preview: r.type === 'file' ? previewKind(ext) : 'none',
    viewUrl: r.url ? viewUrl(r.url) : null };
}

export function createDocumentsHandler({ store, sources, authorize, fetch = globalThis.fetch, env = process.env,
  snapshotFor = /** @type {(source: any) => Promise<any>} */ (async () => null), syncOptions = {}, log = _message => {} }) {
  const byId = new Map(sources.map(s => [s.id, s]));
  const running = new Map();
  const cache = new Map(); // small preview cache: key -> {at, value}
  const remember = (k, v) => { cache.set(k, { v }); while (cache.size > 24) cache.delete(cache.keys().next().value); return v; };

  const visible = (user, s) => s.access === 'all-users' ? true : s.access === 'admins' ? !!user.admin
    : Array.isArray(s.access) ? s.access.includes(user.id) : false;
  const sourcesFor = user => sources.filter(s => visible(user, s));

  async function fetchFile(source, row, maxBytes) {
    const token = credentialFor(source, env);
    if (row.url) {
      try { return (await publicDownload(row.url, { fetch, maxBytes })).buffer; }
      catch (e) { if (!token || e.code === 'too_large') throw e; }
    }
    if (!token) throw new SourceError('no_link', 'Aucun lien de téléchargement connu pour ce fichier');
    return new DropboxSharedLinkApi({ url: source.url, token, fetch }).download(row.path, { maxBytes });
  }

  function startSync(source) {
    if (running.has(source.id)) return running.get(source.id);
    const p = (async () => {
      try {
        return await syncSource({ store, source, token: credentialFor(source, env), fetch, snapshot: await snapshotFor(source), log, ...syncOptions });
      } finally { running.delete(source.id); }
    })();
    running.set(source.id, p);
    return p;
  }

  async function handle(req) {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return fail(403, 'origin', 'Origine non autorisée.');
    const site = req.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return fail(403, 'origin', 'Origine non autorisée.');
    const user = await authorize(req);
    if (!user) return fail(401, 'auth', 'Authentification requise.');
    const op = url.searchParams.get('op') || 'status';
    const q = k => url.searchParams.get(k);
    const mine = sourcesFor(user);

    if (op === 'status' && req.method === 'GET') {
      return json({ readOnly: !user.admin, canSync: !!user.admin, sources: mine.map(s => {
        const last = store.lastSync(s.id, { finished: true });
        const token = !!credentialFor(s, env);
        return { id: s.id, title: s.title, kind: s.kind, viewUrl: viewUrl(s.url), mode: token ? 'api' : 'public',
          counts: store.counts(s.id), running: running.has(s.id),
          lastSync: last ? { at: last.finished_at, startedAt: last.started_at, status: last.status, mode: last.mode, complete: !!last.complete,
            note: last.note, added: last.added, updated: last.updated, removed: last.removed, errors: last.errors,
            errorsDetail: store.syncErrors(last.id, 10) } : null,
          exhaustive: !!last?.complete && last.mode === 'api',
          limitation: token ? null : 'Sans jeton API Dropbox (application dédiée, accès lecture), la liste se limite aux noms déjà connus : les nouveaux fichiers ne peuvent pas être découverts.' };
      }) });
    }

    const source = byId.get(q('source') || (mine.length === 1 ? mine[0].id : ''));
    if (op === 'search' && req.method === 'GET') {
      const ids = source ? (visible(user, source) ? [source.id] : []) : mine.map(s => s.id);
      if (!ids.length) return fail(404, 'source', 'Source inconnue.');
      const limit = Math.min(Math.max(Number(q('limit')) || 30, 1), 100), offset = Math.max(Number(q('offset')) || 0, 0);
      const r = store.search(q('q') || '', { sourceIds: ids, limit, offset, scope: q('scope') === 'names' ? 'names' : 'all' });
      return json({ q: q('q') || '', total: r.total, offset, results: r.results.map(row => ({ ...item(byId.get(row.source_id), row),
        match: row.match, name_parts: parts(row.hl_name), snippet: row.snippet ? parts(row.snippet) : [] })) });
    }
    if (!source || !visible(user, source)) return fail(404, 'source', 'Source inconnue.');

    if (op === 'sync' && req.method === 'POST') {
      if (!user.admin) return fail(403, 'admin', 'Synchronisation réservée à l’administrateur.');
      const already = running.has(source.id);
      startSync(source).catch(e => log('sync error ' + (e?.message || e)));
      return json({ started: !already, running: true }, 202);
    }
    if (req.method !== 'GET') return fail(405, 'method', 'Méthode non autorisée.');

    const p = q('path') || '';
    if (op === 'list') {
      if (p && store.get(source.id, p)?.type !== 'folder') return fail(404, 'path', 'Dossier introuvable dans l’index.');
      return json({ source: source.id, path: p, items: store.children(source.id, p).map(r => item(source, r)) });
    }
    const row = store.get(source.id, p);
    if (!row) return fail(404, 'path', 'Élément introuvable dans l’index.');
    const it = item(source, row);
    if (op === 'entry') return json({ ...it, downloadable: row.type === 'file' });
    if (row.type !== 'file') return fail(400, 'type', 'Ce n’est pas un fichier.');

    if (op === 'download') {
      const dl = row.url ? downloadUrl(row.url) : null;
      if (dl) return new Response(null, { status: 302, headers: { ...baseHeaders, Location: dl } });
      return sendBytes(source, row, 'attachment', 100);
    }
    if (op === 'content') {
      if (!['pdf', 'image'].includes(it.preview) || !MIME[it.ext]) return fail(415, 'type', 'Aperçu binaire non pris en charge pour ce format.');
      return sendBytes(source, row, 'inline', PREVIEW_MAX[it.preview]);
    }
    if (op === 'preview') {
      if (!['text', 'markdown', 'office'].includes(it.preview)) return fail(415, 'type', 'Pas d’aperçu texte pour ce format.');
      const key = `${source.id}\n${row.path}\n${row.content_version || row.rev || row.content_hash || ''}`;
      try {
        const hit = cache.get(key)?.v;
        const value = hit || remember(key, await (async () => {
          const buf = await fetchFile(source, row, PREVIEW_MAX[it.preview] * 1024 * 1024);
          if (it.preview === 'office') return { kind: 'office', outline: officeOutline(buf, it.ext) };
          const text = decodeText(buf);
          return { kind: it.preview, text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT };
        })());
        return json({ ...it, ...value });
      } catch (e) { return previewError(e); }
    }
    return fail(400, 'op', 'Opération inconnue.');
  }

  function previewError(e) {
    const code = e?.code || 'error';
    const status = code === 'not_found' ? 404 : code === 'too_large' ? 413 : code === 'rate_limited' ? 429 : 502;
    const msg = { not_found: 'Le fichier n’est plus disponible dans Dropbox.', too_large: 'Fichier trop volumineux pour l’aperçu.',
      rate_limited: 'Dropbox limite temporairement les téléchargements. Réessayez plus tard.' }[code] || 'Aperçu impossible : ' + (e?.message || 'erreur');
    return fail(status, code, msg);
  }

  async function sendBytes(source, row, disposition, maxMb) {
    try {
      const buf = await fetchFile(source, row, maxMb * 1024 * 1024);
      const ext = row.ext || extOf(row.name);
      const name = encodeURIComponent(row.name).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
      return new Response(buf, { status: 200, headers: { ...baseHeaders,
        'Content-Type': disposition === 'inline' ? MIME[ext] : 'application/octet-stream',
        'Content-Length': String(buf.length),
        'Content-Disposition': `${disposition}; filename*=UTF-8''${name}`,
        // Bytes come from a third party: never let them run as a page of this origin.
        'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
        'Cross-Origin-Resource-Policy': 'same-origin' } });
    } catch (e) { return previewError(e); }
  }

  return { handle, startSync, sourcesFor, running };
}
