import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('./deck-power.sh', import.meta.url).pathname;
let dir: string;
const p = (...x: string[]) => join(dir, ...x);

function stub(name: string, body: string) {
  writeFileSync(p('bin', name), `#!/bin/sh\n${body}\n`);
  chmodSync(p('bin', name), 0o755);
}

// Every command that could touch the real machine is a fake that records its call.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'deck-off-'));
  for (const d of ['bin', 'units', 'cron.d', 'home']) mkdirSync(p(d));
  stub('id', 'echo 1000');
  stub('sudo', 'if [ -e "$FAKE/nosudo" ]; then exit 1; fi; [ "$1" = -n ] && shift; echo "sudo $*" >>"$FAKE/calls"; [ "$1" = true ] || "$@"');
  stub('systemctl', 'echo "systemctl $*" >>"$FAKE/calls"; case "$1" in show) echo 0;; esac; exit 0');
  stub('powershell', 'echo "ps $*" >>"$FAKE/calls"');
  stub('pgrep', 'if [ "$1" = -f ]; then cat "$FAKE/loop" 2>/dev/null; fi; exit 0');
  stub('crontab', 'if [ "$1" = -l ]; then cat "$FAKE/crontab"; else cat >"$FAKE/crontab"; fi');
  writeFileSync(p('crontab'), '0 1 * * * backup\n*/3 * * * * guard.sh # deck-vps-guard\n');
  writeFileSync(p('units', 'deck-agent.service'), `Environment=DECK_AGENT_DIR=${p('home', '.deck-agent')}\n`);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function run(action: string, env: Record<string, string> = {}, ...args: string[]) {
  const r = spawnSync('bash', [SCRIPT, action, ...args], {
    encoding: 'utf8',
    env: {
      PATH: `${p('bin')}:/usr/bin:/bin`, HOME: p('home'), FAKE: dir, DECK_UNIT_DIR: p('units'), DECK_CRON_D: p('cron.d'),
      DECK_POWER_IS_WSL: '1', DECK_POWERSHELL: p('bin', 'powershell'), ...env,
    },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
const calls = () => (existsSync(p('calls')) ? readFileSync(p('calls'), 'utf8') : '');
const marker = () => p('home', '.deck-agent', 'off');

describe('deck-power.sh', () => {
  it('dry-run changes nothing', () => {
    const r = run('off', { DRY_RUN: '1' });
    expect(r.status).toBe(0);
    expect(r.out).toContain('[dry-run] desativar a unit deck-agent');
    expect(existsSync(marker())).toBe(false);
    expect(calls()).not.toMatch(/disable|stop|ps /);
    expect(readFileSync(p('crontab'), 'utf8')).not.toContain('#deck-off#');
  });

  it('off writes markers, disables tasks, cron and unit, stopping the unit last; on reverses', () => {
    const off = run('off');
    expect(off.status).toBe(0);
    expect(existsSync(marker())).toBe(true);
    expect(calls()).toContain('.deck-off');
    expect(calls()).toContain('Disable-ScheduledTask');
    expect(calls()).toContain('systemctl disable deck-agent');
    expect(calls().trim().split('\n').at(-1)).toBe('systemctl stop --no-block deck-agent');
    expect(readFileSync(p('crontab'), 'utf8')).toContain('#deck-off# */3');
    expect(readFileSync(p('crontab'), 'utf8')).toContain('0 1 * * * backup');
    expect(off.out).toContain('wsl --shutdown');
    expect(run('off').status).toBe(0);

    const on = run('on');
    expect(on.status).toBe(0);
    expect(existsSync(marker())).toBe(false);
    expect(calls()).toContain('Enable-ScheduledTask');
    expect(calls()).toContain('systemctl enable --now deck-agent');
    expect(readFileSync(p('crontab'), 'utf8')).not.toContain('#deck-off#');
  });

  it('keeps the vps-guard outside WSL unless forced', () => {
    writeFileSync(p('cron.d', 'deck-vps-guard'), '*/3 * * * * fellow vps-guard.sh\n');
    writeFileSync(p('units', 'deck-vps-guard.timer'), '');
    const plain = { DECK_POWER_IS_WSL: '0' };
    const kept = run('off', plain);
    expect(kept.status).toBe(0);
    expect(kept.out).toContain('só é desativado com --force');
    expect(calls()).not.toContain('deck-vps-guard');
    expect(readFileSync(p('cron.d', 'deck-vps-guard'), 'utf8')).not.toContain('#deck-off#');
    expect(readFileSync(p('crontab'), 'utf8')).not.toContain('#deck-off#');
    expect(existsSync(marker())).toBe(true);

    expect(run('off', plain, '--force').status).toBe(0);
    expect(calls()).toContain('systemctl disable --now deck-vps-guard.timer');
    expect(readFileSync(p('cron.d', 'deck-vps-guard'), 'utf8')).toContain('#deck-off#');
    expect(readFileSync(p('crontab'), 'utf8')).toContain('#deck-off#');
  });

  it('prints the exact command when it cannot use sudo', () => {
    writeFileSync(p('nosudo'), '');
    const r = run('off');
    expect(r.status).toBe(3);
    expect(r.out).toContain('rode à mão: sudo systemctl disable --now deck-agent');
    expect(existsSync(marker())).toBe(true);
  });

  it('reports a Windows side it cannot reach', () => {
    const r = run('off', { DECK_POWERSHELL: p('missing') });
    expect(r.status).toBe(3);
    expect(r.out).toContain('FALTOU');
  });

  it('kills a nohup supervisor and keeps what is needed to start it again', async () => {
    const loop = spawn('bash', ['-c', 'sleep 30; :', 'deck-agent-loop', 'npx', 'tsx'], { env: { PATH: '/usr/bin:/bin', DECK_AGENT_DIR: p('home', '.deck-agent'), SECRET_TOKEN: 'x' }, detached: true });
    const exited = new Promise((res) => loop.on('exit', res));
    await new Promise((res) => setTimeout(res, 100));
    writeFileSync(p('loop'), `${loop.pid}\n`);
    try {
      expect(run('off', { DECK_POWER_IS_WSL: '0' }).status).toBe(0);
      await exited;
      const restart = readFileSync(p('home', '.deck-agent', 'off.restart.sh'), 'utf8');
      expect(restart).toContain('deck-agent-loop npx tsx');
      expect(restart).not.toContain('SECRET_TOKEN');
    } finally {
      try { process.kill(-loop.pid!, 'SIGKILL'); } catch { /* gone */ }
    }
  });
});
