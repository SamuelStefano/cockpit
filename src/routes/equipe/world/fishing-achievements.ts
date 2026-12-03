import { FISH, type FishId } from './fishing-logic';

export const FISHING_STORAGE_KEY = 'deck.world.fishing';

export type AchievementId = 'first' | 'rare' | 'all';
export interface Achievement { id: AchievementId; title: string; hint: string; done: (caught: Progress['caught']) => boolean }

export interface Progress { caught: Partial<Record<FishId, number>>; unlocked: AchievementId[] }

export const ACHIEVEMENTS: readonly Achievement[] = [
  { id: 'first', title: 'Primeira fisgada', hint: 'Pesque um peixe', done: (c) => Object.keys(c).length > 0 },
  { id: 'rare', title: 'Lenda das águas', hint: 'Pesque o peixe raro', done: (c) => FISH.some((f) => f.rarity === 'raro' && !!c[f.id]) },
  { id: 'all', title: 'Aquário completo', hint: 'Pesque todas as espécies', done: (c) => FISH.every((f) => !!c[f.id]) },
];

export const emptyProgress = (): Progress => ({ caught: {}, unlocked: [] });

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadProgress(store?: Store): Progress {
  try {
    const raw = JSON.parse((store ?? localStorage).getItem(FISHING_STORAGE_KEY) ?? 'null') as Partial<Progress> | null;
    const caught: Progress['caught'] = {};
    for (const f of FISH) {
      const n = raw?.caught?.[f.id];
      if (typeof n === 'number' && n > 0) caught[f.id] = Math.floor(n);
    }
    const unlocked = ACHIEVEMENTS.map((a) => a.id).filter((id) => Array.isArray(raw?.unlocked) && raw.unlocked.includes(id));
    return { caught, unlocked };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: Progress, store?: Store): void {
  try { (store ?? localStorage).setItem(FISHING_STORAGE_KEY, JSON.stringify(p)); } catch { return; }
}

export function recordCatch(p: Progress, id: FishId): { progress: Progress; fresh: Achievement[] } {
  const caught = { ...p.caught, [id]: (p.caught[id] ?? 0) + 1 };
  const fresh = ACHIEVEMENTS.filter((a) => !p.unlocked.includes(a.id) && a.done(caught));
  return { progress: { caught, unlocked: [...p.unlocked, ...fresh.map((a) => a.id)] }, fresh };
}
