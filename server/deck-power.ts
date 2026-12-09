import { spawn, spawnSync, type SpawnOptions } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { homedir, release } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IS_WINDOWS } from './platform';
import type { DeckPowerInfo } from '../shared/protocol';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const POWER_LOG = join(homedir(), '.cockpit', 'deck-power.log');

export type PowerAction = 'off' | 'on' | 'status';
export interface PowerHost { windows: boolean; env: NodeJS.ProcessEnv; kernel: string; wslInterop: boolean; root: string }

export function powerHost(): PowerHost {
  return { windows: IS_WINDOWS, env: process.env, kernel: release(), wslInterop: existsSync('/proc/sys/fs/binfmt_misc/WSLInterop'), root: ROOT };
}

// A systemd service in WSL has no WSL_DISTRO_NAME, so the kernel decides too.
export function powerInfo(h: PowerHost = powerHost()): DeckPowerInfo | undefined {
  if (h.windows) {
    return { platform: 'windows', onCommand: `powershell -NoProfile -ExecutionPolicy Bypass -File "${join(h.root, 'scripts', 'deck-power.ps1')}" on` };
  }
  const distro = h.env.WSL_DISTRO_NAME;
  if (!distro && !h.wslInterop && !/microsoft/i.test(h.kernel)) return undefined;
  return { platform: 'wsl', onCommand: `wsl ${distro ? `-d ${distro} ` : ''}-- bash "${join(h.root, 'scripts', 'deck-power.sh')}" on` };
}

export function powerArgv(action: PowerAction, h: PowerHost = powerHost()): [string, string[]] {
  if (!h.windows) return ['bash', [join(h.root, 'scripts', 'deck-power.sh'), action]];
  return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(h.root, 'scripts', 'deck-power.ps1'), action]];
}

export function runPowerScript(action: PowerAction, dryRun: boolean, run: typeof spawnSync = spawnSync): number {
  const [cmd, args] = powerArgv(action);
  const r = run(cmd, args, { stdio: 'inherit', env: dryRun ? { ...process.env, DRY_RUN: '1' } : process.env });
  return r.status ?? 1;
}

export function checkDeckOff(inFlight: number, force: boolean, info = powerInfo()): { ok: boolean; message: string } {
  if (!info) return { ok: false, message: 'desligar o Deck só vale para máquinas Windows/WSL' };
  if (inFlight > 0 && !force) return { ok: false, message: `há ${inFlight} turno(s) em voo: confirme de novo para desligar mesmo assim` };
  return { ok: true, message: `desligando o Deck desta máquina. Para ligar de novo, nela: ${info.onCommand}` };
}

// Detached: the script kills the very process that launched it.
export function turnDeckOff(h: PowerHost = powerHost(), launch: typeof spawn = spawn, log = POWER_LOG): void {
  mkdirSync(dirname(log), { recursive: true });
  const [cmd, args] = powerArgv('off', h);
  const opts: SpawnOptions = { cwd: h.root, detached: true, windowsHide: true };
  let out: number | undefined;
  // A detached console process on Windows loses inherited handles: it logs by itself.
  const child = h.windows
    ? launch('conhost.exe', ['--headless', cmd, ...args, '-Log', log], { ...opts, stdio: 'ignore' })
    : launch(cmd, args, { ...opts, stdio: ['ignore', (out = openSync(log, 'a')), out] });
  if (out !== undefined) closeSync(out);
  child.on('error', (e) => console.error('[deck] power off:', e.message));
  child.unref();
}
