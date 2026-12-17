// Dropbox shared-link source.
// - Listing uses only the official Dropbox HTTP API (files/list_folder + list_folder/continue with a
//   `shared_link`), which needs an app access token. Without one, nothing is listed: Dropbox's
//   acceptable use policy forbids scraping its web pages, so this module never does that.
// - File content comes from the official shared-link download (`dl=1`) or, with a token, from
//   sharing/get_shared_link_file. Buffers stay in memory and are discarded after use.
import { extOf } from './extract.mjs';

export const API = 'https://api.dropboxapi.com/2';
export const CONTENT = 'https://content.dropboxapi.com/2';
const SHARED_LINK = /^https:\/\/www\.dropbox\.com\/(?:scl\/fo|scl\/fi|sh|s)\/[A-Za-z0-9_-]+(?:\/[^?#]*)?\?(?:[^#]*&)?rlkey=[A-Za-z0-9]+/;
const DOWNLOAD_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(dropbox\.com|dropboxusercontent\.com)$/;

export class SourceError extends Error {
  constructor(code, message, { retryAfter = 0, status = 0 } = {}) { super(message); this.code = code; this.retryAfter = retryAfter; this.status = status; }
}
export const isSharedLink = url => typeof url === 'string' && SHARED_LINK.test(url);
/** Same link, but asking Dropbox for the file itself (official shared-link download). */
export function downloadUrl(url) {
  if (!isSharedLink(url)) return null;
  const u = new URL(url);
  u.searchParams.set('dl', '1');
  return u.toString();
}
export function viewUrl(url) {
  if (!isSharedLink(url)) return null;
  const u = new URL(url);
  u.searchParams.set('dl', '0');
  return u.toString();
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Official API client bound to one shared link. */
export class DropboxSharedLinkApi {
  constructor({ url, token, fetch = globalThis.fetch, maxRetries = 4, sleepFn = sleep }) {
    if (!isSharedLink(url)) throw new SourceError('bad_link', 'Lien partagé Dropbox invalide');
    if (!token) throw new SourceError('no_credential', 'Jeton API Dropbox absent');
    Object.assign(this, { url: viewUrl(url), token, fetch, maxRetries, sleepFn });
  }
  async call(endpoint, body, { content = false, arg = null, signal } = {}) {
    for (let attempt = 0; ; attempt++) {
      const headers = { Authorization: 'Bearer ' + this.token };
      let init;
      if (content) { headers['Dropbox-API-Arg'] = JSON.stringify(arg).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')); init = { method: 'POST', headers, signal }; }
      else { headers['Content-Type'] = 'application/json'; init = { method: 'POST', headers, body: JSON.stringify(body), signal }; }
      let res;
      try { res = await this.fetch((content ? CONTENT : API) + endpoint, init); }
      catch (e) { if (attempt < this.maxRetries) { await this.sleepFn(1000 * 2 ** attempt); continue; } throw new SourceError('network', 'Dropbox injoignable : ' + (e?.message || e)); }
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get('retry-after')); const wait = res.headers.has('retry-after') && Number.isFinite(ra) ? ra : 2 ** attempt;
        if (attempt < this.maxRetries) { await this.sleepFn(Math.min(wait, 300) * 1000); continue; }
        throw new SourceError(res.status === 429 ? 'rate_limited' : 'server', `Dropbox HTTP ${res.status}`, { retryAfter: wait, status: res.status });
      }
      if (res.status === 401) throw new SourceError('unauthorized', 'Jeton Dropbox refusé ou expiré', { status: 401 });
      if (!res.ok) {
        let summary = '';
        try { summary = (await res.json())?.error_summary || ''; } catch {}
        const code = /not_found/.test(summary) ? 'not_found' : /shared_link_access_denied|access_denied|no_permission/.test(summary) ? 'access_denied'
          : /shared_link_not_found|shared_link_is_directory|email_not_verified/.test(summary) ? 'link_unavailable' : 'api_error';
        throw new SourceError(code, `Dropbox HTTP ${res.status} ${summary}`.trim(), { status: res.status });
      }
      return content ? res : res.json();
    }
  }
  /** Every entry of one folder (all pages). `folder` is '' for the shared root, else 'a/b'. */
  async listFolder(folder, { signal } = {}) {
    const out = [];
    let page = await this.call('/files/list_folder', { path: folder ? '/' + folder : '', shared_link: { url: this.url }, include_media_info: false, limit: 2000 }, { signal });
    for (;;) {
      for (const e of page.entries || []) {
        if (e['.tag'] !== 'file' && e['.tag'] !== 'folder') continue;
        const p = folder ? folder + '/' + e.name : e.name;
        out.push({ path: p, name: e.name, type: e['.tag'], ext: e['.tag'] === 'file' ? extOf(e.name) : '',
          size: e['.tag'] === 'file' ? e.size ?? null : null, modified: e.server_modified ?? null,
          contentHash: e.content_hash ?? null, rev: e.rev ?? null, origin: 'api' });
      }
      if (!page.has_more) return out;
      page = await this.call('/files/list_folder/continue', { cursor: page.cursor }, { signal });
    }
  }
  async download(p, { signal, maxBytes }) {
    const res = await this.call('/sharing/get_shared_link_file', null, { content: true, arg: { url: this.url, path: '/' + p }, signal });
    return readLimited(res, maxBytes);
  }
}

/** Official public shared-link download, without any account. */
// probe: one-byte ranged GET — Dropbox answers HEAD without validator, but a ranged GET returns the
// file's ETag (its revision) at almost no cost: used to detect modified and removed files.
export async function publicDownload(url, { fetch = globalThis.fetch, signal, maxBytes, method = 'GET', probe = false }) {
  const dl = downloadUrl(url);
  if (!dl) throw new SourceError('bad_link', 'Lien partagé Dropbox invalide');
  let target = dl;
  for (let hop = 0; hop < 5; hop++) {
    const headers = { 'User-Agent': 'JARVIS-Documents/2 (+shared-link reader)' };
    if (probe) headers.Range = 'bytes=0-0';
    const res = await fetch(target, { method, redirect: 'manual', signal, headers });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = new URL(res.headers.get('location') || '', target);
      if (!DOWNLOAD_HOSTS.test(next.origin)) throw new SourceError('bad_redirect', 'Redirection hors Dropbox refusée');
      target = next.toString(); continue;
    }
    if (res.status === 404 || res.status === 410) throw new SourceError('not_found', 'Fichier absent du lien partagé', { status: res.status });
    if (res.status === 403) throw new SourceError('access_denied', 'Accès refusé par Dropbox', { status: 403 });
    if (res.status === 429) throw new SourceError('rate_limited', 'Limite de téléchargement Dropbox atteinte', { status: 429, retryAfter: Number(res.headers.get('retry-after')) || 0 });
    if (!res.ok) throw new SourceError('http', 'Dropbox HTTP ' + res.status, { status: res.status });
    // An HTML page instead of a file means the link no longer serves this file (removed or blocked).
    if (/text\/html/i.test(res.headers.get('content-type') || '')) throw new SourceError('not_a_file', 'Dropbox a renvoyé une page au lieu du fichier');
    const validator = res.headers.get('etag') || res.headers.get('last-modified') || null;
    const length = Number(res.headers.get('content-length')) || null;
    if (method === 'HEAD' || probe) {
      const total = /\/(\d+)$/.exec(res.headers.get('content-range') || '');
      try { await res.body?.cancel(); } catch {}
      return { buffer: null, validator, length: total ? Number(total[1]) : length };
    }
    const buffer = await readLimited(res, maxBytes);
    return { buffer, validator, length: length ?? buffer.length };
  }
  throw new SourceError('bad_redirect', 'Trop de redirections');
}

export async function readLimited(res, maxBytes = 50 * 1024 * 1024) {
  const declared = Number(res.headers.get('content-length'));
  if (declared && declared > maxBytes) { try { await res.body?.cancel(); } catch {} throw new SourceError('too_large', `Fichier trop volumineux (${declared} octets)`); }
  const chunks = []; let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > maxBytes) throw new SourceError('too_large', 'Fichier trop volumineux');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
