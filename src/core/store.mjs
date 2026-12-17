// Document index store: metadata of every discovered item + full-text index (names, paths, content).
// SQLite (node:sqlite) with FTS5 "unicode61 remove_diacritics 2": accent- and case-insensitive.
// Stores metadata and extracted text only — never the files themselves.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const SCHEMA = `
create table if not exists entries(
  source_id text not null, path text not null, name text not null, type text not null check(type in ('file','folder')),
  ext text not null default '', size integer, modified text, content_hash text, rev text, url text,
  parent text not null default '', origin text not null,
  content_status text not null default 'pending',
  content_reason text, content_chars integer, content_version text, content_at text,
  first_seen text not null, last_seen text not null, last_changed text not null,
  primary key(source_id, path));
create index if not exists entries_parent on entries(source_id, parent);
create virtual table if not exists entries_fts using fts5(
  source_id unindexed, path unindexed, name, location, content, tokenize = "unicode61 remove_diacritics 2");
create table if not exists syncs(
  id integer primary key autoincrement, source_id text not null, mode text not null, started_at text not null,
  finished_at text, status text not null, complete integer not null default 0,
  folders_listed integer not null default 0, discovered integer not null default 0, added integer not null default 0,
  updated integer not null default 0, removed integer not null default 0, errors integer not null default 0,
  content_indexed integer not null default 0, content_failed integer not null default 0, note text);
