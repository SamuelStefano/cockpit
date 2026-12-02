import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] ?? '/tmp/shots';
mkdirSync(out, { recursive: true });
const srv = spawn('npx', ['vite', '--config', 'scripts/shots/vite.config.ts'], { stdio: 'ignore' });
const base = 'http://127.0.0.1:5199/scripts/shots/monitor-modal.html';
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

const shots = [
  ['desktop-open', 1440, 900, 'view=open'],
  ['desktop-thinking', 1440, 900, 'view=open&think=1'],
  ['mobile-open', 390, 844, 'view=open'],
  ['mobile-thinking', 390, 844, 'view=open&think=1'],
  ['mobile-loading', 390, 844, 'view=loading'],
  ['mobile-nosession', 390, 844, 'view=nosession'],
  ['mobile-denied', 390, 844, 'view=denied'],
  ['desktop-loading', 1440, 900, 'view=loading'],
  ['desktop-nosession', 1440, 900, 'view=nosession'],
  ['desktop-denied', 1440, 900, 'view=denied'],
];
const browser = await chromium.launch();
for (const [name, w, h, q] of shots) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.goto(`${base}?${q}`);
  await page.waitForSelector('[role="dialog"]');
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]');
    const w = d ? d.getBoundingClientRect() : null;
    return { docOverflow: document.documentElement.scrollWidth - innerWidth, dialogRight: w && Math.round(w.right), dialogLeft: w && Math.round(w.left), inner: [...document.querySelectorAll('[role="dialog"] *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'hidden' && e.tagName !== 'SPAN').length };
  });
  console.log(name, JSON.stringify(m));
  await page.screenshot({ path: `${out}/${name}.png` });
  await page.close();
}
await browser.close();
srv.kill();
