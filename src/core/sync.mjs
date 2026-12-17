// Incremental synchronisation of one document source into the store.
//
//  mode "api"    (Dropbox app token present): recursive listing of every folder of the shared link,
//                no depth limit; new / modified / removed items detected from the listing itself.
//                Items are removed only when their parent folder was listed completely in this run.
//  mode "public" (no token): the source's last verified name snapshot is the discovered set; nothing
//                new can be discovered (no official listing without a token). Known files are still
//                downloaded through the official shared link to index their content, which also
//                detects changed files (HTTP validator) and removed files (404).
// In both modes the run is recorded with exact counts, errors and `complete` (never 1 in public mode).
import { DropboxSharedLinkApi, publicDownload, SourceError } from './dropbox.mjs';
import { EXTRACTABLE, extractText, extOf } from './extract.mjs';

const iso = () => new Date().toISOString();

export function credentialFor(source, env = process.env) {
  const name = source.credentialEnv || 'JARVIS_DOCUMENTS_DROPBOX_TOKEN';
  const v = env[name];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export async function syncSource({ store, source, token = null, fetch = globalThis.fetch, snapshot = null, now = iso,
  contentLimit = 60, recheckLimit = 40, maxBytes = 40 * 1024 * 1024, delayMs = 150, maxFolders = 100_000, signal, log = () => {} }) {
  const mode = token ? 'api' : 'public';
  const started = now();
  const syncId = store.startSync(source.id, mode, started);
  const s = { folders_listed: 0, discovered: 0, added: 0, updated: 0, removed: 0, errors: 0, content_indexed: 0, content_failed: 0 };
  const fail = (p, err) => { s.errors++; store.syncError(syncId, p || '/', err?.code || 'error', err?.message || String(err)); };
  const api = token ? new DropboxSharedLinkApi({ url: source.url, token, fetch }) : null;
  let complete = 0, note = '';
  try {
    if (api) {
      const seen = new Set(), listedOk = new Set(), queue = [''];
      while (queue.length) {
        if (signal?.aborted) throw new SourceError('aborted', 'Synchronisation interrompue');
        if (s.folders_listed >= maxFolders) { fail('', new SourceError('limit', `Plus de ${maxFolders} dossiers : exploration arrêtée`)); break; }
        const folder = queue.shift();
        let items;
        try { items = await api.listFolder(folder, { signal }); }
        catch (e) {
          if (e.code === 'unauthorized' || (folder === '' && e.code !== 'network')) throw e;
          fail(folder, e); continue;
        }
        s.folders_listed++; listedOk.add(folder);
        const t = now();
        store.tx(() => { for (const it of items) {
          seen.add(it.path); s.discovered++; store.forgetGone(source.id, it.path);
          const r = store.upsert(source.id, it, t);
          if (r === 'added') s.added++; else if (r === 'updated') s.updated++;
          if (it.type === 'folder') queue.push(it.path);
        } });
        log(`listé ${folder || '/'} (${items.length})`);
      }
      // Removals: only under folders listed completely in this run.
      store.tx(() => { for (const row of store.all(source.id)) {
        if (seen.has(row.path) || !listedOk.has(row.parent)) continue;
        s.removed += store.remove(source.id, row.path);
      } });
      complete = s.errors === 0 && s.folders_listed < maxFolders ? 1 : 0;
      note = complete ? 'Exploration récursive complète via l’API Dropbox.' : 'Exploration incomplète : voir les erreurs.';
    } else {
      if (!snapshot?.entries?.length) throw new SourceError('no_listing', 'Aucun jeton API Dropbox et aucun instantané : aucun élément ne peut être découvert.');
      const t = now();
      let gone = 0;
      store.tx(() => { for (const it of snapshot.entries) {
        if (store.isGone(source.id, it.path)) { gone++; continue; }
        s.discovered++;
        const r = store.upsert(source.id, { ...it, origin: store.get(source.id, it.path)?.origin === 'api' ? 'api' : 'snapshot' }, t);
        if (r === 'added') s.added++; else if (r === 'updated') s.updated++;
      } });
      note = `Mode liens publics : ${snapshot.entries.length} noms issus de l’instantané du ${snapshot.indexedOn || '?'} (${snapshot.scope || 'portée partielle'}). ` +
        'Nouveaux fichiers non détectables sans jeton API Dropbox.' + (gone ? ` ${gone} élément(s) retiré(s) car absents du lien.` : '');
    }

    // Changed / removed known files in public mode (HTTP validator of the official download).
    if (!api) {
      // Already-indexed known files: a one-byte probe reveals a new revision (ETag) or a removal (404).
      const toCheck = store.db.prepare(`select * from entries where source_id=? and type='file' and url is not null
        and content_status in ('indexed','empty','skipped','failed') order by coalesce(content_at,'') limit ?`).all(source.id, recheckLimit);
      for (const row of toCheck) {
        if (signal?.aborted) break;
        try {
          const pr = await publicDownload(row.url, { fetch, signal, probe: true, maxBytes });
          const rev = pr.validator ? 'http:' + pr.validator : null;
          if (row.content_status === 'failed') {
            store.db.prepare("update entries set content_status='pending' where source_id=? and path=?").run(source.id, row.path);
          } else if (rev && !(row.content_version || row.rev)) {
            // First known revision of this file: record it (nothing to compare with yet).
            store.db.prepare('update entries set rev=?, content_version=coalesce(content_version,?), size=coalesce(?,size), content_at=? where source_id=? and path=?')
              .run(rev, rev, pr.length ?? null, now(), source.id, row.path);
          } else if (rev && rev !== (row.content_version || row.rev)) {
            store.upsert(source.id, { ...row, contentHash: null, rev, size: pr.length ?? null, origin: row.origin }, now()); s.updated++;
            // Never re-extracted formats keep their state but record the new revision.
            if (!EXTRACTABLE.has(row.ext || extOf(row.name))) store.setContent(source.id, row.path, { status: 'skipped', reason: 'Format sans texte indexable', version: rev, now: now() });
          } else {
            store.touch(source.id, row.path, now());
            store.db.prepare('update entries set content_at=?, size=coalesce(?,size) where source_id=? and path=?').run(now(), pr.length ?? null, source.id, row.path);
          }
        } catch (e) {
          if (e.code === 'not_found') s.removed += store.remove(source.id, row.path, { tombstone: true, now: now() });
          else { fail(row.path, e); if (e.code === 'rate_limited') break; }
        }
        if (delayMs) await new Promise(r => setTimeout(r, delayMs));
      }
    }

    // Content indexing (bounded per run; the rest stays "pending" and is reported as such).
    for (const row of store.pendingContent(source.id, contentLimit)) {
      if (signal?.aborted) break;
      const ext = row.ext ? row.ext.toLowerCase() : extOf(row.name);
      const t = now();
      if (!EXTRACTABLE.has(ext)) { store.setContent(source.id, row.path, { status: 'skipped', reason: 'Format sans texte indexable', version: row.content_hash || row.rev, now: t }); continue; }
      if (row.size && row.size > maxBytes) { store.setContent(source.id, row.path, { status: 'skipped', reason: 'Fichier trop volumineux pour l’indexation', version: row.content_hash || row.rev, now: t }); continue; }
      if (!api && !row.url) { store.setContent(source.id, row.path, { status: 'failed', reason: 'Aucun lien de fichier connu', now: t }); continue; }
      try {
        let buffer, version = row.content_hash || row.rev || null;
        if (api) buffer = await api.download(row.path, { signal, maxBytes });
        else {
          const r = await publicDownload(row.url, { fetch, signal, maxBytes });
          buffer = r.buffer;
          if (r.validator) { version = 'http:' + r.validator; store.db.prepare('update entries set rev=? where source_id=? and path=?').run(version, source.id, row.path); }
        }
        const x = await extractText(buffer, ext);
        const status = x.text.trim() ? 'indexed' : 'empty';
        store.setContent(source.id, row.path, { status, text: x.text, reason: x.note || (status === 'empty' ? 'Aucun texte extrait' : null), version, now: now(), size: buffer.length });
        if (status === 'indexed') s.content_indexed++;
      } catch (e) {
        if (!api && e.code === 'not_found') { s.removed += store.remove(source.id, row.path, { tombstone: true, now: now() }); continue; }
        if (e.code === 'too_large') { store.setContent(source.id, row.path, { status: 'skipped', reason: 'Fichier trop volumineux pour l’indexation', now: now() }); continue; }
        s.content_failed++;
        store.setContent(source.id, row.path, { status: 'failed', reason: String(e?.message || e).slice(0, 200), now: now() });
        if (e.code === 'rate_limited' || e.code === 'unauthorized') { fail(row.path, e); break; }
      }
      if (delayMs) await new Promise(r => setTimeout(r, delayMs));
    }
    store.finishSync(syncId, { ...s, complete, note, status: s.errors ? 'partial' : 'ok', finished_at: now() });
  } catch (e) {
    fail('', e);
    store.finishSync(syncId, { ...s, complete: 0, note: e?.message || String(e), status: 'failed', finished_at: now() });
  }
  return { syncId, mode, ...store.lastSync(source.id), errorsDetail: store.syncErrors(syncId) };
}
