import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
const srv = spawn('npm', ['run', 'dev'], { stdio: 'ignore', detached: true });
await new Promise((r) => setTimeout(r, 9000));
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 960, height: 600 } });
await p.goto('http://127.0.0.1:5173/equipe/mundo?demo=1&mode=god', { waitUntil: 'networkidle' });
await p.waitForSelector('[data-world-ready="1"]', { timeout: 20000 });
await p.waitForTimeout(1500);
console.log(JSON.stringify(await p.evaluate(() => {
  const c = document.querySelector('[data-world-minimap]');
  if (!c) return 'no canvas';
  const r = c.getBoundingClientRect();
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let nz = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 40) nz++;
  return { w: c.width, h: c.height, rect: [r.x, r.y, r.width, r.height], bright: nz };
})));
await p.screenshot({ path: '/tmp/god-probe.png' });
await b.close(); process.kill(-srv.pid);
