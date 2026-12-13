import { resolveMode } from '../engine/claude';
import type { RunParams } from './threads';

const MODE_RANK: Record<string, number> = { plan: 0, default: 1, acceptEdits: 2, bypassPermissions: 3 };
const rank = (mode: string) => MODE_RANK[mode] ?? Number.MAX_SAFE_INTEGER;

// Skill(...) rules only pick skills; the rest are the bot's tool switches (botDenyRules).
const toolDenies = (p: RunParams) => new Set((p.disallowedSkills ?? []).filter((r) => !r.startsWith('Skill(')));

const resolved = (p: RunParams) => resolveMode(p.mode, { bypass: p.bypass, role: p.role });
// A restricted turn only distinguishes plan from not plan (restrictedTurn).
const isPlan = (p: RunParams) => (p.profile === 'restricted' ? p.mode === 'plan' : resolved(p).permissionMode === 'plan');

// Text written onto a live stdin runs with what that process was spawned with:
// role (vault env, stdio MCPs), profile, tool deny rules, and the resolved
// permission mode and allow list. Only the direction matters: a message may enter a process that can
// do the same or less, never one that can do more. Resolved values, not the raw
// bypass flag: where the server refuses bypass, the flag changes nothing.
export function liveCanDoMore(live: RunParams, msg: RunParams): boolean {
  if (live.role === 'admin' && msg.role !== 'admin') return true;
  if (live.profile !== 'restricted' && msg.profile === 'restricted') return true;
  if (!isPlan(live) && isPlan(msg)) return true;
  const liveDenies = toolDenies(live);
  if ([...toolDenies(msg)].some((t) => !liveDenies.has(t))) return true;
  if (live.profile === 'restricted' || msg.profile === 'restricted') return false;
  const a = resolved(live);
  const b = resolved(msg);
  if (rank(a.permissionMode) > rank(b.permissionMode)) return true;
  const msgAllow = new Set(b.allow);
  return a.allow.some((t) => !msgAllow.has(t));
}
