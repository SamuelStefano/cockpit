import { describe, expect, it } from 'vitest';
import { boxPowerView, cleanOnCommand, parseAgentPowerReport, parseBoxPowerResult, type AgentPowerReport } from './box-power';

const report = (over: Partial<AgentPowerReport> = {}): AgentPowerReport => ({ t: 'agent-power', state: 'on', canPowerOff: true, canPauseHeavy: true, onCommand: 'wsl -- bash x on', ...over });

describe('parseAgentPowerReport', () => {
  it('keeps only the known fields', () => {
    expect(parseAgentPowerReport({ ...report(), agentId: 'other', at: 1 })).toEqual(report());
    expect(parseAgentPowerReport(report({ onCommand: null }))).toEqual(report({ onCommand: null }));
  });
  it('refuses bad enums, types and commands', () => {
    expect(parseAgentPowerReport(report({ state: 'unknown' as never }))).toBeNull();
    expect(parseAgentPowerReport({ ...report(), canPowerOff: 1 })).toBeNull();
    expect(parseAgentPowerReport({ ...report(), onCommand: 5 })).toBeNull();
    expect(parseAgentPowerReport(report({ onCommand: 'a‮b' }))).toBeNull();
    expect(parseAgentPowerReport(report({ onCommand: 'x'.repeat(513) }))).toBeNull();
    expect(parseAgentPowerReport(null)).toBeNull();
  });
  it('cleanOnCommand drops empty and control characters', () => {
    expect(cleanOnCommand('')).toBeNull();
    expect(cleanOnCommand('a\nb')).toBeNull();
    expect(cleanOnCommand('ok')).toBe('ok');
  });
});

describe('boxPowerView', () => {
  const known = { report: report({ state: 'heavy-paused' }), at: 9 };
  it('online without a report: on, no controls', () => {
    expect(boxPowerView(undefined, true, true)).toEqual({ state: 'on', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null });
  });
  it('online with a report: as reported for root, without controls or command for others', () => {
    expect(boxPowerView(known, true, true)).toEqual({ state: 'heavy-paused', canPowerOff: true, canPauseHeavy: true, onCommand: 'wsl -- bash x on', at: 9 });
    expect(boxPowerView(known, true, false)).toEqual({ state: 'heavy-paused', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: 9 });
  });
  it('offline: off only after an off report, else unknown', () => {
    const off = { report: report({ state: 'off' }), at: 3 };
    expect(boxPowerView(off, false, true)).toEqual({ state: 'off', canPowerOff: false, canPauseHeavy: false, onCommand: 'wsl -- bash x on', at: 3 });
    expect(boxPowerView(off, false, false).onCommand).toBeNull();
    expect(boxPowerView(known, false, true)).toEqual({ state: 'unknown', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null });
    expect(boxPowerView(undefined, false, true).state).toBe('unknown');
  });
});

describe('parseBoxPowerResult', () => {
  it('validates the reply', () => {
    expect(parseBoxPowerResult({ t: 'box-power-result', action: 'off', ok: true, code: 'ok', inFlight: 2 })).toEqual({ t: 'box-power-result', action: 'off', ok: true, code: 'ok', inFlight: 2 });
    expect(parseBoxPowerResult({ t: 'box-power-result', action: 'off', ok: true, code: 'in-flight', inFlight: -1 })).toMatchObject({ ok: false, inFlight: 0 });
    expect(parseBoxPowerResult({ t: 'box-power-result', action: 'on', ok: true, code: 'ok' })).toBeNull();
    expect(parseBoxPowerResult({ t: 'box-power-result', action: 'off', ok: true, code: 'yes' })).toBeNull();
  });
});
