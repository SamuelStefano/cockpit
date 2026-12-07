import type { PlannerTask } from './planner';
import type { TeamMessage } from './team-messages';
import type { PanelAlertKind, PanelAlertOwner, PanelBlockCause, PanelPauser, VillagePanel } from './village-panel';

export const TASK_DONE_PREFIX = 'team_task_done ';

export function resendIdOf(id: string): string {
  return `mr${id.slice(1, 32)}`;
}

export function isResendable(m: Pick<TeamMessage, 'text' | 'status'>): boolean {
  return m.status === 'blocked' && !m.text.startsWith(TASK_DONE_PREFIX);
}

export type RondaItem =
  | { kind: 'question'; key: string; agentId: string; since: number }
  | { kind: 'house-blocked'; key: string; agentId: string; since: number }
  | { kind: 'hop'; key: string; msgId: string; from: string; to: string; cause: PanelBlockCause; resendable: boolean; since: number }
  | { kind: 'pause'; key: string; by: PanelPauser | null; since: number }
  | { kind: 'task'; key: string; taskId: string; since: number }
  | { kind: 'alert'; key: string; alert: PanelAlertKind; owner: PanelAlertOwner; since: number };

export function buildRonda(panel: VillagePanel): RondaItem[] {
  const now = panel.clock.now;
  const items: RondaItem[] = [];
  const hopSenders = new Set(panel.blocked.items.map((h) => h.from));
  for (const h of panel.houses) {
    if (h.balloon === 'asking') items.push({ kind: 'question', key: `q:${h.agentId}`, agentId: h.agentId, since: h.since ?? now });
    else if (h.balloon === 'blocked' && !hopSenders.has(h.agentId)) items.push({ kind: 'house-blocked', key: `b:${h.agentId}`, agentId: h.agentId, since: h.since ?? now });
  }
  for (const h of panel.blocked.items) {
    items.push({ kind: 'hop', key: `h:${h.id}`, msgId: h.id, from: h.from, to: h.to, cause: h.cause, resendable: h.resendable, since: h.at });
  }
  if (panel.pause.paused) items.push({ kind: 'pause', key: 'pause', by: panel.pause.by, since: panel.pause.since ?? now });
  for (const t of panel.openTasks.unownedItems) items.push({ kind: 'task', key: `t:${t.id}`, taskId: t.id, since: t.since });
  for (const a of panel.alerts) {
    if (a.kind === 'paused' && panel.pause.paused) continue;
    if (a.kind === 'hop-held' && panel.blocked.items.length) continue;
    items.push({ kind: 'alert', key: `a:${a.kind}`, alert: a.kind, owner: a.owner, since: a.since });
  }
  return items.sort((a, b) => a.since - b.since || a.key.localeCompare(b.key));
}

export type AssignResult = { ok: true; tasks: PlannerTask[] } | { ok: false; reason: string };

export function assignOwner(list: readonly PlannerTask[], taskId: string, botId: string, teamIds: readonly string[], now: number): AssignResult {
  if (!teamIds.includes(botId)) return { ok: false, reason: 'bot não é da equipe' };
  const task = list.find((t) => t.id === taskId);
  if (!task) return { ok: false, reason: 'task não encontrada' };
  if (task.column === 'done' || task.column === 'backlog') return { ok: false, reason: 'task não está aberta' };
  if (task.ownerBotId || task.ownerSector) return { ok: false, reason: 'task já tem dono' };
  return { ok: true, tasks: list.map((t) => (t.id === taskId ? { ...t, ownerBotId: botId, updatedAt: now } : t)) };
}
