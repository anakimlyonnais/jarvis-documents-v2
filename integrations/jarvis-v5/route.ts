import { getChatGPTUser } from '@/app/chatgpt-auth';
import { env, runtimeKind } from '@/runtime/environment';
import { DocumentStore } from '@/modules/jarvis-documents/src/core/store.mjs';
import { createDocumentsHandler } from '@/modules/jarvis-documents/src/core/handler.mjs';
import { buildSnapshot } from '@/modules/jarvis-documents/src/core/snapshot.mjs';
import { validateConfig } from '@/modules/jarvis-documents/src/config.mjs';
import defaults from '@/modules/jarvis-documents/config/default.json' with { type: 'json' };
import seed from '@/modules/jarvis-documents/seed/wfg-snapshot.json' with { type: 'json' };
import path from 'node:path';

// JARVIS Documents service (module jarvis-documents) on JARVIS's own origin, owner only.
// The index lives in $JARVIS_DATA_DIR/documents/documents.sqlite (metadata + extracted text,
// never the files). Without a Dropbox app token (JARVIS_DOCUMENTS_DROPBOX_TOKEN) the known
// names come from the verified public snapshot (seed/wfg-snapshot.json) and the index is
// reported as partial.
type Handler = { handle(req: Request): Promise<Response>; startSync(s: unknown): Promise<unknown> };
type Holder = { handler?: Handler; timer?: ReturnType<typeof setInterval> };
const holder: Holder = ((globalThis as Record<string, unknown>).__jarvisDocuments ||= {}) as Holder;

async function owner(): Promise<{ id: string; admin: boolean } | null> {
  const user = await getChatGPTUser();
  if (!user) return null;
  const email = env.JARVIS_OWNER_EMAIL?.trim().toLowerCase() || '';
  const localOwner = runtimeKind() === 'local' && user.userId === 'jarvis-local-owner';
  if (!localOwner && (!email || user.email.trim().toLowerCase() !== email)) return null;
  return { id: user.userId, admin: true };
}

function handler(): Handler {
  if (holder.handler) return holder.handler;
  const dataDir = process.env.JARVIS_DATA_DIR || path.resolve('data');
  const config = validateConfig({ ...defaults, dataDir: path.join(dataDir, 'documents') }, dataDir);
  const store = new DocumentStore(path.join(config.dataDir, 'documents.sqlite'));
  const wfg = config.sources[0];
  const snapshot = buildSnapshot([seed], wfg.url);
  const h: Handler = createDocumentsHandler({
    store, sources: config.sources, env: process.env,
    authorize: owner,
    snapshotFor: async (s: { id: string }) => (s.id === wfg.id ? snapshot : null),
    syncOptions: { contentLimit: config.sync.contentPerRun, recheckLimit: config.sync.recheckPerRun, delayMs: config.sync.delayMs },
    log: (m: string) => console.log('[documents]', m),
  });
  holder.handler = h;
  // Local runtime: keep the index fresh in the background (first run shortly after start).
  if (runtimeKind() === 'local' && !holder.timer && Number(config.sync.intervalMinutes) > 0) {
    const tick = () => { for (const s of config.sources) h.startSync(s).catch(e => console.error('[documents] sync', e)); };
    setTimeout(tick, 30_000).unref?.();
    holder.timer = setInterval(tick, Number(config.sync.intervalMinutes) * 60_000);
    holder.timer.unref?.();
  }
  return h;
}

export async function GET(req: Request) { return handler().handle(req); }
export async function POST(req: Request) { return handler().handle(req); }
