import type { TeamState, TeamBotStatus } from '../../../../shared/team-state';
import type { BuildingId } from './world-map';
import { plazaBreakers } from './world-break';
import { homeOf } from './world-home';
import { VILLAGE_SENDER, type TeamMessage } from '../../../../shared/team-messages';

const HEX = /^#[0-9a-fA-F]{6}$/;

// What the world is allowed to know about a bot: name, state, counts. The snapshot
// also carries task titles and message previews; they are dropped here on purpose,
// so nothing downstream (scene, labels, recordings) can ever draw them.
export interface NpcView {
  id: string;
  name: string;
  mode: TeamBotStatus;
  badge: string | null;
  // The building the bot lives in (an id, never text).
  home: string;
  // Preferred desk index inside the home, when the bot has one and the house is its own.
  homeSeat?: number;
  // The bot's own building and desk, unfiltered: the 32 px map knows buildings the 16 px map lacks.
  homeV2?: string;
  seatV2?: number;
  // Department and project ids (never text); they pick the office and the house in the 32 px map.
  sector?: string;
  project?: string;
  // True during the short plaza stroll of a bot that has been idle for a long time.
  onBreak: boolean;
  sprite?: string;
  // Mascot colour as #rrggbb, never free text.
  color?: string;
  // True while an existing meeting that includes this bot is running.
  meeting: boolean;
  moderator?: boolean;
  // True while the bot has a task claimed (a flag only, never the task).
  doing?: boolean;
}

export interface Flight { key: string; from: string | null; to: string }

export interface WorldView {
  npcs: NpcView[];
  flights: Flight[];
  // Count badge per project house id; absent id = badge hidden.
  projects: Record<string, string>;
  // Number of bots in the running meeting (0 = none).
  meetingSize: number;
  // Bot ids whose PR just merged (ids only). The scene plays each array once, by identity.
  celebrate: string[];
}

export type NpcAnim = 'work' | 'idle' | 'wait';
export interface NpcSprite { anim: NpcAnim; bubble: 'zz' | '!' | null; tool: boolean }

export type Station = 'plaza' | 'sala' | BuildingId;

// Meeting bots sit in the room; a bot on its plaza break is on the plaza; everyone else
// (working, idle, waiting) stays in its home building.
export function stationOf(n: Pick<NpcView, 'home' | 'meeting' | 'onBreak'>): Station {
  if (n.meeting) return 'sala';
  return n.onBreak ? 'plaza' : n.home;
}

export const FLIGHT_WINDOW_MS = 10 * 60_000;

export function npcSprite(mode: TeamBotStatus): NpcSprite {
  if (mode === 'working') return { anim: 'work', bubble: null, tool: true };
  if (mode === 'waiting') return { anim: 'wait', bubble: '!', tool: false };
  return { anim: 'idle', bubble: 'zz', tool: false };
}

// Day count badge: hidden when there is no count (or zero).
export function badgeText(n: number | undefined): string | null {
  if (n === undefined || !Number.isFinite(n) || n <= 0) return null;
  return n > 99 ? '99+' : String(Math.floor(n));
}

export interface DeriveOptions {
  // Tasks/PRs of the day per bot id. Absent for a bot = badge hidden.
  counts?: Record<string, number>;
  // Count per project house id (hidden when absent).
  projects?: Record<string, number>;
  now?: number;
  // The running meeting (existing meeting state), by participant ids only.
  meeting?: { participantIds: string[]; moderatorId?: string } | null;
  celebrate?: string[];
  // Bot-to-bot message log. Only sender, receiver, time and status are read, never the text.
  talks?: readonly Pick<TeamMessage, 'from' | 'to' | 'ts' | 'status'>[];
}

export const TALK_WINDOW_MS = 90_000;
export const MAX_TALK_PAIRS = 4;

// Bots that are talking to each other right now: the latest delivered message of each pair
// keeps both in the meeting room for TALK_WINDOW_MS. At most MAX_TALK_PAIRS pairs, newest first.
export function activeTalkers(log: DeriveOptions['talks'], ids: ReadonlySet<string>, now: number): Set<string> {
  const latest = new Map<string, number>();
  for (const m of log ?? []) {
    if (m.status !== 'delivered' || m.from === m.to || m.from === VILLAGE_SENDER || !ids.has(m.from) || !ids.has(m.to)) continue;
    if (now - m.ts > TALK_WINDOW_MS || m.ts > now) continue;
    const key = [m.from, m.to].sort().join('|');
    latest.set(key, Math.max(latest.get(key) ?? 0, m.ts));
  }
  const pairs = [...latest.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_TALK_PAIRS);
  return new Set(pairs.flatMap(([key]) => key.split('|')));
}

const NO_IDS: string[] = [];
// Same array back when every id is known, so the scene can tell a new celebration from a re-render.
const knownIds = (list: string[] | undefined, ids: Set<string>): string[] => (!list || list.length === 0 ? NO_IDS : list.every((id) => ids.has(id)) ? list : list.filter((id) => ids.has(id)));

export function deriveWorld(state: TeamState | null, opts: DeriveOptions = {}): WorldView {
  if (!state) return { npcs: [], flights: [], projects: {}, meetingSize: 0, celebrate: [] };
  const now = opts.now ?? state.at;
  const ids = new Set(state.bots.map((b) => b.id));
  const moderatorId = opts.meeting?.moderatorId && ids.has(opts.meeting.moderatorId) ? opts.meeting.moderatorId : undefined;
  const inMeeting = new Set([...(opts.meeting?.participantIds ?? []), ...(moderatorId ? [moderatorId] : [])].filter((id) => ids.has(id)));
  const talkers = inMeeting.size === 0 ? activeTalkers(opts.talks, ids, now) : new Set<string>();
  const breakers = plazaBreakers(now, state.bots.filter((b) => b.status === 'idle'));
  const npcs = state.bots.map((b): NpcView => ({
    id: b.id, name: b.name, mode: b.status, badge: badgeText(opts.counts?.[b.id]),
    home: homeOf(b), ...(b.sector ? { sector: b.sector } : {}), ...(b.project ? { project: b.project } : {}), ...(b.home ? { homeV2: b.home } : {}), ...(b.homeSeat !== undefined ? { seatV2: b.homeSeat } : {}), ...(b.homeSeat !== undefined && b.home === homeOf(b) ? { homeSeat: b.homeSeat } : {}), onBreak: breakers.has(b.id), ...(b.sprite ? { sprite: b.sprite } : {}), ...(HEX.test(b.color ?? '') ? { color: b.color } : {}), meeting: inMeeting.has(b.id) || talkers.has(b.id),
    ...(b.id === moderatorId ? { moderator: true } : {}),
    ...(b.doing === true ? { doing: true } : {}),
  }));
  const flights = state.handoffs
    .filter((h) => ids.has(h.to) && now - h.at <= FLIGHT_WINDOW_MS)
    .map((h): Flight => ({ key: `${h.taskId}:${h.at}`, from: h.from && ids.has(h.from) ? h.from : null, to: h.to }));
  const projects: Record<string, string> = {};
  for (const [id, n] of Object.entries(opts.projects ?? {})) { const t = badgeText(n); if (t) projects[id] = t; }
  return { npcs, flights, projects, meetingSize: inMeeting.size, celebrate: knownIds(opts.celebrate, ids) };
}
