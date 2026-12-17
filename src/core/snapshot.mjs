// Optional name snapshot of a shared link (a list captured earlier by an official, verified means).
// Used only in public mode, as the set of already-known items; it is never presented as exhaustive.
// Rows are accepted only when their link belongs to the configured shared link (same folder id + rlkey).
import { readFile } from 'node:fs/promises';
import { extOf } from './extract.mjs';

const safePath = p => typeof p === 'string' && p.length > 0 && p.length <= 1024 && p.split('/').every(s => s && s !== '.' && s !== '..');

export function linkPrefix(url) {
  const u = new URL(url);
  const m = /^\/scl\/fo\/([A-Za-z0-9_-]+)\//.exec(u.pathname);
  const rlkey = u.searchParams.get('rlkey');
  if (!m || !rlkey) return null;
  return { prefix: `https://www.dropbox.com/scl/fo/${m[1]}/`, rlkey: 'rlkey=' + rlkey };
}

/** Merge snapshot documents ({entries:[{name,path,type,url,ext?}], indexedOn, scope}) for one source. */
export function buildSnapshot(docs, sourceUrl, { maxEntries = 20000 } = {}) {
  const lp = linkPrefix(sourceUrl);
  if (!lp) throw new Error('Lien source non pris en charge pour un instantané');
  const seen = new Set(), entries = [];
  let rejected = 0;
  for (const doc of docs) for (const r of Array.isArray(doc?.entries) ? doc.entries : []) {
    const ok = r && typeof r.name === 'string' && r.name.trim() && safePath(r.path) && (r.type === 'file' || r.type === 'folder') &&
      typeof r.url === 'string' && r.url.startsWith(lp.prefix) && r.url.includes(lp.rlkey);
    if (!ok) { rejected++; continue; }
    const key = r.path.toLocaleLowerCase('fr');
    if (seen.has(key)) continue;
    seen.add(key);
    if (entries.length >= maxEntries) throw new Error('Instantané trop volumineux');
    entries.push({ name: r.name, path: r.path, type: r.type, ext: r.type === 'file' ? extOf(r.name) : '', url: r.url });
  }
  // Ancestors whose own row was not captured: added as folders without link.
  for (const e of [...entries]) {
    const parts = e.path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const p = parts.slice(0, i).join('/'), key = p.toLocaleLowerCase('fr');
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ name: parts[i - 1], path: p, type: 'folder', ext: '', url: null });
    }
  }
  const first = docs[0] || {};
  return { entries, rejected, indexedOn: String(first.indexedOn || ''), scope: 'instantané partiel (noms relevés le ' + (first.indexedOn || '?') + ')' };
}

export async function loadSnapshot(files, sourceUrl) {
  const docs = [];
  for (const f of files) docs.push(JSON.parse(await readFile(f, 'utf8')));
  return buildSnapshot(docs, sourceUrl);
}
