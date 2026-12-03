import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';

// usage: node walk-gif.mjs <name> <at tx,ty> <key:ms,...>
const [name, at, plan] = process.argv.slice(2);
const dir = `${homedir()}/vila-gif`;
const frames = `${dir}/${name}-frames`;
rmSync(frames, { recursive: true, force: true });
mkdirSync(frames, { recursive: true });
const srv = spawn('npm', ['run', 'dev'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true });
try {
  for (let i = 0; i < 90; i++) { if (await fetch('http://127.0.0.1:5173/').then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 1000)); }
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-webgl'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  await page.goto(`http://127.0.0.1:5173/equipe/mundo?demo=1&at=${at.replace(/~/g, String.fromCharCode(38))}`, { waitUntil: 'networkidle' });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.waitForSelector('[data-world-ready="1"]', { timeout: 90000, state: 'attached' }).catch(async (e) => { await page.screenshot({ path: dir + '/fail.png' }); console.log(page.url(), (await page.locator('body').innerText()).slice(0, 300), await page.evaluate(() => document.querySelector('[data-world-ready]')?.outerHTML.slice(0,200))); throw e; });
  await page.waitForTimeout(1500);
  const cdp = await page.context().newCDPSession(page);
  const stamps = [];
  let n = 0;
  cdp.on('Page.screencastFrame', async (f) => {
    writeFileSync(`${frames}/f${String(n++).padStart(4, '0')}.jpg`, Buffer.from(f.data, 'base64'));
    stamps.push(f.metadata.timestamp);
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 2 });
  const t0 = Date.now();
  for (const step of plan.split(',')) {
    const [key, ms] = step.split(':');
    if (key === 'drag') { await page.mouse.move(480, 470); await page.mouse.down(); await page.mouse.move(480, 470 - Number(ms), { steps: 20 }); await page.mouse.up(); }
    else if (key === 'click') await page.getByRole('button', { name: new RegExp(ms) }).click();
    else if (key === 'wait') await page.waitForTimeout(Number(ms));
    else { await page.keyboard.down(key); await page.waitForTimeout(Number(ms)); await page.keyboard.up(key); }
  }
  await cdp.send('Page.stopScreencast');
  const per = Math.max(30, Math.round((Date.now() - t0) / n));
  await browser.close();
  execFileSync(`${homedir()}/.local/bin/uv`, ['run', '--with', 'pillow', 'python', '-c',
    `import glob;from PIL import Image\nf=[Image.open(p).convert('RGB').quantize(96) for p in sorted(glob.glob('${frames}/f*.jpg'))]\nf[0].save('${dir}/${name}.gif',save_all=True,append_images=f[1:],duration=${per},loop=0,optimize=True)`]);
  console.log(name, n, 'frames', per, 'ms');
} finally {
  process.kill(-srv.pid);
}
