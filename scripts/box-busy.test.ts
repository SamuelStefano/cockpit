import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, copyFileSync, realpathSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// A copy of the script next to a stub pending-live.sh, a stub pgrep first on PATH
// and a scratch HOME: no real process or queue file is looked at.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), 'box-busy.sh');

describe('box-busy.sh fails closed', () => {
  let base = '';
  beforeEach(() => {
    base = realpathSync(mkdtempSync(`${tmpdir()}/box-busy-`));
    mkdirSync(`${base}/scripts`);
    mkdirSync(`${base}/bin`);
    mkdirSync(`${base}/home`);
    copyFileSync(SRC, `${base}/scripts/box-busy.sh`);
    writeFileSync(`${base}/scripts/pending-live.sh`, 'exit 0\n');
    pgrep('exit 1\n');
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  function pgrep(body: string): void {
    writeFileSync(`${base}/bin/pgrep`, `#!/usr/bin/env bash\n${body}`);
    chmodSync(`${base}/bin/pgrep`, 0o755);
  }
  const run = () => spawnSync('bash', [`${base}/scripts/box-busy.sh`], {
    env: { PATH: `${base}/bin:${process.env.PATH}`, HOME: `${base}/home` }, encoding: 'utf8',
  });

  it('an idle box prints nothing and exits 0', () => {
    const r = run();
    expect(r.stdout).toBe('');
    expect(r.status).toBe(0);
  });

  it('a live claude -p without a registry file is busy', () => {
    pgrep('echo 4242\n');
    expect(run().stdout).toContain('claude -p pid 4242');
  });

  it('a pending file of a live process is busy', () => {
    writeFileSync(`${base}/scripts/pending-live.sh`, 'echo /x/pending/1-0.json\n');
    const r = run();
    expect(r.stdout).toContain('pending/1-0.json');
    expect(r.status).toBe(0);
  });

  it('pgrep that cannot look (exit > 1) is an error, not idle', () => {
    pgrep('exit 3\n');
    const r = run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('pgrep falhou (exit 3)');
  });

  it('a missing pending-live.sh is an error, not idle', () => {
    rmSync(`${base}/scripts/pending-live.sh`);
    const r = run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('pending-live.sh não rodou');
  });

  it('a failing pending-live.sh is an error, not idle', () => {
    writeFileSync(`${base}/scripts/pending-live.sh`, 'exit 1\n');
    expect(run().status).not.toBe(0);
  });
});
