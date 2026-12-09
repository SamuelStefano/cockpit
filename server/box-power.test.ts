import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AGENT_POWER_FRAME_MAX, ON_COMMAND_MAX, parseAgentPowerReport, type AgentPowerReport } from '../shared/box-power';
import { hasPcHeavy, pcHeavyBin, pcPausedFlag, POWER_RESEND_MS, powerReport, reportPower, runPcHeavy, setBoxPower, setPowerReporter, type BoxPowerDeps } from './box-power';

const INFO = { platform: 'wsl' as const, onCommand: 'wsl -- bash "/r/scripts/deck-power.sh" on' };

function deps(over: Partial<BoxPowerDeps> & { pc?: boolean; pcOk?: boolean; pcPaused?: boolean } = {}) {
  const calls: string[] = [];
  const reports: AgentPowerReport[] = [];
  let heavy = false;
  let pcPaused = over.pcPaused ?? false;
  const d: BoxPowerDeps = {
    info: () => INFO,
    inFlight: async () => 0,
    heavyConfigured: () => false,
    heavyPaused: () => heavy,
    setHeavyPaused: async (p) => { calls.push(`switch:${p}`); heavy = p; },
    pcHeavy: {
      available: () => over.pc ?? false,
      paused: () => pcPaused,
      run: async (arg) => { calls.push(`pc:${arg}`); if (over.pcOk === false) return false; pcPaused = arg === 'pause'; return true; },
    },
    report: (r) => reports.push(r),
    turnOff: () => calls.push('off'),
    ...over,
  };
  return { d, calls, reports };
}

describe('powerReport', () => {
  it('reports on, the off capability and the on command', () => {
    expect(powerReport(deps().d)).toEqual({ t: 'agent-power', state: 'on', canPowerOff: true, canPauseHeavy: false, onCommand: INFO.onCommand });
  });
  it('has no off and no command where the Deck cannot turn itself off', () => {
    expect(powerReport(deps({ info: () => undefined }).d)).toMatchObject({ canPowerOff: false, onCommand: null });
  });
  it('is heavy-paused from the Deck switch or from the pc-heavy flag, the flag only where pc-heavy exists', () => {
    expect(powerReport(deps({ heavyPaused: () => true }).d).state).toBe('heavy-paused');
    expect(powerReport(deps({ pc: true, pcPaused: true }).d)).toMatchObject({ state: 'heavy-paused', canPauseHeavy: true });
    expect(powerReport(deps({ pc: false, pcPaused: true }).d).state).toBe('on');
  });
});

