import type { TeamWallItem, TeamWallStatus, TeamWallStep } from '../../../../shared/team-wall';
import { objects, propsOf, type V2Map } from './world-v2-check';

export interface WallRect { x: number; y: number; w: number; h: number }
export type WallTile = WallRect & ({ kind: 'agent'; item: TeamWallItem } | { kind: 'more'; count: number } | { kind: 'empty' });

export const WALL_CELL = { w: 28, h: 24, gap: 2 } as const;
export const WALL_NAME_CHARS = 5;
export const WALL_POLL_MS = 4000;

export const wallBays = (m: V2Map): WallRect[] => objects(m)
  .filter((o) => propsOf(o).kind === 'wall-screen')
  .map((o) => ({ x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.width), h: Math.round(o.height) }))
  .sort((a, b) => a.x - b.x);

const fit = (space: number, cell: number): number => Math.max(0, Math.floor((space + WALL_CELL.gap) / (cell + WALL_CELL.gap)));

// Row by row across all the wings, each grid centred in its bay.
export function wallSlots(bays: readonly WallRect[]): WallRect[] {
  const grids = bays.map((b) => {
    const cols = fit(b.w, WALL_CELL.w);
    const rows = fit(b.h, WALL_CELL.h);
    const x = b.x + Math.floor((b.w - cols * (WALL_CELL.w + WALL_CELL.gap) + WALL_CELL.gap) / 2);
    const y = b.y + Math.floor((b.h - rows * (WALL_CELL.h + WALL_CELL.gap) + WALL_CELL.gap) / 2);
    return { x, y, cols, rows };
  });
  const out: WallRect[] = [];
  for (let r = 0; r < Math.max(0, ...grids.map((g) => g.rows)); r++) {
    for (const g of grids) {
      if (r >= g.rows) continue;
      for (let c = 0; c < g.cols; c++) out.push({ x: g.x + c * (WALL_CELL.w + WALL_CELL.gap), y: g.y + r * (WALL_CELL.h + WALL_CELL.gap), w: WALL_CELL.w, h: WALL_CELL.h });
    }
  }
  return out;
}

export const orderWall = (items: readonly TeamWallItem[]): TeamWallItem[] =>
  [...items].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR') || a.agentId.localeCompare(b.agentId));

export function wallTiles(slots: readonly WallRect[], items: readonly TeamWallItem[]): WallTile[] {
  const sorted = orderWall(items);
  const shown = sorted.length > slots.length ? slots.length - 1 : sorted.length;
  return slots.map((s, i): WallTile => {
    if (i < shown) return { ...s, kind: 'agent', item: sorted[i]! };
    if (i === shown && sorted.length > shown) return { ...s, kind: 'more', count: sorted.length - shown };
    return { ...s, kind: 'empty' };
  });
}

const inside = (r: WallRect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

export function hitWall(tiles: readonly WallTile[], x: number, y: number): string | null {
  const t = tiles.find((s) => inside(s, x, y));
  return t?.kind === 'agent' ? t.item.agentId : null;
}

export const wallInView = (bays: readonly WallRect[], view: WallRect): boolean =>
  view.w > 0 && view.h > 0 && bays.some((b) => b.x < view.x + view.w && view.x < b.x + b.w && b.y < view.y + view.h && view.y < b.y + b.h);

export const wallName = (nome: string): string => [...(nome.trim().split(/\s+/)[0] ?? '')].slice(0, WALL_NAME_CHARS).join('');

export const wallBadge = (paralelas: number): string | null => (paralelas > 0 ? `+${Math.min(99, Math.floor(paralelas))}` : null);

export const WALL_COLORS: Record<TeamWallStatus, { edge: number; screen: number; ink: string }> = {
  working: { edge: 0x3fd17f, screen: 0x156a4e, ink: '#ffffff' },
  waiting: { edge: 0xf0a830, screen: 0x52321f, ink: '#fff4b0' },
  idle: { edge: 0x8d8a85, screen: 0x474b6b, ink: '#e3cba6' },
  offline: { edge: 0x2a1d2e, screen: 0x1b1420, ink: '#6b7192' },
};

// 7x7 bitmaps, '#' = lit pixel.
export const WALL_ICONS: Record<TeamWallStep, readonly string[]> = {
  thinking: ['..###..', '.#...#.', '.#...#.', '..###..', '..#....', '.......', '.#.....'],
  reading: ['.......', '###.###', '#..#..#', '#..#..#', '#..#..#', '###.###', '...#...'],
  editing: ['.....##', '....###', '...###.', '..###..', '.###...', '##.....', '#......'],
  running: ['#......', '.#.....', '..#....', '.#.....', '#......', '.......', '...####'],
  searching: ['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....##.', '.....##'],
  web: ['..###..', '.#.#.#.', '#..#..#', '#######', '#..#..#', '.#.#.#.', '..###..'],
  delegating: ['...#...', '..###..', '...#...', '.#####.', '.#...#.', '###.###', '###.###'],
  messaging: ['#######', '##...##', '#.#.#.#', '#..#..#', '#.....#', '#######', '.......'],
  tool: ['##...##', '##..###', '...###.', '..###..', '.###...', '###..##', '##...##'],
  waiting: ['#######', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#.#.#.', '#######'],
  idle: ['.......', '.####..', '...#...', '..#....', '.####..', '.....##', '.......'],
};

export function wallFrame(now: number): { scroll: number; blink: boolean } {
  return { scroll: Math.floor(now / 250) % 4, blink: Math.floor(now / 500) % 2 === 0 };
}
