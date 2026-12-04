import { VILLAGE_SENDER } from '../../../../shared/team-messages';
import type { PanelBalloon, PanelBlockCause, PanelPauser, VillagePanel } from '../../../../shared/village-panel';
import { homeHouse } from './world-place';
import type { NpcView } from './world-state';

export const PANEL_POLL_MS = 10_000;
export const PANEL_STALE_MS = 30_000;

export type PanelFeed =
  | { status: 'loading' | 'offline' }
  | { status: 'live'; panel: VillagePanel; receivedAt: number; now: number };

export type ClockTone = 'running' | 'stopped' | 'unknown';
export interface ClockModel { tone: ClockTone; minutes: number | null; label: string; note: string | null }
export type GateModel = { state: 'open' } | { state: 'unknown'; lines: string[] } | { state: 'closed'; lines: string[] };
export interface HopRow { key: string; from: string; to: string; cause: string; time: string }
export interface CarrierModel { count: string; rows: HopRow[] }
export interface PanelModel { clock: ClockModel; gate: GateModel; carrier: CarrierModel | null; houses: VillagePanel['houses'] }
export interface ClockHold { at: number }

export const CAUSE_TEXT: Record<PanelBlockCause, string> = {
  paused: 'equipe pausada',
  hops: 'cadeia de repasses longa demais',
  budget: 'teto de envios atingido',
  other: 'outro motivo',
};

const PAUSER_TEXT: Record<PanelPauser, string> = { admin: 'por um admin', student: 'por um aluno' };

const parts = (at: number, timeZone: string): Record<string, string> => Object.fromEntries(
  new Intl.DateTimeFormat('pt-BR', { timeZone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(at).map((p) => [p.type, p.value]),
);

export function timeText(at: number, now: number, timeZone: string): string {
  const a = parts(at, timeZone);
  const b = parts(now, timeZone);
  const time = `${a.hour}:${a.minute}`;
  return a.day === b.day && a.month === b.month ? time : `${a.day}/${a.month} ${time}`;
}

function face(at: number, timeZone: string): { minutes: number; label: string } {
  const p = parts(at, timeZone);
  return { minutes: Number(p.hour) * 60 + Number(p.minute), label: `${p.hour}:${p.minute}` };
}

export function panelModel(
  feed: PanelFeed,
  openTasks: boolean | null,
  nameOf: (id: string) => string,
  hold: ClockHold | null,
): { model: PanelModel; hold: ClockHold | null } {
  if (feed.status !== 'live') {
    const note = feed.status === 'loading' ? 'carregando' : 'sem sinal';
    return {
      model: { clock: { tone: 'unknown', minutes: null, label: '--:--', note }, gate: { state: 'unknown', lines: [feed.status === 'loading' ? 'Carregando...' : 'Sem sinal'] }, carrier: null, houses: [] },
      hold,
    };
  }
  const { panel } = feed;
  const { timeZone } = panel.clock;
  const now = panel.clock.now + Math.max(0, feed.now - feed.receivedAt);
  const paused = panel.pause.paused;
  const stalled = !paused && openTasks === true && !panel.houses.some((h) => h.balloon === 'working');
  const next = paused ? { at: panel.pause.since ?? hold?.at ?? now } : stalled ? { at: hold?.at ?? panel.clock.now } : null;
  const unsure = !paused && openTasks === null;
  const clock: ClockModel = next
    ? { tone: 'stopped', ...face(next.at, timeZone), note: paused ? 'parado: pausa' : 'parado: ninguém trabalha' }
    : { tone: unsure ? 'unknown' : 'running', ...face(now, timeZone), note: unsure ? 'sem dados das tarefas' : null };
  const gate: GateModel = paused
    ? {
      state: 'closed',
      lines: [
        panel.pause.since === null ? 'Pausada (início não registrado)' : `Pausada desde ${timeText(panel.pause.since, now, timeZone)}`,
        panel.pause.by ? PAUSER_TEXT[panel.pause.by] : 'autor não registrado',
      ],
    }
    : { state: 'open' };
  const held = panel.blocked.items.filter((h) => h.cause !== 'other');
  const clipped = panel.blocked.total > panel.blocked.items.length;
  const carrier: CarrierModel | null = held.length === 0 ? null : {
    count: `${held.length}${clipped ? '+' : ''}`,
    rows: [...held].reverse().map((h, i) => ({ key: `${h.at}:${h.from}:${h.to}:${i}`, from: nameOf(h.from), to: nameOf(h.to), cause: CAUSE_TEXT[h.cause], time: timeText(h.at, now, timeZone) })),
  };
  return { model: { clock, gate, carrier, houses: panel.houses }, hold: next };
}

export const botNamer = (bots: readonly { id: string; name: string }[]): ((id: string) => string) => {
  const names = new Map(bots.map((b) => [b.id, b.name]));
  return (id) => (id === VILLAGE_SENDER ? 'Vila' : names.get(id) ?? 'bot removido');
};

export interface Balloon { key: string; house: string | null; bot: string; kind: PanelBalloon; text: string }

const RANK: Record<PanelBalloon, number> = { asking: 0, blocked: 1, working: 2 };
const BALLOON_TEXT: Record<PanelBalloon, string> = { asking: 'Te espera', blocked: 'Travado', working: 'Trabalhando' };

export function houseBalloons(houses: VillagePanel['houses'], npcs: readonly Pick<NpcView, 'id' | 'homeV2' | 'project' | 'sector'>[], known: ReadonlySet<string>): Balloon[] {
  const byId = new Map(npcs.map((n) => [n.id, n]));
  const groups = new Map<string, { house: string | null; bot: string; kinds: PanelBalloon[] }>();
  for (const h of houses) {
    const npc = byId.get(h.agentId);
    if (!npc || !h.balloon) continue;
    const house = homeHouse({ home: npc.homeV2, project: npc.project, sector: npc.sector }, known);
    const key = house ? `house:${house}` : `bot:${npc.id}`;
    const g = groups.get(key) ?? { house, bot: npc.id, kinds: [] };
    g.kinds.push(h.balloon);
    groups.set(key, g);
  }
  return [...groups].map(([key, g]) => {
    const kind = g.kinds.reduce((a, b) => (RANK[b] < RANK[a] ? b : a));
    const n = g.kinds.filter((k) => k === kind).length;
    return { key, house: g.house, bot: g.bot, kind, text: n > 1 ? `${BALLOON_TEXT[kind]} x${n}` : BALLOON_TEXT[kind] };
  });
}
