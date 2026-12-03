export type FishId = 'lambari' | 'tilapia' | 'bagre' | 'baiacu' | 'dourado';
export type Rarity = 'comum' | 'incomum' | 'raro';

export interface Fish { id: FishId; name: string; rarity: Rarity; weight: number; frame: number }

export const FISH: readonly Fish[] = [
  { id: 'lambari', name: 'Lambari de Pixel', rarity: 'comum', weight: 40, frame: 0 },
  { id: 'tilapia', name: 'Tilápia do Deploy', rarity: 'comum', weight: 30, frame: 1 },
  { id: 'bagre', name: 'Bagre Madrugador', rarity: 'incomum', weight: 16, frame: 2 },
  { id: 'baiacu', name: 'Baiacu Estufado', rarity: 'incomum', weight: 10, frame: 3 },
  { id: 'dourado', name: 'Dourado Lendário', rarity: 'raro', weight: 4, frame: 4 },
];

export interface FishingTiming { castMs: number; waitMinMs: number; waitMaxMs: number; biteMs: number }
export const TIMING: FishingTiming = { castMs: 450, waitMinMs: 2000, waitMaxMs: 6500, biteMs: 1100 };
export const FAST_TIMING: FishingTiming = { castMs: 450, waitMinMs: 1200, waitMaxMs: 1200, biteMs: 3000 };

export const fishingTiming = (search: string): FishingTiming => {
  const q = new URLSearchParams(search);
  return q.get('demo') === '1' && q.get('peixe') === 'rapido' ? FAST_TIMING : TIMING;
};

export type FishingState =
  | { phase: 'idle' }
  | { phase: 'casting'; since: number; until: number }
  | { phase: 'waiting'; until: number }
  | { phase: 'bite'; until: number };

export type FishingEvent = { type: 'cast' } | { type: 'bite' } | { type: 'catch'; fish: Fish } | { type: 'miss'; reason: 'early' | 'late' };

export function pickFish(roll: number, fish: readonly Fish[] = FISH): Fish {
  let left = roll * fish.reduce((sum, f) => sum + f.weight, 0);
  for (const f of fish) {
    left -= f.weight;
    if (left < 0) return f;
  }
  return fish[fish.length - 1]!;
}

export class Fishing {
  state: FishingState = { phase: 'idle' };

  constructor(private readonly rng: () => number, private readonly now: () => number, private readonly timing: FishingTiming = TIMING) {}

  get active(): boolean {
    return this.state.phase !== 'idle';
  }

  press(): FishingEvent | null {
    const expired = this.tick();
    if (expired?.type === 'miss') return expired;
    const s = this.state;
    const t = this.now();
    if (s.phase === 'idle') {
      this.state = { phase: 'casting', since: t, until: t + this.timing.castMs };
      return { type: 'cast' };
    }
    if (s.phase === 'casting') return null;
    this.state = { phase: 'idle' };
    return s.phase === 'bite' ? { type: 'catch', fish: pickFish(this.rng()) } : { type: 'miss', reason: 'early' };
  }

  tick(): FishingEvent | null {
    const s = this.state;
    const t = this.now();
    if (s.phase === 'idle' || t < s.until) return null;
    if (s.phase === 'casting') {
      const { waitMinMs, waitMaxMs } = this.timing;
      this.state = { phase: 'waiting', until: t + waitMinMs + this.rng() * (waitMaxMs - waitMinMs) };
      return null;
    }
    if (s.phase === 'waiting') {
      this.state = { phase: 'bite', until: t + this.timing.biteMs };
      return { type: 'bite' };
    }
    this.state = { phase: 'idle' };
    return { type: 'miss', reason: 'late' };
  }

  cancel(): void {
    this.state = { phase: 'idle' };
  }
}
