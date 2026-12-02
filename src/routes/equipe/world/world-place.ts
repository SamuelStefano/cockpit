import type { DepartmentId } from '../../../../shared/departments';
import type { TeamBotStatus } from '../../../../shared/team-state';

export type PlaceKind = 'office' | 'house' | 'bench' | 'meeting' | 'square';
export interface Place { kind: PlaceKind; house?: string }

export interface PlaceBot {
  id: string;
  mode: TeamBotStatus;
  meeting: boolean;
  onBreak: boolean;
  sector?: DepartmentId | string;
  project?: string;
  home?: string;
}

// Engineering has no shared office: its bots work in their own project house.
const SECTOR_OFFICE: Readonly<Record<string, string>> = {
  direction: 'prefeitura', finance: 'banco', growth: 'estudio', operations: 'servidores',
};

export const sectorOffice = (sector: string | undefined, houses: ReadonlySet<string>): string | null => {
  const id = sector ? SECTOR_OFFICE[sector] : undefined;
  return id && houses.has(id) ? id : null;
};

// One house per bot, derived only from stable fields so it survives reloads:
// explicit home, then project house, then the office of its sector.
export function homeHouse(bot: Pick<PlaceBot, 'home' | 'project' | 'sector'>, houses: ReadonlySet<string>): string | null {
  if (bot.home && houses.has(bot.home)) return bot.home;
  if (bot.project && houses.has(bot.project)) return bot.project;
  return sectorOffice(bot.sector, houses);
}

// Where a bot should be, from its real state. Priority: meeting room, bench (waiting for the
// human), then work (office) or rest (house). A bot with no house and no sector lives on the square.
export function placeOf(bot: PlaceBot, houses: ReadonlySet<string>): Place {
  if (bot.meeting) return { kind: 'meeting' };
  if (bot.mode === 'waiting') return { kind: 'bench' };
  const home = homeHouse(bot, houses);
  if (home === null) return { kind: 'square' };
  if (bot.mode === 'working') return { kind: 'office', house: sectorOffice(bot.sector, houses) ?? home };
  return bot.onBreak ? { kind: 'square' } : { kind: 'house', house: home };
}

// Stable slot for a bot among the bots sharing a house: rank by id, wrap around the slots.
export function slotIndex(id: string, mates: readonly string[], slots: number): number {
  if (slots <= 0) return -1;
  const sorted = [...new Set([...mates, id])].sort();
  return sorted.indexOf(id) % slots;
}
