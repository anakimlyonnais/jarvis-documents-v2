#!/usr/bin/env node
// jarvis-documents <command>
//   check                     validate the configuration
//   sync [source]             run one synchronisation now and print the report
//   status                    counts and last synchronisation of every source
//   search <words…>           search names, folders and content
//   user-add <id> [--admin]   create an access key (printed once)
//   user-remove <id>
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { DocumentStore } from './core/store.mjs';
import { syncSource, credentialFor } from './core/sync.mjs';
import { loadSnapshot } from './core/snapshot.mjs';
import { Users } from './users.mjs';

const [cmd, ...args] = process.argv.slice(2);
const config = loadConfig();
const open = () => new DocumentStore(path.join(config.dataDir, 'documents.sqlite'));
const out = v => console.log(JSON.stringify(v, null, 2));

if (cmd === 'check') out({ ok: true, dataDir: config.dataDir, sources: config.sources.map(s => ({ id: s.id, title: s.title, access: s.access,
  token: credentialFor(s) ? 'présent' : `absent (${s.credentialEnv})`, snapshot: s.snapshot.length })) });
else if (cmd === 'sync') {
  const store = open();
  for (const s of config.sources.filter(s => !args[0] || s.id === args[0])) {
    const r = await syncSource({ store, source: s, token: credentialFor(s), snapshot: s.snapshot.length ? await loadSnapshot(s.snapshot, s.url) : null,
      contentLimit: Number(process.env.CONTENT_LIMIT) || config.sync.contentPerRun, recheckLimit: config.sync.recheckPerRun, delayMs: config.sync.delayMs,
      log: m => process.stderr.write(m + '\n') });
    out({ source: s.id, ...r, counts: store.counts(s.id) });
  }
  store.close();
} else if (cmd === 'status') { const store = open(); out(config.sources.map(s => ({ id: s.id, counts: store.counts(s.id), last: store.lastSync(s.id) }))); store.close(); }
else if (cmd === 'search') { const store = open(); const r = store.search(args.join(' '), { limit: 20 });
  out({ total: r.total, results: r.results.map(x => ({ path: x.path, match: x.match, snippet: x.snippet.replace(/[\u0001\u0002]/g, '') })) }); store.close(); }
else if (cmd === 'user-add' && args[0]) { const key = new Users(config.dataDir).add(args[0], { admin: args.includes('--admin') }); console.log(`Clé d’accès de ${args[0]} (affichée une seule fois) :\n${key}`); }
else if (cmd === 'user-remove' && args[0]) out({ removed: new Users(config.dataDir).remove(args[0]) });
else { console.error('Usage : jarvis-documents check | sync [source] | status | search <mots> | user-add <id> [--admin] | user-remove <id>'); process.exit(2); }
