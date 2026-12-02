export interface SearchableBot { id: string; name: string; label: string }

const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Name prefix first, then name substring, then role substring; ties keep the input order.
export function searchBots<T extends SearchableBot>(bots: T[], query: string, limit = 8): T[] {
  const q = norm(query);
  if (!q) return [];
  const scored: { bot: T; rank: number; i: number }[] = [];
  bots.forEach((bot, i) => {
    const name = norm(bot.name);
    const rank = name.startsWith(q) ? 0 : name.includes(q) ? 1 : norm(bot.label).includes(q) ? 2 : -1;
    if (rank >= 0) scored.push({ bot, rank, i });
  });
  return scored.sort((a, b) => a.rank - b.rank || a.i - b.i).slice(0, limit).map((s) => s.bot);
}