create table if not exists sync_errors(sync_id integer not null, path text not null, code text not null, message text not null);
create table if not exists meta(key text primary key, value text not null);
create table if not exists gone(source_id text not null, path text not null, at text not null, primary key(source_id, path));
`;
// Content states: pending (not tried yet) · indexed · empty (no text, e.g. scanned PDF) · skipped
// (format without text / too large) · failed (download or parsing error) · removed rows are deleted.
export const CONTENT_STATES = ['pending', 'indexed', 'empty', 'skipped', 'failed'];

const locationOf = p => String(p).split('/').slice(0, -1).join(' / ');
const parentOf = p => String(p).split('/').slice(0, -1).join('/');

export class DocumentStore {
  constructor(file) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec('pragma journal_mode = wal; pragma busy_timeout = 5000; pragma foreign_keys = on;');
    this.db.exec(SCHEMA);
  }
  close() { this.db.close(); }
  tx(fn) {
    this.db.exec('begin immediate');
    try { const r = fn(); this.db.exec('commit'); return r; } catch (e) { this.db.exec('rollback'); throw e; }
  }
  get(sourceId, p) { return this.db.prepare('select * from entries where source_id=? and path=?').get(sourceId, p) || null; }
  all(sourceId) { return this.db.prepare('select * from entries where source_id=?').all(sourceId); }

  /** Insert or update one discovered item. Returns 'added' | 'updated' | 'unchanged'. */
  upsert(sourceId, e, now) {
    const cur = this.get(sourceId, e.path);
    const row = { name: e.name, type: e.type, ext: e.ext || '', size: e.size ?? null, modified: e.modified ?? null,
      content_hash: e.contentHash ?? null, rev: e.rev ?? null, url: e.url ?? null, origin: e.origin };
    if (!cur) {
      this.db.prepare(`insert into entries(source_id,path,name,type,ext,size,modified,content_hash,rev,url,parent,origin,
        content_status,first_seen,last_seen,last_changed) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(sourceId, e.path, row.name, row.type, row.ext, row.size, row.modified, row.content_hash, row.rev, row.url,
          parentOf(e.path), row.origin, row.type === 'folder' ? 'skipped' : 'pending', now, now, now);
      this.db.prepare('insert into entries_fts(source_id,path,name,location,content) values(?,?,?,?,?)')
        .run(sourceId, e.path, row.name, locationOf(e.path), '');
      return 'added';
    }
    // A file changed when its content identity changed (Dropbox content_hash/rev, or the HTTP validator).
    const changed = row.type !== cur.type ||
      (row.content_hash && row.content_hash !== cur.content_hash) || (row.rev && row.rev !== cur.rev) ||
      (row.modified && cur.modified && row.modified !== cur.modified) || (row.size != null && cur.size != null && row.size !== cur.size);
    this.db.prepare(`update entries set name=?,type=?,ext=?,size=coalesce(?,size),modified=coalesce(?,modified),
      content_hash=coalesce(?,content_hash),rev=coalesce(?,rev),url=coalesce(?,url),origin=?,last_seen=?,
      last_changed=case when ? then ? else last_changed end,
      content_status=case when ? and type='file' then 'pending' else content_status end
      where source_id=? and path=?`)
      .run(row.name, row.type, row.ext, row.size, row.modified, row.content_hash, row.rev, row.url,
        // A real listing outranks a snapshot; never downgrade the origin.
        cur.origin === 'api' && row.origin !== 'api' ? cur.origin : row.origin, now,
        changed ? 1 : 0, now, changed ? 1 : 0, sourceId, e.path);
    if (changed) this.db.prepare('update entries_fts set content=? where source_id=? and path=?').run('', sourceId, e.path);
    return changed ? 'updated' : 'unchanged';
  }
  touch(sourceId, p, now) { this.db.prepare('update entries set last_seen=? where source_id=? and path=?').run(now, sourceId, p); }
  /** Remove an item and, for a folder, everything below it. Returns the number of rows removed. */
  remove(sourceId, p, { tombstone = false, now = new Date().toISOString() } = {}) {
    if (tombstone) this.db.prepare('insert or replace into gone(source_id,path,at) values(?,?,?)').run(sourceId, p, now);
    const like = p.replace(/[\\%_]/g, m => '\\' + m) + '/%';
    const n = this.db.prepare(`delete from entries where source_id=? and (path=? or path like ? escape '\\')`).run(sourceId, p, like).changes;
    this.db.prepare(`delete from entries_fts where source_id=? and (path=? or path like ? escape '\\')`).run(sourceId, p, like);
    return Number(n);
  }
  /** Paths confirmed removed by the source (404) — not re-added from an old snapshot. */
  isGone(sourceId, p) { return !!this.db.prepare('select 1 from gone where source_id=? and path=?').get(sourceId, p); }
  forgetGone(sourceId, p) { this.db.prepare('delete from gone where source_id=? and path=?').run(sourceId, p); }
  setContent(sourceId, p, { status, text = '', reason = null, version = null, now, size }) {
    this.db.prepare(`update entries set content_status=?,content_reason=?,content_chars=?,content_version=?,content_at=?,
      size=coalesce(size,?) where source_id=? and path=?`)
      .run(status, reason, status === 'indexed' ? text.length : null, version, now, size ?? null, sourceId, p);
    this.db.prepare('update entries_fts set content=? where source_id=? and path=?').run(status === 'indexed' ? text : '', sourceId, p);
  }

  children(sourceId, parent) {
    return this.db.prepare(`select * from entries where source_id=? and parent=? order by type desc, name collate nocase`).all(sourceId, parent || '');
  }
  pendingContent(sourceId, limit) {
    return this.db.prepare(`select * from entries where source_id=? and type='file' and content_status='pending' order by path limit ?`).all(sourceId, limit);
  }

  /** Full-text search. Each word must match (prefix), in the name, the folders or the content. */
  search(q, { sourceIds = null, limit = 50, offset = 0, scope = 'all' } = {}) {
    const words = String(q || '').normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 12);
    if (!words.length) return { total: 0, results: [] };
    const cols = scope === 'names' ? '{name location}' : '{name location content}';
    const match = words.map(w => `${cols} : "${w.replace(/"/g, '""')}"*`).join(' AND ');
    const filter = sourceIds?.length ? ` and f.source_id in (${sourceIds.map(() => '?').join(',')})` : '';
    const args = [match, ...(sourceIds || [])];
    const total = Number(this.db.prepare(`select count(*) n from entries_fts f where entries_fts match ?${filter}`).get(...args).n);
    const rows = this.db.prepare(`select e.*, bm25(entries_fts, 0, 0, 10.0, 4.0, 1.0) as score,
        highlight(entries_fts, 2, '\u0001', '\u0002') as hl_name,
        snippet(entries_fts, 4, '\u0001', '\u0002', '…', 18) as snip
      from entries_fts f join entries e on e.source_id=f.source_id and e.path=f.path
      where entries_fts match ?${filter} order by score limit ? offset ?`).all(...args, limit, offset);
    return { total, results: rows.map(r => {
      const inName = r.hl_name.includes('\u0001');
      const inContent = r.snip.includes('\u0001') && !inName;
      return { ...r, match: inName ? 'name' : inContent ? 'content' : 'path', snippet: inContent ? r.snip : '' };
    }) };
  }

  counts(sourceId) {
    const r = this.db.prepare(`select count(*) discovered,
      sum(type='file') files, sum(type='folder') folders,
      sum(type='file' and content_status='indexed') content_indexed,
      sum(type='file' and content_status='pending') content_pending,
      sum(type='file' and content_status='empty') content_empty,
      sum(type='file' and content_status='skipped') content_skipped,
      sum(type='file' and content_status='failed') content_failed,
      sum(origin='api') from_api, sum(origin='snapshot') from_snapshot
      from entries where source_id=?`).get(sourceId);
    return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v || 0)]));
  }
  startSync(sourceId, mode, now) {
    return Number(this.db.prepare(`insert into syncs(source_id,mode,started_at,status) values(?,?,?,'running')`).run(sourceId, mode, now).lastInsertRowid);
  }
  finishSync(id, fields) {
    const keys = Object.keys(fields);
    this.db.prepare(`update syncs set ${keys.map(k => k + '=?').join(',')} where id=?`).run(...keys.map(k => fields[k]), id);
  }
  syncError(id, p, code, message) {
    this.db.prepare('insert into sync_errors(sync_id,path,code,message) values(?,?,?,?)').run(id, p, code, String(message).slice(0, 300));
  }
  lastSync(sourceId, { finished = false } = {}) {
    return this.db.prepare(`select * from syncs where source_id=? ${finished ? "and status!='running'" : ''} order by id desc limit 1`).get(sourceId) || null;
  }
  syncErrors(id, limit = 50) { return this.db.prepare('select path,code,message from sync_errors where sync_id=? limit ?').all(id, limit); }
}
