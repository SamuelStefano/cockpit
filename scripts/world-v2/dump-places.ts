import { readFileSync, writeFileSync } from 'node:fs';
import { buildLayout, resolvePlaced, type PlacedNpc } from '../../src/routes/equipe/world/world-v2-layout';
import type { V2Map } from '../../src/routes/equipe/world/world-v2-check';

type Mode = 'working' | 'idle' | 'waiting';
interface Spec { id: string; sector?: string; modes: Mode[]; meeting: boolean[] }

const homes: Record<string, { house: string; seat: number }> = JSON.parse(readFileSync('scripts/team-homes.json', 'utf8')).homes;
const idle: Mode = 'idle';
const SPECS: Spec[] = [
  { id: 'otto', sector: 'engineering', modes: [idle, 'working', 'working', 'working', idle], meeting: [false, false, false, true, false] },
  { id: 'lara', sector: 'engineering', modes: [idle, idle, 'waiting', 'waiting', idle], meeting: [false, false, false, false, false] },
  { id: 'goku', sector: 'engineering', modes: [idle, idle, idle, idle, idle], meeting: [false, false, false, false, false] },
  { id: 'iris', sector: 'direction', modes: [idle, 'working', 'working', 'working', idle], meeting: [false, false, false, true, false] },
  { id: 'ada', sector: 'operations', modes: [idle, 'working', 'working', 'working', idle], meeting: [false, false, false, false, false] },
  { id: 'lorena', sector: 'security', modes: [idle, idle, idle, idle, idle], meeting: [false, false, false, false, false] },
  { id: 'maria-e2e', modes: [idle, idle, idle, idle, idle], meeting: [false, false, false, false, false] },
  { id: 'joao-e2e', modes: [idle, idle, idle, idle, idle], meeting: [false, false, false, false, false] },
];

const map = JSON.parse(readFileSync('public/world/v2/world.tmj', 'utf8')) as V2Map;
const layout = buildLayout(map);
const out: Record<string, Record<string, unknown>> = {};
for (let phase = 0; phase < 5; phase++) {
  const npcs: PlacedNpc[] = SPECS.map((s) => {
    const h = homes[s.id];
    return { id: s.id, home: h?.house ?? '', homeV2: h?.house, seatV2: h?.seat, sector: s.sector, mode: s.modes[phase]!, meeting: s.meeting[phase]!, moderator: s.id === 'iris' && s.meeting[phase]! };
  });
  const seats = resolvePlaced(layout, npcs);
  out[String(phase)] = Object.fromEntries([...seats].map(([id, s]) => [id, { tile: [s.tile.x, s.tile.y], kind: s.kind, seated: s.seated, face: s.face, mode: npcs.find((n) => n.id === id)!.mode, entry: s.entry ? [s.entry.x, s.entry.y] : null }]));
}
writeFileSync(process.argv[2] ?? 'places.json', JSON.stringify(out));
console.log(JSON.stringify(out).slice(0, 1500));
