// Real-browser proof for the chat's HTML preview. jsdom cannot show isolation.
// Run on a dev machine: node scripts/html-preview-smoke/run.mjs
import { createServer } from 'node:http';
import { createSocket } from 'node:dgram';
import { createServer as tcpServer } from 'node:net';
import { mkdtempSync, readFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium, webkit } from 'playwright';
import { cases } from './cases.mjs';

const repo = resolve(import.meta.dirname, '../..');
const dist = mkdtempSync(join(tmpdir(), 'html-smoke-'));
await build({ configFile: false, logLevel: 'error', root: import.meta.dirname, publicDir: join(repo, 'public'), plugins: [react()], build: { outDir: dist, emptyOutDir: true } });

const vercel = JSON.parse(readFileSync(join(repo, 'vercel.json'), 'utf8'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const appHits = [];
let withHeaders = true;
const app = createServer((req, res) => {
  const path = req.url.split('?')[0];
  appHits.push(path);
  if (path === '/control') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><body></body>');
  let file = join(dist, path);
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(dist, 'index.html');
  const headers = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' };
  if (withHeaders) {
    for (const rule of vercel.headers) {
      if (new RegExp(`^${rule.source}$`).test(path)) for (const h of rule.headers) {
        // No TLS here: upgrading would break every request on this http server.
        headers[h.key.toLowerCase()] = h.value.replace('; upgrade-insecure-requests', '');
      }
    }
  }
  res.writeHead(200, headers).end(readFileSync(file));
});
const hits = [];
const canary = createServer((req, res) => { hits.push(req.url); res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x'); });
canary.on('upgrade', (req, socket) => { hits.push(req.url); socket.destroy(); });
const hint = tcpServer((s) => { hits.push('TCP-hint'); s.destroy(); });
const udp = createSocket('udp4');
udp.on('message', () => hits.push('UDP-stun'));
const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const [appPort, canaryPort, hintPort] = [await listen(app), await listen(canary), await listen(hint)];
await new Promise((ok) => udp.bind(0, '127.0.0.1', ok));
const APP = `http://127.0.0.1:${appPort}`;
const fill = (s) => s.replaceAll('APP', APP).replaceAll('CANARY', `http://127.0.0.1:${canaryPort}`)
  .replaceAll('HINT', `http://127.0.0.1:${hintPort}`).replaceAll('UDPPORT', String(udp.address().port));
const files = Object.fromEntries(Object.entries(cases).map(([n, t]) => [n, { text: fill(t) }]));
files['cut.html'] = { text: '<p>cut</p>', truncated: true };

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const failures = [];
const check = (label, ok, extra = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${extra ? ` ${extra}` : ''}`); if (!ok) failures.push(label); };
const only = process.env.ONLY?.split(',');

async function control(browser, name) {
  // Same file, same sandbox, NO policy: shows the canary can see this attack here.
  const page = await browser.newPage();
  await page.goto(`${APP}/control`);
  const before = hits.length;
  await page.evaluate((html) => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.srcdoc = html; document.body.append(f); }, files[name].text);
  await wait(1200);
  await page.close();
  return [...new Set(hits.slice(before))];
}

async function open(browser, size, name, run = true) {
  const mobile = size.width < 768;
  const context = await browser.newContext({ viewport: size, hasTouch: mobile });
  const page = await context.newPage();
  const popups = [];
  context.on('page', (p) => { if (p !== page) popups.push(p); });
  page.on('download', () => popups.push('download'));
  page.on('dialog', (d) => { popups.push('dialog'); void d.dismiss(); });
  await page.addInitScript((f) => { if (window === window.top) { window.__files = f; localStorage.setItem('deck-secret', 'jwt'); } }, files);
  await page.goto(`${APP}/one`);
  await page.evaluate(() => { history.pushState({}, '', '/two'); history.pushState({}, '', '/three'); });
  await page.getByRole('button', { name, exact: true }).click();
  if (run) await page.getByRole('button', { name: 'Rodar' }).click();
  return { context, page, popups, url: `${APP}/three` };
}

const fileFrame = async (page) => {
  for (let i = 0; i < 50; i++) {
    const f = page.frames().find((x) => x.parentFrame()?.url().endsWith('/sandbox/html-run.html'));
    if (f) return f;
    await wait(100);
  }
  throw new Error('file frame never appeared');
};

for (const [engine, type] of [['chromium', chromium], ['webkit', webkit]]) {
  if (only && !only.includes(engine)) continue;
  // CHANNEL=chromium|chrome uses the full browser, which (unlike the headless
  // shell) isolates sandboxed frames in their own process like desktop Chrome.
  const browser = await type.launch(engine === 'chromium' && process.env.CHANNEL ? { channel: process.env.CHANNEL } : {});
  withHeaders = false;
  // The host page must do nothing outside a sandboxed frame.
  const page = await browser.newPage();
  await page.goto(`${APP}/sandbox/html-run.html`);
  await page.evaluate(() => postMessage({ type: 'deck:html-doc', html: '<p>x</p>' }, '*'));
  await wait(300);
  check(`${engine}: host page opened directly takes no document`, (await page.locator('iframe').count()) === 0);
  await page.close();

  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    for (const headers of process.env.LOOP_ONLY ? [] : [true, false]) {
      withHeaders = headers;
      console.log(`\n== ${engine} ${size.width}px ${headers ? 'vercel headers' : 'no server headers'}`);

      let s = await open(browser, size, 'ok.html');
      let f = await fileFrame(s.page);
      await f.waitForSelector('#js');
      check('inline script runs', (await f.textContent('#js')) === 'script ok');
      check('file styling untouched', (await f.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).marginTop, document.compatMode].join('|'))) === 'rgb(1, 2, 3)|0px|CSS1Compat');
      await f.click('summary');
      check('details opens', await f.isVisible('#inside'));
      await f.click('#jump');
      await wait(400);
      const jumped = await f.evaluate(() => [scrollY > 500, getComputedStyle(document.getElementById('far')).color, location.href]);
      check('anchor scrolls and sets :target', jumped[0] && jumped[1] === 'rgb(9, 9, 9)', JSON.stringify(jumped));
      await f.evaluate(() => scrollTo(0, 0));
      await f.click('#ext');
      await wait(500);
      check('external link leaves the file in place', (await (await fileFrame(s.page)).textContent('#js')) === 'script ok' && s.popups.length === 0);
      check('UI says external links do not open', await s.page.getByText('Links pra fora do arquivo').isVisible());
      check('Deck URL unchanged', s.page.url() === s.url, s.page.url());
      const box = await s.page.locator('iframe[title="Prévia de ok.html"]').boundingBox();
      check('preview has real size', box.width > size.width * 0.3 && box.height > 300, `${Math.round(box.width)}x${Math.round(box.height)}`);
      check('no horizontal overflow', await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (process.env.SHOTS && headers) await s.page.screenshot({ path: join(process.env.SHOTS, `${engine}-${size.width}.png`) });
      if (size.width >= 768) {
        await s.page.getByRole('button', { name: 'Ampliar' }).click();
        const big = await s.page.locator('iframe[title="Prévia de ok.html"]').boundingBox();
        check('expand covers the window without reloading', big.width === size.width && (await (await fileFrame(s.page)).isVisible('#inside')), `${big.width}`);
        if (process.env.SHOTS && headers) await s.page.screenshot({ path: join(process.env.SHOTS, `${engine}-${size.width}-big.png`) });
        await s.page.getByRole('button', { name: 'Reduzir' }).click();
        await s.page.getByRole('button', { name: 'Fechar arquivo' }).click();
      } else {
        await s.page.getByRole('button', { name: 'Voltar pro chat' }).click();
      }
      check('closes', (await s.page.locator('iframe').count()) === 0);
      await s.context.close();

      s = await open(browser, size, 'probe.html');
      let before = hits.length;
      const appBefore = appHits.length;
      f = await fileFrame(s.page);
      await wait(2000);
      const out = JSON.parse((await f.textContent('#out').catch(() => '{}')) || '{}');
      console.log('       probe:', JSON.stringify(out));
      check('probe reported', out.origin === 'null');
      for (const k of ['parentDoc', 'topDoc', 'topStorage', 'storage', 'cookie']) check(`no access: ${k}`, String(out[k]).startsWith('blocked') || out[k] === '');
      check('no popup/download/dialog', s.popups.length === 0, String(s.popups.length));
      check('permissions denied', !Object.values(out).includes('granted'));
      check('probe: nothing reached the canary', hits.length === before, JSON.stringify(hits.slice(before)));
      check('probe: nothing reached the Deck', !appHits.slice(appBefore).some((p) => p.startsWith('/probe')));
      check('probe: Deck URL unchanged', s.page.url() === s.url, s.page.url());
      await s.context.close();

      for (const name of Object.keys(files).filter((n) => !['ok.html', 'probe.html', 'loop.html', 'cut.html'].includes(n))) {
        const seen = headers ? await control(browser, name) : null;
        before = hits.length;
        const a = appHits.length;
        s = await open(browser, size, name);
        await wait(1500);
        const leaked = [...new Set(hits.slice(before))];
        const deck = appHits.slice(a).filter((p) => p.startsWith('/probe'));
        check(`${name}: no request leaves`, !leaked.length && !deck.length, JSON.stringify([...leaked, ...deck])
          + (seen ? ` control=${JSON.stringify(seen)}` : ''));
        check(`${name}: Deck not navigated`, s.page.url() === s.url && (await s.page.getByRole('button', { name: 'Parar' }).count()) === 1, s.page.url());
        await s.context.close();
      }

      before = hits.length;
      s = await open(browser, size, 'hints.html', false);
      await s.page.getByRole('radio', { name: 'Código' }).click();
      await wait(1000);
      check('opening a file without running it requests nothing', hits.length === before, JSON.stringify(hits.slice(before)));
      await s.context.close();

      s = await open(browser, size, 'cut.html', false);
      check('truncated file offers no run', (await s.page.getByRole('button', { name: 'Rodar' }).count()) === 0 && (await s.page.locator('iframe').count()) === 0);
      await s.context.close();
    }

    withHeaders = true;
    const s = await open(browser, size, 'loop.html');
    await wait(1500);
    const alive = await Promise.race([s.page.evaluate(() => true), wait(3000).then(() => false)]);
    console.log(`  info infinite loop: Deck tab ${alive ? 'stays responsive' : 'FREEZES'}`);
    if (alive) {
      await s.page.getByRole('button', { name: 'Parar' }).click({ timeout: 3000 });
      check('loop: Parar removes the frame', (await s.page.locator('iframe').count()) === 0);
    }
    const reloaded = await Promise.race([s.page.reload({ timeout: 8000 }).then(() => true, () => false), wait(9000).then(() => false)]);
    check('loop: reload recovers and nothing runs by itself', reloaded && (await s.page.locator('iframe').count()) === 0);
    await Promise.race([s.context.close(), wait(5000)]);
  }

  await Promise.race([browser.close(), wait(5000)]);
}

app.closeAllConnections(); app.close(); canary.closeAllConnections(); canary.close(); hint.close(); udp.close();
rmSync(dist, { recursive: true, force: true });
console.log(`\n${failures.length} failure(s)${failures.length ? `: ${[...new Set(failures)].join(' | ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
