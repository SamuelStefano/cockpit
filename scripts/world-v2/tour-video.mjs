import { chromium } from 'playwright';
import { spawn, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync } from 'node:fs';

const home = mkdtempSync('/tmp/th-'), out = mkdtempSync('/tmp/tv-');
execSync("sed -i 's/127.0.0.1:7777/127.0.0.1:7797/' vite.config.ts");
const env = { ...process.env, HOME: home, COCKPIT_PORT: '7797', COCKPIT_TOKEN: '', npm_config_cache: out + '/npm' };
const run = (a) => spawn('npx', a, { env, stdio: 'ignore', detached: true });
const procs = [run(['tsx', 'server/index.ts']), run(['vite', '--port', '5183'])];
const size = { width: 960, height: 600 };
const parts = [], errors = [];
const send = (file, name) => process.env.UP && execSync(`curl -sf -T ${file} ${process.env.UP}/${name}`);

const hold = async (page, key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(400); };
const caption = (page, text) => page.evaluate((t) => {
  document.querySelector('#tour-cap')?.remove();
  const d = document.createElement('div');
  d.id = 'tour-cap'; d.textContent = t;
  d.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);padding:8px 16px;background:#000d;color:#fff;font:700 18px sans-serif;border-radius:8px;z-index:9999;pointer-events:none;white-space:nowrap';
  document.body.append(d);
}, text);

