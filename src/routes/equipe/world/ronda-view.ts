import type { RondaItem } from '../../../../shared/ronda';
import { buildRonda } from '../../../../shared/ronda';
import { PANEL_ALERT_TEXT } from '../../../../shared/village-alerts';
import { CAUSE_TEXT, type PanelFeed } from './world-panel';

export type RondaAction = 'answer' | 'resend' | 'resume' | 'assign' | null;
export interface RondaRow { item: RondaItem; title: string; detail: string; age: string; action: RondaAction; name?: string }
export type RondaView = { status: 'loading' | 'offline' } | { status: 'live'; rows: RondaRow[] };

export function ageText(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} d`;
}

function describe(item: RondaItem, nameOf: (id: string) => string, taskTitle: (id: string) => string | undefined): Omit<RondaRow, 'item' | 'age'> {
  switch (item.kind) {
    case 'question': return { title: `Pergunta de ${nameOf(item.agentId)}`, name: nameOf(item.agentId), detail: item.queued ? `${item.queued} ${item.queued === 1 ? 'mensagem' : 'mensagens'} esperando` : '', action: 'answer' };
    case 'house-blocked': return { title: `${nameOf(item.agentId)} está travado`, detail: 'o último recado foi barrado', action: null };
    case 'hop': return { title: `Recado de ${nameOf(item.from)} para ${nameOf(item.to)}`, detail: `retido: ${CAUSE_TEXT[item.cause]}`, action: item.resendable ? 'resend' : null };
    case 'pause': return { title: 'Equipe pausada', detail: item.by === 'student' ? 'pausada por um aluno' : 'nenhum bot manda recado', action: 'resume' };
    case 'task': return { title: taskTitle(item.taskId) ?? 'Tarefa sem título', detail: 'tarefa aberta sem dono', action: 'assign' };
    case 'alert': return { title: PANEL_ALERT_TEXT[item.alert], detail: `com ${item.owner === 'iris' ? 'Íris' : 'Ada'}`, action: null };
  }
}

export function rondaView(feed: PanelFeed, nameOf: (id: string) => string, taskTitle: (id: string) => string | undefined): RondaView {
  if (feed.status !== 'live') return { status: feed.status };
  const now = feed.panel.clock.now;
  const items = buildRonda(feed.panel).sort((a, b) => Number(b.kind === 'question') - Number(a.kind === 'question'));
  return { status: 'live', rows: items.map((item) => ({ item, ...describe(item, nameOf, taskTitle), age: ageText(now - item.since) })) };
}

export function meetingFromItem(item: RondaItem, title: string): { participants: string[]; question: string } {
  switch (item.kind) {
    case 'question':
    case 'house-blocked': return { participants: [item.agentId], question: title };
    case 'hop': return { participants: item.from === item.to ? [item.from] : [item.from, item.to], question: title };
    default: return { participants: [], question: title };
  }
}
