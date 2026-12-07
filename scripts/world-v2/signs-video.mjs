import { chromium } from 'playwright';
import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
const home = mkdtempSync('/tmp/vh-'), out = mkdtempSync('/tmp/vv-');
execSync("sed -i 's/127.0.0.1:7777/127.0.0.1:7797/' vite.config.ts");
const env = { ...process.env, HOME: home, COCKPIT_PORT: '7797', COCKPIT_TOKEN: '', npm_config_cache: out + '/npm' };
const run = (a) => spawn('npx', a, { env, stdio: 'ignore', detached: true });
const procs = [run(['tsx', 'server/index.ts']), run(['vite', '--port', '5183'])];
try {
  await new Promise((r) => setTimeout(r, 12000));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: out, size: { width: 1280, height: 720 } } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:5183/equipe/mundo', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-world-ready="1"]', { timeout: 40000 });
  await page.waitForTimeout(2500);
  const skip = (Date.now() - t0) / 1000 - 1;
  const hold = async (k, ms) => { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); await page.waitForTimeout(700); };
  await page.getByRole('button', { name: '2x', exact: true }).click();
  for (const [k, ms] of [['a', 1300], ['w', 700], ['a', 900], ['s', 1400], ['d', 2600]]) await hold(k, ms);
  await page.screenshot({ path: `${out}/last.png` });
  if (process.env.UP) execSync(`curl -sf -T ${out}/last.png ${process.env.UP}-png`);
  await ctx.close(); await browser.close();
  const v = out + '/' + readdirSync(out).find((f) => f.endsWith('.webm'));
  execSync(`ffmpeg -loglevel error -y -ss ${Math.max(0, skip)} -i ${v} -vf "fps=8,scale=640:-1:flags=neighbor,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=none" ${out}/o.gif`);
  if (process.env.UP) execSync(`curl -sf -T ${out}/o.gif ${process.env.UP}`);
} finally { for (const p of procs) try { process.kill(-p.pid); } catch {} }
