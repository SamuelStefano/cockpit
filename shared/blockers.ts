export const BLOCKER_LIMITS = { text: 280, owner: 40, items: 50, endpoint: 1024, subscriptions: 10 } as const;
export const BLOCKER_ID_RE = /^[a-f0-9]{12}$/;

export interface Blocker { id: string; owner: string; text: string; at: number }

export function cleanBlockerField(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return t && [...t].length <= max ? t : null;
}
