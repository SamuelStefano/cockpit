// Acceptance check against a real local file (never committed, never captured):
//   npx tsx scripts/html-preview-smoke/sample.mjs /path/to/file.html
import { readFileSync, mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium, webkit } from 'playwright';
import { redactSecrets } from '../../server/redact-secrets.ts';

const text = readFileSync(process.argv[2], 'utf8');
console.log('redaction changes the file:', redactSecrets(text) !== text);
const repo = resolve(import.meta.dirname, '../..');
const dist = mkdtempSync(join(tmpdir(), 'html-sample-'));
await build({ configFile: false, logLevel: 'error', root: import.meta.dirname, publicDir: join(repo, 'public'), plugins: [react()], build: { outDir: dist, emptyOutDir: true } });
const app = createServer((req, res) => {
  let file = join(dist, req.url.split('?')[0]);
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  res.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.css': 'text/css' }[extname(file)] ?? 'text/html' }).end(readFileSync(file));
});
await new Promise((ok) => app.listen(0, '127.0.0.1', ok));
for (const type of [chromium, webkit]) {
  const browser = await type.launch();
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await page.addInitScript((t) => { if (window === window.top) window.__files = { 'sample.html': { text: t } }; }, text);
    await page.goto(`http://127.0.0.1:${app.address().port}/`);
    await page.getByRole('button', { name: 'sample.html', exact: true }).click();
    await page.getByRole('button', { name: 'Rodar' }).click();
    await page.frameLocator('iframe').frameLocator('iframe').locator('body').waitFor();
    const f = page.frames().find((x) => x.parentFrame()?.url().endsWith('/sandbox/html-run.html'));
    await f.waitForLoadState();
    const info = await f.evaluate(() => ({ sheets: document.styleSheets.length, details: document.querySelectorAll('details').length, anchors: document.querySelectorAll('a[href^="#"]').length, overflow: document.documentElement.scrollWidth > innerWidth }));
    let toggled = 0;
    for (const s of await f.locator('details > summary').all()) {
      if (!(await s.isVisible())) continue;
      const before = await s.evaluate((el) => el.parentElement.open);
      await s.click();
      if ((await s.evaluate((el) => el.parentElement.open)) !== before) toggled++;
    }
    let anchored = 'none';
    const a = f.locator('a[href^="#"]').first();
    if (await a.count()) { await a.click(); anchored = await f.evaluate(() => location.href); }
    console.log(type.name(), width, JSON.stringify({ ...info, toggled, anchored }));
    await page.close();
  }
  await browser.close();
}
app.closeAllConnections(); app.close();
rmSync(dist, { recursive: true, force: true });
