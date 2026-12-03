export const WALK_STRIDE_PX = 39;
export const RUN_STRIDE_PX = 42;
export const HEAR_NEAR_PX = 32;
export const HEAR_FAR_PX = 320;
export const PAN_RANGE_PX = 240;
export const SOUND_MUTE_STORAGE_KEY = 'deck.world.muted';

export interface StepTick { step: boolean; acc: number }

// Distance based, so the cadence follows the speed. Standing still primes the
// accumulator: the first step lands halfway into a stride.
export function footstepTick(acc: number, movedPx: number, running: boolean): StepTick {
  const stride = running ? RUN_STRIDE_PX : WALK_STRIDE_PX;
  if (movedPx <= 0) return { step: false, acc: stride / 2 };
  const next = acc + movedPx;
  return next >= stride ? { step: true, acc: next % stride } : { step: false, acc: next };
}

export function distanceGain(dist: number, near = HEAR_NEAR_PX, far = HEAR_FAR_PX): number {
  if (!(dist < far)) return 0;
  if (dist <= near) return 1;
  const k = (far - dist) / (far - near);
  return k * k;
}

export interface EngineSource { x: number; y: number; moving: boolean }
export interface EngineMix { gain: number; pan: number }

export function engineMix(listener: { x: number; y: number }, sources: readonly EngineSource[]): EngineMix {
  let gain = 0;
  let pan = 0;
  for (const s of sources) {
    const g = distanceGain(Math.hypot(s.x - listener.x, s.y - listener.y)) * (s.moving ? 1 : 0.35);
    if (g <= gain) continue;
    gain = g;
    pan = Math.max(-1, Math.min(1, (s.x - listener.x) / PAN_RANGE_PX));
  }
  return { gain, pan };
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadMuted(store?: Store): boolean {
  try { return (store ?? localStorage).getItem(SOUND_MUTE_STORAGE_KEY) === '1'; } catch { return false; }
}

export function saveMuted(muted: boolean, store?: Store): void {
  try { (store ?? localStorage).setItem(SOUND_MUTE_STORAGE_KEY, muted ? '1' : '0'); } catch { return; }
}
