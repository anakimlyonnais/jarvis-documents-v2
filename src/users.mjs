// Standalone access keys. Only SHA-256 hashes are stored (data/users.json); the key is shown once.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';

const sha = s => createHash('sha256').update(s).digest();
export class Users {
  constructor(dataDir) { this.file = path.join(dataDir, 'users.json'); mkdirSync(dataDir, { recursive: true }); }
  list() { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')).users || [] : []; }
  save(users) { const tmp = this.file + '.tmp'; writeFileSync(tmp, JSON.stringify({ users }, null, 2), { mode: 0o600 }); renameSync(tmp, this.file); }
  add(id, { admin = false } = {}) {
    if (!/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(id)) throw new Error('Identifiant invalide');
    const key = 'jdk_' + randomBytes(24).toString('base64url');
    const users = this.list().filter(u => u.id !== id);
    users.push({ id, admin: !!admin, keySha256: sha(key).toString('hex'), createdAt: new Date().toISOString() });
    this.save(users);
    return key;
  }
  remove(id) { const u = this.list(); this.save(u.filter(x => x.id !== id)); return u.length !== this.list().length; }
  check(key) {
    if (typeof key !== 'string' || !key.startsWith('jdk_')) return null;
    const h = sha(key);
    for (const u of this.list()) {
      const ref = Buffer.from(u.keySha256, 'hex');
      if (ref.length === h.length && timingSafeEqual(ref, h)) return { id: u.id, admin: !!u.admin };
    }
    return null;
  }
  /** Authorization: Bearer <key>. */
  authorize(req) { const m = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') || ''); return m ? this.check(m[1]) : null; }
}
