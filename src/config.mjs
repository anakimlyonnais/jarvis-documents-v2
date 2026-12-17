// Configuration: config/default.json, overridden by $JARVIS_DOCUMENTS_CONFIG (a JSON file) when set.
// Secrets never live in configuration: a source names the environment variable holding its token.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSharedLink } from './core/dropbox.mjs';

export const MODULE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ID = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function validateConfig(c, baseDir = MODULE_DIR) {
  const errors = [];
  if (!Array.isArray(c.sources) || !c.sources.length) errors.push('sources : au moins une source est requise');
  const ids = new Set();
  for (const [i, s] of (c.sources || []).entries()) {
    const at = `sources[${i}]`;
    if (!ID.test(s.id || '')) errors.push(`${at}.id invalide`);
    if (ids.has(s.id)) errors.push(`${at}.id en double`); ids.add(s.id);
    if (s.kind !== 'dropbox-shared-link') errors.push(`${at}.kind non pris en charge : ${s.kind}`);
    if (!isSharedLink(s.url)) errors.push(`${at}.url : lien partagé Dropbox attendu`);
    if (!(s.access === 'all-users' || s.access === 'admins' || Array.isArray(s.access))) errors.push(`${at}.access invalide`);
    if (s.credentialEnv && !/^[A-Z][A-Z0-9_]{2,63}$/.test(s.credentialEnv)) errors.push(`${at}.credentialEnv invalide`);
    if (s.snapshot && !Array.isArray(s.snapshot)) errors.push(`${at}.snapshot doit être une liste de fichiers`);
  }
  if (errors.length) { const e = new Error('Configuration invalide :\n- ' + errors.join('\n- ')); e.errors = errors; throw e; }
  return { ...c, dataDir: path.resolve(baseDir, c.dataDir || './data'),
    sources: c.sources.map(s => ({ title: s.id, credentialEnv: 'JARVIS_DOCUMENTS_DROPBOX_TOKEN', ...s,
      snapshot: (s.snapshot || []).map(f => path.resolve(baseDir, f)) })) };
}

// Environment overrides for the listener: JARVIS_DOCUMENTS_HOST, JARVIS_DOCUMENTS_PORT.
function listenFromEnv(c, env) {
  const port = Number(env.JARVIS_DOCUMENTS_PORT);
  return { ...c, listen: { ...c.listen, ...(env.JARVIS_DOCUMENTS_HOST ? { host: env.JARVIS_DOCUMENTS_HOST } : {}),
    ...(Number.isInteger(port) && port > 0 && port < 65536 ? { port } : {}) } };
}

export function loadConfig(env = process.env) {
  const base = JSON.parse(readFileSync(path.join(MODULE_DIR, 'config/default.json'), 'utf8'));
  const file = env.JARVIS_DOCUMENTS_CONFIG;
  if (!file) return listenFromEnv(validateConfig(base), env);
  if (!existsSync(file)) throw new Error('Fichier de configuration introuvable : ' + file);
  const over = JSON.parse(readFileSync(file, 'utf8'));
  // Paths inherited from default.json stay relative to the module; only those the override sets are
  // relative to the override file.
  base.dataDir = path.resolve(MODULE_DIR, base.dataDir || './data');
  base.sources = base.sources.map(s => ({ ...s, snapshot: (s.snapshot || []).map(f => path.resolve(MODULE_DIR, f)) }));
  return listenFromEnv(validateConfig({ ...base, ...over, sync: { ...base.sync, ...over.sync }, listen: { ...base.listen, ...over.listen } }, path.dirname(path.resolve(file))), env);
}
