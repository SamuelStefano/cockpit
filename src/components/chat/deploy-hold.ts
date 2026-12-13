import { useNowTick } from './useNowTick';

// Whole minutes left, rounded up so the line never promises less than the hold.
export function deployHoldLabel(until: number | undefined, now: number): string | null {
  if (!until || until <= now) return null;
  return `Atualizando o Deck: bots voltam em até ${Math.max(1, Math.ceil((until - now) / 60_000))} min`;
}

// Ticks while a hold is on, so the line counts down and leaves by itself at the
// deadline even when no stats frame arrives (the backend is restarting).
export function useDeployHold(until: number | undefined): string | null {
  const now = useNowTick(!!until && until > Date.now());
  return deployHoldLabel(until, now);
}
