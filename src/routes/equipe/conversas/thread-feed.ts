import { involves, type TeamMessage } from '../../../../shared/team-messages';

export const FEED_LIMIT = 300;
export const THREAD_GAP_MS = 30 * 60_000;

export interface FeedThread {
  key: string;
  pair: [string, string];
  items: TeamMessage[];
  lastTs: number;
}

export interface FeedFilter {
  botId?: string;
  query?: string;
}

const pairOf = (m: Pick<TeamMessage, 'from' | 'to'>): [string, string] => (m.from < m.to ? [m.from, m.to] : [m.to, m.from]);

export function groupThreads(log: TeamMessage[], gapMs = THREAD_GAP_MS): FeedThread[] {
  const open = new Map<string, FeedThread>();
  const out: FeedThread[] = [];
  for (const m of [...log].sort((a, b) => a.ts - b.ts)) {
    const pair = pairOf(m);
    const pk = `${pair[0]}\u0000${pair[1]}`;
    const cur = open.get(pk);
    if (cur && m.ts - cur.lastTs <= gapMs) {
      cur.items.push(m);
      cur.lastTs = m.ts;
      continue;
    }
    const t: FeedThread = { key: m.id, pair, items: [m], lastTs: m.ts };
    open.set(pk, t);
    out.push(t);
  }
  return out.sort((a, b) => b.lastTs - a.lastTs);
}

export function filterFeed(log: TeamMessage[], f: FeedFilter, nameOf: (id: string) => string): TeamMessage[] {
  const q = f.query?.trim().toLowerCase() ?? '';
  return log.filter((m) =>
    (!f.botId || involves(m, f.botId))
    && (!q || m.text.toLowerCase().includes(q) || nameOf(m.from).toLowerCase().includes(q) || nameOf(m.to).toLowerCase().includes(q)));
}

export function feedBots(log: TeamMessage[]): string[] {
  const ids = new Set<string>();
  for (const m of log) { ids.add(m.from); ids.add(m.to); }
  return [...ids];
}

const CLOCK = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const DAY = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' });

export const brtClock = (ts: number) => CLOCK.format(ts);
export const brtDay = (ts: number) => DAY.format(ts);

export function dayLabel(ts: number, now = Date.now()): string {
  const d = brtDay(ts);
  if (d === brtDay(now)) return 'Hoje';
  if (d === brtDay(now - 86_400_000)) return 'Ontem';
  return d;
}

export const isLongText = (text: string) => text.length > 280 || text.split('\n').length > 3;

const PLAIN_REASONS: [RegExp, string][] = [
  [/^cadeia longa demais/, 'A troca de respostas entre os dois ficou longa demais e parecia um ciclo.'],
  [/^equipe pausada$/, 'A equipe estava pausada.'],
  [/^teto de (\d+) mensagens por hora$/, 'O remetente já tinha mandado $1 mensagens em uma hora, que é o limite.'],
];

export function plainReason(m: Pick<TeamMessage, 'status' | 'reason' | 'deferred'>): string | undefined {
  if (m.deferred && (m.status === 'delivered' || m.status === 'queued')) return 'A troca de respostas ficou longa: o agente recebe como registro no próximo turno livre.';
  if (m.status === 'delivered') return undefined;
  if (!m.reason) return m.status === 'queued' ? 'O agente estava ocupado e a mensagem entrou na fila.' : undefined;
  const rule = PLAIN_REASONS.find(([re]) => re.test(m.reason!));
  return rule ? rule[1].replace('$1', rule[0].exec(m.reason)?.[1] ?? '') : m.reason;
}