async function segment(browser, id, query, text, act) {
  const dir = mkdtempSync(`${out}/${id}-`);
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir, size } });
  const page = await ctx.newPage();
  await page.addInitScript(() => setInterval(() => {
    for (const el of document.querySelectorAll('body *')) {
      const t = el.textContent ?? '';
      if (t.startsWith('Máquina com problema') && t.length < 160) { el.style.visibility = 'hidden'; if ((el.parentElement?.textContent?.length ?? 999) < 160) el.parentElement.style.visibility = 'hidden'; }
    }
  }, 100));
  page.on('pageerror', (e) => errors.push(`${id}: ${e.message}`));
  const t0 = Date.now();
  let skip = 0, ok = true;
  try {
    await page.goto(`http://127.0.0.1:5183/equipe/mundo?${query}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-world-ready="1"]', { timeout: 60000 });
    await page.waitForTimeout(2500);
    await caption(page, text);
    skip = (Date.now() - t0) / 1000 - 0.5;
    await act(page);
    await page.waitForTimeout(800);
  } catch (e) { ok = false; errors.push(`${id}: ${e.message.split('\n')[0]}`); }
  await page.screenshot({ path: `${out}/${id}.png` });
  await ctx.close();
  send(`${out}/${id}.png`, `${id}.png`);
  if (!ok) return;
  const webm = `${dir}/${readdirSync(dir).find((f) => f.endsWith('.webm'))}`;
  execSync(`ffmpeg -loglevel error -y -ss ${Math.max(0, skip)} -i ${webm} -vf "fps=25,scale=960:600" -c:v libx264 -pix_fmt yuv420p -crf 24 -an ${out}/${id}.mp4`);
  parts.push(`file '${out}/${id}.mp4'`);
}

try {
  await new Promise((r) => setTimeout(r, 12000));
  const browser = await chromium.launch();

  await segment(browser, 'painel', 'demo=1&v2=1&mode=avatar&panel=live&at=50,32', 'Painel da empresa (dados de exemplo)', async (page) => {
    await page.waitForTimeout(2500); await hold(page, 'ArrowUp', 1200); await hold(page, 'ArrowDown', 1200);
    await page.getByRole('button', { name: 'Modo Deus' }).click(); await page.waitForTimeout(2500);
  });

  await segment(browser, 'carro', 'demo=1&v2=1&mode=avatar', 'Carro: chamar, entrar (E), dirigir, sair', async (page) => {
    await page.getByRole('button', { name: 'Chamar carro' }).click(); await page.waitForTimeout(1500);
    await page.keyboard.press('e'); await page.waitForTimeout(600);
    for (const [k, ms] of [['ArrowRight', 1300], ['ArrowDown', 1300], ['ArrowLeft', 1500], ['ArrowUp', 1200]]) await hold(page, k, ms);
    await page.keyboard.press('e'); await page.waitForTimeout(900);
  });

  for (const [id, at, key, text] of [['parede-esq', '17,22', 'd', 'Colisão: parede esquerda da Casa Deck'], ['parede-dir', '32,22', 'a', 'Colisão: parede direita da Casa Deck'], ['porta', '25,30', 'w', 'Colisão: a porta deixa entrar']]) {
    await segment(browser, id, `demo=1&v2=1&mode=avatar&at=${at}`, text, async (page) => {
      await hold(page, key, 2200); await hold(page, key, 600);
    });
  }

  await segment(browser, 'computador', 'demo=0&mode=god', 'Computador: clique abre um chat novo', async (page) => {
    const m = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8'));
    const all = []; const walk = (l) => l.forEach((x) => { all.push(...(x.objects ?? [])); walk(x.layers ?? []); }); walk(m.layers);
    const W = m.width * 32, H = m.height * 32;
    const free = all.filter((o) => o.properties?.some((p) => p.value === 'pc') && !o.properties.some((p) => p.name === 'bot'));
    free.sort((a, b) => Math.hypot(a.x - W / 2, a.y - H / 2) - Math.hypot(b.x - W / 2, b.y - H / 2));
    const t = { x: Math.floor(free[0].x / 32) * 32 + 16, y: Math.floor(free[0].y / 32) * 32 - 5 };
    const mini = await page.locator('[data-world-minimap]').boundingBox();
    await page.mouse.click(mini.x + (t.x / W) * mini.width, mini.y + (t.y / H) * mini.height);
    await page.waitForTimeout(1500);
    const host = await page.locator('[data-world-ready] > div').first().boundingBox();
    const cx = host.x + host.width / 2 - 25, cy = host.y + host.height / 2 - 31;
    await page.mouse.move(cx, cy, { steps: 20 });
    await page.evaluate(([x, y]) => { const d = document.createElement('div'); d.style.cssText = `position:fixed;left:${x - 14}px;top:${y - 14}px;width:28px;height:28px;border:3px solid #ff4fd8;border-radius:50%;pointer-events:none;z-index:999`; document.body.append(d); setTimeout(() => d.remove(), 1200); }, [cx, cy]);
    await page.waitForTimeout(1300);
    await page.mouse.click(cx, cy); await page.waitForTimeout(3000);
    const path = new URL(page.url()).pathname;
    console.log('computer url', path);
    if (path.endsWith('/mundo')) throw new Error('computer click did not leave the village');
    await caption(page, 'Chat novo aberto pelo computador');
    await page.waitForTimeout(1500);
  });

  await segment(browser, 'velocidade', 'v2=1', 'Velocidade 1x, 2x, 4x: só o personagem', async (page) => {
    for (const label of ['1x', '2x', '4x']) {
      await page.getByRole('button', { name: label, exact: true }).click(); await page.waitForTimeout(400);
      await caption(page, `Velocidade ${label}: só o personagem`);
      await hold(page, 'd', 1100); await hold(page, 'a', 1100);
    }
  });

  await segment(browser, 'placas', 'v2=1', 'Placas com nome e setas', async (page) => {
    await page.getByRole('button', { name: '2x', exact: true }).click();
    for (const [k, ms] of [['a', 1300], ['w', 700], ['a', 900], ['s', 1400], ['d', 2600]]) await hold(page, k, ms);
  });

  await browser.close();
  writeFileSync(`${out}/list.txt`, parts.join('\n'));
  execSync(`ffmpeg -loglevel error -y -f concat -safe 0 -i ${out}/list.txt -c copy -movflags +faststart ${out}/vila.mp4`);
  send(`${out}/vila.mp4`, 'vila.mp4');
  console.log('segments', parts.length, 'errors', JSON.stringify(errors.slice(0, 8)));
} finally { for (const p of procs) try { process.kill(-p.pid); } catch {} }
