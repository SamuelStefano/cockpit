import { chromium } from 'playwright';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'car-call-'));
const srv = spawn('npm', ['run', 'dev'], { stdio: 'ignore', detached: true });
try {
  await new Promise((r) => setTimeout(r, 12000));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 640, height: 420 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://127.0.0.1:5173/equipe/mundo?demo=1&mode=avatar&v2=1', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('[data-world-ready="1"]', { timeout: 60000 }).catch(async (e) => { console.log(page.url(), errors.slice(0, 8), (await page.locator('body').innerText()).slice(0, 300)); throw e; });
  await page.waitForTimeout(2000);
  let n = 0;
  const burst = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await page.screenshot({ path: `${out}/f${String(n++).padStart(4, '0')}.png` }); await page.waitForTimeout(60); } };
  const hold = async (key, ms) => { await page.keyboard.down(key); await burst(ms); await page.keyboard.up(key); };
  await burst(600);
  await page.getByRole('button', { name: 'Chamar carro' }).click();
  await burst(1200);
  await page.keyboard.press('e');
  await burst(600);
  await hold('ArrowRight', 1300);
  await hold('ArrowDown', 1300);
  await hold('ArrowLeft', 1500);
  await hold('ArrowUp', 1200);
  await burst(500);
  await page.keyboard.press('e');
  await burst(700);
  await hold('ArrowDown', 700);
  await page.keyboard.press('c');
  await burst(1500);
  await browser.close();
  execFileSync('python3', ['-c', "import glob,sys\nfrom PIL import Image\nd=sys.argv[1]\nf=[Image.open(p).convert('RGB').resize((480,315),0).quantize(64) for p in sorted(glob.glob(d+'/f*.png'))]\nf[0].save(d+'/out.gif',save_all=True,append_images=f[1:],duration=130,loop=0,optimize=True)", out]);
  console.log(`GIFSTART\n${readFileSync(`${out}/out.gif`).toString('base64').replace(/.{1,200}/g, '$&\n')}GIFEND`);
} finally {
  process.kill(-srv.pid);
}
