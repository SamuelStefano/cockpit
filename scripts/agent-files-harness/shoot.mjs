// node shoot.mjs <outdir>  (vite server of this folder on :5199)
import { chromium } from 'playwright';
const out = process.argv[2];
const states = { empty: 'state=empty&admin=1', error: 'state=error&admin=1', loading: 'state=loading&admin=1', admin: 'state=empty&admin=1', nonadmin: 'state=empty' };
const sizes = { desktop: { width: 1280, height: 800 }, 390: { width: 390, height: 844 } };
const b = await chromium.launch({ args: ['--disable-gpu'] });
for (const [s, qs] of Object.entries(states)) for (const [n, vp] of Object.entries(sizes)) {
  const p = await b.newPage({ viewport: vp });
  await p.goto(`http://127.0.0.1:5199/?${qs}`);
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}/${s}-${n}.png`, animations: 'disabled', timeout: 120000 }); console.log('ok', s, n);
  await p.close();
}
await b.close();
