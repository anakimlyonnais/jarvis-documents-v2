// Standalone Documents web app in Chromium, served by src/server.mjs with its strict CSP.
// Skipped when Playwright/Chromium is not available on the machine running the tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from '../src/server.mjs';
import { validateConfig } from '../src/config.mjs';
import { docx, pdf, LINK, fakeDropbox } from './fixtures.mjs';

let chromium = null;
for (const base of [process.env.PLAYWRIGHT_FROM, process.env.HOME + '/jarvis-ui-revamp-toolkit/tooling/package.json', import.meta.url].filter(Boolean)) {
  try { chromium = createRequire(base)('playwright').chromium; break; } catch {}
}
import { statSync } from 'node:fs';
const exe = ['/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium', '/opt/pw-browsers/chromium'].find(p => { try { return statSync(p); } catch { return false; } });

test('standalone app: key login, strict CSP, service search, PDF preview, authenticated download', { skip: !chromium && 'Playwright absent', timeout: 120000 }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'jdocs-ui-'));
  const tree = new Map([['Guides', { type: 'folder' }], ['Guides/Prime.pdf', { type: 'file', data: pdf('Indice de prime garantie') }],
    ['Guides/Réclamation.docx', { type: 'file', data: docx(['Formulaire bénéficiaire']) }]]);
  const config = validateConfig({ dataDir: dir, listen: { host: '127.0.0.1', port: 0 }, sync: { intervalMinutes: 0, contentPerRun: 10, recheckPerRun: 5, delayMs: 0 },
    sources: [{ id: 'wfg', title: 'WFG', kind: 'dropbox-shared-link', url: LINK, access: 'all-users', credentialEnv: 'TEST_TOKEN' }] });
  const app = await createServer(config, { fetch: fakeDropbox(tree).fetch, env: { TEST_TOKEN: 'tok' } });
  const key = app.users.add('lecteur');
  await app.docs.startSync(config.sources[0]);
  const a = await app.listen(); const base = `http://127.0.0.1:${a.port}/`;
  const browser = await chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
  try {
    const ctx = await browser.newContext({ acceptDownloads: true });
    const page = await ctx.newPage(); const errors = [], csp = [], foreign = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (/Content Security Policy/i.test(m.text())) csp.push(m.text()); });
    page.on('request', r => { if (!r.url().startsWith(base) && !/^(data|blob):/.test(r.url())) foreign.push(r.url()); });
    await page.goto(base);
    await page.fill('#key', 'jdk_wrong'); await page.click('#login button[type=submit]');
    await page.locator('#loginError', { hasText: 'Clé refusée.' }).waitFor();
    await page.fill('#key', key); await page.click('#login button[type=submit]');
    await page.waitForSelector('[data-provider="api"]');
    assert.match(await page.locator('.jv-docs-meta').innerText(), /2 fichiers · 1 dossiers · contenu indexé : 2\/2[\s\S]*Index complet/);
    assert.equal(await page.locator('.jv-docs-meta').getByText('Synchroniser').count(), 0, 'reader cannot sync');
    await page.locator('.jv-docs-find input').fill('beneficiaire');
    await page.locator('.jv-docs-hit', { hasText: 'Réclamation.docx' }).waitFor();
    await page.locator('.jv-docs-find input').fill('prime');
    await page.locator('.jv-docs-hit', { hasText: 'Prime.pdf' }).click();
    await page.waitForFunction(() => { const c = document.querySelector('canvas.jv-pdf-page'); return c && c.width > 0; }, null, { timeout: 20000 });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.jv-preview').getByRole('button', { name: 'Télécharger' }).click()]);
    assert.equal(dl.suggestedFilename(), 'Prime.pdf');
    assert.deepEqual(csp, []); assert.deepEqual(foreign, []); assert.deepEqual(errors, []);
  } finally { await browser.close(); await app.close(); rmSync(dir, { recursive: true, force: true }); }
});
