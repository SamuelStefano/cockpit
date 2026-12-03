import { runSpeed } from './world-run';

export const AVATAR_SPEED = 130;

export const avatarStep = (dtMs: number, running: boolean): number => (runSpeed(AVATAR_SPEED, running) * dtMs) / 1000;

const ANIM_MAX = 2.5;

// The speed buttons move only the player. Above 1x the player runs the same frame step several
// times, so collisions and car physics behave exactly as at 1x.
export const playerTicks = (dtMs: number, speed: number): number[] => (speed < 1 ? [dtMs * speed] : Array<number>(Math.round(speed)).fill(dtMs));

export const gaitScale = (speed: number): number => Math.min(ANIM_MAX, speed);

export const WORLD_SPEED_STORAGE_KEY = 'deck.world.speed';
export const WORLD_SPEEDS = [0.5, 1, 2, 4] as const;
export const DEFAULT_WORLD_SPEED = 1;

export const speedLabel = (s: number): string => `${String(s).replace('.', ',')}x`;

export const clampSpeed = (s: number): number => {
  if (!Number.isFinite(s)) return DEFAULT_WORLD_SPEED;
  return WORLD_SPEEDS.reduce((best, v) => (Math.abs(v - s) < Math.abs(best - s) ? v : best), DEFAULT_WORLD_SPEED as number);
};

export const stepSpeed = (s: number, dir: 1 | -1): number => {
  const i = WORLD_SPEEDS.indexOf(clampSpeed(s) as (typeof WORLD_SPEEDS)[number]);
  return WORLD_SPEEDS[Math.max(0, Math.min(WORLD_SPEEDS.length - 1, i + dir))]!;
};

export const parseStoredSpeed = (raw: string | null): number => {
  if (raw === null) return DEFAULT_WORLD_SPEED;
  const n = Number(raw);
  return (WORLD_SPEEDS as readonly number[]).includes(n) ? n : DEFAULT_WORLD_SPEED;
};