describe('powerReport frame size', () => {
  const withCommand = (onCommand: string) => powerReport(deps({ info: () => ({ platform: 'windows', onCommand }), heavyPaused: () => true, heavyConfigured: () => true }).d);

  it('keeps the longest valid command, every character escaped, under the relay limit', () => {
    const r = withCommand('\\"'.repeat(ON_COMMAND_MAX).slice(0, ON_COMMAND_MAX));
    expect(r.onCommand).toHaveLength(ON_COMMAND_MAX);
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(AGENT_POWER_FRAME_MAX);
    expect(parseAgentPowerReport(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });

  it('sends a too long or unsafe command as null so the rest of the report still lands', () => {
    for (const bad of ['x'.repeat(ON_COMMAND_MAX + 1), 'evil\u001b]52;c;x\u0007']) {
      const r = withCommand(bad);
      expect(r.onCommand).toBeNull();
      expect(parseAgentPowerReport(JSON.parse(JSON.stringify(r)))).toEqual(r);
    }
  });
});

describe('setBoxPower off', () => {
  it('refuses an unknown action', async () => {
    expect(await setBoxPower({ action: 'on', confirm: true }, deps().d)).toBeNull();
  });
  it('is unsupported where powerInfo is not defined', async () => {
    const { d, calls } = deps({ info: () => undefined });
    expect(await setBoxPower({ action: 'off', confirm: true, force: true }, d)).toMatchObject({ ok: false, code: 'unsupported' });
    expect(calls).toEqual([]);
  });
  it('always needs confirm, even with nothing in flight', async () => {
    const { d, calls } = deps();
    expect(await setBoxPower({ action: 'off' }, d)).toEqual({ t: 'box-power-result', action: 'off', ok: false, code: 'needs-confirm', inFlight: 0 });
    expect(await setBoxPower({ action: 'off', confirm: 'true', force: true }, d)).toMatchObject({ code: 'needs-confirm' });
    expect(calls).toEqual([]);
  });
  it('needs force with turns in flight', async () => {
    const { d, calls } = deps({ inFlight: async () => 2 });
    expect(await setBoxPower({ action: 'off', confirm: true }, d)).toMatchObject({ ok: false, code: 'in-flight', inFlight: 2 });
    expect(calls).toEqual([]);
    expect(await setBoxPower({ action: 'off', confirm: true, force: true }, d)).toMatchObject({ ok: true, code: 'ok', inFlight: 2 });
    expect(calls).toEqual(['off']);
  });
  it('reports off before turning off', async () => {
    const order: string[] = [];
    const { d } = deps();
    d.report = (r) => order.push(`report:${r.state}`);
    d.turnOff = () => order.push('off');
    await setBoxPower({ action: 'off', confirm: true }, d);
    expect(order).toEqual(['report:off', 'off']);
  });
});

describe('setBoxPower heavy', () => {
  it('is unsupported with no executor and no pc-heavy', async () => {
    const { d, calls } = deps();
    expect(await setBoxPower({ action: 'pause-heavy' }, d)).toMatchObject({ code: 'unsupported' });
    expect(calls).toEqual([]);
  });
  it('pauses and resumes the Deck switch alone without pc-heavy', async () => {
    const { d, calls, reports } = deps({ heavyConfigured: () => true });
    expect(await setBoxPower({ action: 'pause-heavy' }, d)).toMatchObject({ ok: true, code: 'ok' });
    expect(reports.at(-1)?.state).toBe('heavy-paused');
    expect(await setBoxPower({ action: 'resume-heavy' }, d)).toMatchObject({ ok: true });
    expect(calls).toEqual(['switch:true', 'switch:false']);
    expect(reports.at(-1)?.state).toBe('on');
  });
  it('runs pc-heavy too: switch first on pause, last on resume', async () => {
    const { d, calls } = deps({ pc: true });
    await setBoxPower({ action: 'pause-heavy' }, d);
    await setBoxPower({ action: 'resume-heavy' }, d);
    expect(calls).toEqual(['switch:true', 'pc:pause', 'pc:resume', 'switch:false']);
  });
  it('fails when pc-heavy fails and keeps the switch paused', async () => {
    const { d, calls, reports } = deps({ pc: true, pcOk: false, heavyPaused: () => true });
    expect(await setBoxPower({ action: 'resume-heavy' }, d)).toMatchObject({ ok: false, code: 'failed' });
    expect(calls).toEqual(['pc:resume']);
    expect(reports.at(-1)?.state).toBe('heavy-paused');
  });
  it('fails when the switch cannot be written', async () => {
    const { d } = deps({ heavyConfigured: () => true, setHeavyPaused: async () => { throw new Error('ro'); } });
    expect(await setBoxPower({ action: 'pause-heavy' }, d)).toMatchObject({ code: 'failed' });
  });
});

describe('pc-heavy', () => {
  let dir = '';
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

  it('paths come from the env', () => {
    expect(pcHeavyBin('/t/pc')).toBe('/t/pc');
    expect(pcPausedFlag('/t/flag')).toBe('/t/flag');
    expect(pcHeavyBin('')).toMatch(/bin[/\\]pc-heavy$/);
  });
  it('is available only when executable', () => {
    dir = mkdtempSync(join(tmpdir(), 'pch-'));
    const bin = join(dir, 'pc-heavy');
    expect(hasPcHeavy(bin)).toBe(false);
    writeFileSync(bin, '#!/bin/sh\nexit 0\n');
    chmodSync(bin, 0o644);
    expect(hasPcHeavy(bin)).toBe(false);
    chmodSync(bin, 0o755);
    expect(hasPcHeavy(bin)).toBe(true);
  });
  it('runs with a fixed argv and no shell', async () => {
    const run = vi.fn((_c: string, _a: string[], _o: object, cb: (e: Error | null) => void) => cb(null));
    expect(await runPcHeavy('pause', '/t/pc', run as never)).toBe(true);
    expect(run).toHaveBeenCalledWith('/t/pc', ['pause'], expect.objectContaining({ shell: false }), expect.any(Function));
    const failing = vi.fn((_c: string, _a: string[], _o: object, cb: (e: Error | null) => void) => cb(new Error('exit 1')));
    expect(await runPcHeavy('resume', '/t/pc', failing as never)).toBe(false);
  });
  it('reports failure of a real script', async () => {
    dir = mkdtempSync(join(tmpdir(), 'pch-'));
    const bin = join(dir, 'pc-heavy');
    writeFileSync(bin, '#!/bin/sh\n[ "$1" = pause ] && exit 0\nexit 3\n');
    chmodSync(bin, 0o755);
    expect(await runPcHeavy('pause', bin)).toBe(true);
    expect(await runPcHeavy('resume', bin)).toBe(false);
  });
});

describe('reportPower', () => {
  afterEach(() => setPowerReporter(null));
  it('sends only through a registered reporter, and skips unchanged periodic reports', () => {
    const sent: AgentPowerReport[] = [];
    const r = powerReport(deps().d);
    reportPower(r);
    setPowerReporter((x) => sent.push(x));
    reportPower(r, true);
    reportPower(r, true);
    reportPower(r);
    expect(sent).toHaveLength(2);
    setPowerReporter((x) => sent.push(x));
    reportPower(r, true);
    expect(sent).toHaveLength(3);
  });
});

describe('reportPower resend', () => {
  afterEach(() => setPowerReporter(null));
  it('repeats an unchanged report on the periodic check after the resend interval, so a dropped one lands', () => {
    const sent: AgentPowerReport[] = [];
    setPowerReporter((x) => sent.push(x));
    const r = powerReport(deps().d);
    reportPower(r, false, 1_000);
    reportPower(r, true, 1_000 + POWER_RESEND_MS - 1);
    expect(sent).toHaveLength(1);
    reportPower(r, true, 1_000 + POWER_RESEND_MS);
    expect(sent).toHaveLength(2);
    reportPower(r, true, 1_000 + POWER_RESEND_MS + 30_000);
    expect(sent).toHaveLength(2);
  });

  it('sends a changed report at once', () => {
    const sent: AgentPowerReport[] = [];
    setPowerReporter((x) => sent.push(x));
    const r = powerReport(deps().d);
    reportPower(r, false, 1_000);
    reportPower({ ...r, state: 'heavy-paused' }, true, 1_001);
    expect(sent.map((x) => x.state)).toEqual(['on', 'heavy-paused']);
  });
});
