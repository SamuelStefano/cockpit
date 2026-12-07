import { execFile } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isBoxPowerAction, type AgentPowerReport, type BoxPowerAction, type BoxPowerResult } from '../shared/box-power';
import type { DeckPowerInfo } from '../shared/protocol';
import { checkDeckOff } from './deck-power';

// The VPS off-limits switch for the owner's PC. When the box has it, heavy pause
// is that switch too: its flag counts as paused and pause/resume run it.
export function pcHeavyBin(override = process.env.COCKPIT_PC_HEAVY): string {
  return override || join(homedir(), 'bin', 'pc-heavy');
}

export function pcPausedFlag(override = process.env.COCKPIT_PC_PAUSED): string {
  return override || join(homedir(), '.cockpit', 'pc-paused');
}

export function hasPcHeavy(bin = pcHeavyBin()): boolean {
  try { accessSync(bin, constants.X_OK); return true; } catch { return false; }
}

const PC_HEAVY_TIMEOUT_MS = 60_000;

export function runPcHeavy(arg: 'pause' | 'resume', bin = pcHeavyBin(), run: typeof execFile = execFile): Promise<boolean> {
  return new Promise((resolve) => {
    run(bin, [arg], { shell: false, timeout: PC_HEAVY_TIMEOUT_MS, windowsHide: true }, (err) => resolve(!err));
  });
}

export interface BoxPowerDeps {
  info: () => DeckPowerInfo | undefined;
  inFlight: () => Promise<number>;
  heavyConfigured: () => boolean;
  heavyPaused: () => boolean;
  setHeavyPaused: (paused: boolean) => Promise<void>;
  pcHeavy: { available: () => boolean; paused: () => boolean; run: (arg: 'pause' | 'resume') => Promise<boolean> };
  report: (r: AgentPowerReport) => void;
  turnOff: () => void;
}

export function powerReport(d: BoxPowerDeps): AgentPowerReport {
  const info = d.info();
  const pc = d.pcHeavy.available();
  const paused = d.heavyPaused() || (pc && d.pcHeavy.paused());
  return {
    t: 'agent-power',
    state: paused ? 'heavy-paused' : 'on',
    canPowerOff: !!info,
    canPauseHeavy: pc || d.heavyConfigured(),
    onCommand: info?.onCommand ?? null,
  };
}

type Msg = { action: unknown; confirm?: unknown; force?: unknown };

export async function setBoxPower(msg: Msg, d: BoxPowerDeps): Promise<BoxPowerResult | null> {
  if (!isBoxPowerAction(msg.action)) return null;
  const action: BoxPowerAction = msg.action;
  const res = (code: BoxPowerResult['code'], inFlight = 0): BoxPowerResult => ({ t: 'box-power-result', action, ok: code === 'ok', code, inFlight });
  if (action === 'off') {
    const info = d.info();
    if (!info) return res('unsupported');
    const flying = await d.inFlight();
    // Always confirmed: the clicker's own box may be this one.
    if (msg.confirm !== true) return res('needs-confirm', flying);
    if (!checkDeckOff(flying, msg.force === true, info).ok) return res('in-flight', flying);
    d.report({ ...powerReport(d), state: 'off' });
    d.turnOff();
    return res('ok', flying);
  }
  const pc = d.pcHeavy.available();
  if (!pc && !d.heavyConfigured()) return res('unsupported');
  const pause = action === 'pause-heavy';
  try {
    // Pausing writes the Deck switch first and resuming lifts it last: a failed
    // pc-heavy leaves the PC paused, never half-resumed.
    if (pause) await d.setHeavyPaused(true);
    if (pc && !(await d.pcHeavy.run(pause ? 'pause' : 'resume'))) return res('failed');
    if (!pause) await d.setHeavyPaused(false);
    return res('ok');
  } catch {
    return res('failed');
  } finally {
    d.report(powerReport(d));
  }
}

let reporter: ((r: AgentPowerReport) => void) | null = null;
let lastSent = '';

// Set by the relay agent (agent-main.ts) to its live relay socket; listen mode has none.
export function setPowerReporter(fn: ((r: AgentPowerReport) => void) | null): void {
  reporter = fn;
  lastSent = '';
}

export function reportPower(r: AgentPowerReport, onlyIfChanged = false): void {
  const s = JSON.stringify(r);
  if (onlyIfChanged && s === lastSent) return;
  if (!reporter) return;
  lastSent = s;
  reporter(r);
}

export function livePcHeavy(): BoxPowerDeps['pcHeavy'] {
  return {
    available: () => hasPcHeavy(),
    paused: () => existsSync(pcPausedFlag()),
    run: (arg) => runPcHeavy(arg),
  };
}
