import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const gif = process.argv[2] ?? 'painel.gif';
const shot = process.argv[3] ?? 'painel-390.png';
const out = mkdtempSync(join(tmpdir(), 'panel-'));
const srv = spawn('npm', ['run', 'dev'], { stdio: 'ignore', detached: true });
try {
  await new Promise((r) => setTimeout(r, 12000));
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, height, query) => {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 640 });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:5173/equipe/mundo?demo=1&v2=1&${query}`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForSelector('[data-world-ready="1"]', { timeout: 60000 });
    await page.waitForTimeout(2500);
    return page;
  };
  let n = 0;
  const burst = async (page, ms) => { const end = Date.now() + ms; while (Date.now() < end) { await page.screenshot({ path: `${out}/f${String(n++).padStart(4, '0')}.png` }); await page.waitForTimeout(60); } };
  for (const mode of ['live', 'paused']) {
    const page = await open(800, 700, `mode=avatar&panel=${mode}&at=50,32`);
    await burst(page, 2500);
    await page.keyboard.down('ArrowUp'); await burst(page, 1200); await page.keyboard.up('ArrowUp');
    await page.keyboard.down('ArrowDown'); await burst(page, 1200); await page.keyboard.up('ArrowDown');
    await page.getByRole('button', { name: 'Modo Deus' }).click();
    await page.waitForTimeout(500);
    await burst(page, 2500);
    await page.close();
  }
  const phone = await open(390, 780, 'mode=avatar&panel=paused&at=50,32');
  await phone.screenshot({ path: shot });
  const canvas = await phone.locator('canvas').first().boundingBox();
  console.log('canvas', JSON.stringify(canvas));
  await phone.screenshot({ path: `${out}/phone.png` });
  await phone.close();
  for (const [name, query] of [['tap', 'mode=avatar&panel=paused&at=50,32'], ['god', 'mode=god&panel=live'], ['house', 'mode=god&panel=live&focus=prefeitura&zoom=1'], ['offline', 'mode=avatar&panel=offline&at=50,32']]) {
    const page = await open(390, 780, query);
    if (name === 'tap') {
      const box = await page.locator('canvas').first().boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2 + 24, box.y + box.height / 2 + 146);
      await page.waitForTimeout(600);
      console.log('card', await page.getByRole('dialog', { name: 'Recados retidos' }).count());
    }
    await page.screenshot({ path: `${shot}.${name}.png` });
    await page.close();
  }
  await browser.close();
  execFileSync('ffmpeg', ['-y', '-framerate', '8', '-i', `${out}/f%04d.png`, '-vf', 'scale=640:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none', `${out}/out.gif`], { stdio: 'ignore' });
  copyFileSync(`${out}/out.gif`, gif);
  console.log('errors', JSON.stringify(errors.slice(0, 5)));
} finally {
  process.kill(-srv.pid);
}
