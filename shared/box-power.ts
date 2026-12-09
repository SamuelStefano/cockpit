// Per-box power. Pure, no node:* import: the relay, the server and the browser use it.

export type BoxPowerState = 'on' | 'heavy-paused' | 'off' | 'unknown';
export type BoxPowerAction = 'pause-heavy' | 'resume-heavy' | 'off';
export type BoxPowerCode = 'ok' | 'needs-confirm' | 'in-flight' | 'unsupported' | 'failed';

export interface BoxPower {
  state: BoxPowerState;
  canPowerOff: boolean;
  canPauseHeavy: boolean;
  // How to turn the box back on, on that machine. Only root browsers get it.
  onCommand: string | null;
  at: number | null;
}

// Agent → relay. The relay binds it to the authenticated agent id, never to a field of the frame.
export interface AgentPowerReport {
  t: 'agent-power';
  state: 'on' | 'heavy-paused' | 'off';
  canPowerOff: boolean;
  canPauseHeavy: boolean;
  onCommand: string | null;
}

export interface BoxPowerResult {
  t: 'box-power-result';
  action: BoxPowerAction;
  ok: boolean;
  code: BoxPowerCode;
  inFlight: number;
}

export const BOX_POWER_ACTIONS: readonly BoxPowerAction[] = ['pause-heavy', 'resume-heavy', 'off'];
const CODES: readonly BoxPowerCode[] = ['ok', 'needs-confirm', 'in-flight', 'unsupported', 'failed'];
const REPORT_STATES = ['on', 'heavy-paused', 'off'] as const;
const VIEW_STATES: readonly BoxPowerState[] = ['on', 'heavy-paused', 'off', 'unknown'];
export const ON_COMMAND_MAX = 512;
// A valid report always fits: JSON escaping at most doubles an onCommand (control
// characters, the only longer escapes, are refused), plus ~110 bytes of fixed fields.
export const AGENT_POWER_FRAME_MAX = 2048;
// Control characters reach a terminal when the owner pastes the command; bidi
// overrides make it read as something else.
const UNSAFE = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;

export const isBoxPowerAction = (v: unknown): v is BoxPowerAction => BOX_POWER_ACTIONS.includes(v as BoxPowerAction);

export function cleanOnCommand(v: unknown): string | null {
  if (typeof v !== 'string' || !v || v.length > ON_COMMAND_MAX || UNSAFE.test(v)) return null;
  return v;
}

export function parseAgentPowerReport(raw: unknown): AgentPowerReport | null {
  const m = raw as Partial<AgentPowerReport> | null;
  if (!m || typeof m !== 'object' || m.t !== 'agent-power') return null;
  if (!REPORT_STATES.includes(m.state as AgentPowerReport['state'])) return null;
  if (typeof m.canPowerOff !== 'boolean' || typeof m.canPauseHeavy !== 'boolean') return null;
  if (m.onCommand !== null && cleanOnCommand(m.onCommand) === null) return null;
  return { t: 'agent-power', state: m.state as AgentPowerReport['state'], canPowerOff: m.canPowerOff, canPauseHeavy: m.canPauseHeavy, onCommand: m.onCommand ?? null };
}

export interface KnownPower { report: AgentPowerReport; at: number }

// What a tab sees for one box. Online without a report = an agent older than the
// report: on, with no controls. Offline after reporting 'off' = off; any other
// offline (crash, relay restart) = unknown. Controls are owner-only.
export function boxPowerView(known: KnownPower | undefined, online: boolean, root: boolean): BoxPower {
  const onCommand = root && known ? known.report.onCommand : null;
  if (online) {
    if (!known) return { state: 'on', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null };
    const { state, canPowerOff, canPauseHeavy } = known.report;
    return { state, canPowerOff: root && canPowerOff, canPauseHeavy: root && canPauseHeavy, onCommand, at: known.at };
  }
  if (known?.report.state === 'off') return { state: 'off', canPowerOff: false, canPauseHeavy: false, onCommand, at: known.at };
  return { state: 'unknown', canPowerOff: false, canPauseHeavy: false, onCommand: null, at: null };
}

// Relay metadata is untrusted in the browser too.
export function parseBoxPower(raw: unknown): BoxPower | undefined {
  const m = raw as Partial<BoxPower> | null;
  if (!m || typeof m !== 'object' || !VIEW_STATES.includes(m.state as BoxPowerState)) return undefined;
  return {
    state: m.state as BoxPowerState,
    canPowerOff: m.canPowerOff === true,
    canPauseHeavy: m.canPauseHeavy === true,
    onCommand: cleanOnCommand(m.onCommand),
    at: typeof m.at === 'number' && Number.isFinite(m.at) ? m.at : null,
  };
}

export function parseBoxPowerResult(raw: unknown): BoxPowerResult | null {
  const m = raw as Partial<BoxPowerResult> | null;
  if (!m || typeof m !== 'object' || m.t !== 'box-power-result' || !isBoxPowerAction(m.action) || !CODES.includes(m.code as BoxPowerCode)) return null;
  const inFlight = typeof m.inFlight === 'number' && Number.isFinite(m.inFlight) && m.inFlight >= 0 ? Math.floor(m.inFlight) : 0;
  return { t: 'box-power-result', action: m.action, ok: m.ok === true && m.code === 'ok', code: m.code as BoxPowerCode, inFlight };
}
