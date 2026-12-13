import type { TeamPendingQuestion } from '../../../shared/protocol';

// `filled` marks text put there by an option tap, which the next tap may replace.
export interface RondaDraft { text: string; filled: boolean }

// Memory only: a sent answer can still be refused, and the card that comes back needs its text.
const drafts = new Map<string, RondaDraft>();
const keyOf = (q: TeamPendingQuestion) => `${q.botId}:${q.at}`;

export function readDraft(q: TeamPendingQuestion): RondaDraft {
  return drafts.get(keyOf(q)) ?? { text: '', filled: false };
}

export function saveDraft(q: TeamPendingQuestion, draft: RondaDraft): void {
  if (draft.text) drafts.set(keyOf(q), draft);
  else drafts.delete(keyOf(q));
}

export function pruneDrafts(open: readonly TeamPendingQuestion[]): void {
  const keep = new Set(open.map(keyOf));
  for (const key of drafts.keys()) if (!keep.has(key)) drafts.delete(key);
}
