export const MAX_HANDOFF_WORDS = 500;

export function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export const DEFERRED_OPEN = '<!-- deck-deferred ';
export const DEFERRED_CLOSE = '<!-- /deck-deferred -->';
const DEFERRED_RE = /^<!-- deck-deferred m[a-z0-9]{6,32} -->\n[\s\S]*?^<!-- \/deck-deferred -->\n?/gm;

export function deferredBlocks(text: string): string[] {
  return text.match(DEFERRED_RE) ?? [];
}

export function withoutDeferred(text: string): string {
  return text.replace(DEFERRED_RE, '');
}

export type HandoffCheck = { ok: true; words: number } | { ok: false; error: string };

export function checkHandoff(raw: string | null): HandoffCheck {
  const text = raw === null ? null : withoutDeferred(raw);
  if (text === null || !text.trim()) return { ok: false, error: 'falta o handoff do bot em ~/.cockpit/handoffs/<bot>.md' };
  const words = countWords(text);
  if (words > MAX_HANDOFF_WORDS) return { ok: false, error: `handoff com ${words} palavras; o teto é ${MAX_HANDOFF_WORDS}` };
  return { ok: true, words };
}
