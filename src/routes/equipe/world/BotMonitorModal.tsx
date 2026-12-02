import { useEffect, useRef } from 'react';
import type { TeamBot } from '../../../../shared/protocol';
import type { TeamBotStatus } from '../../../../shared/team-state';
import type { MonitorLine, MonitorStatus, MonitorTool } from '../../../../shared/bot-monitor';
import { Modal } from '../../../components/primitives/Modal';
import { useBotMonitor } from './useBotMonitor';

interface BotMonitorModalProps {
  bot: TeamBot;
  state?: TeamBotStatus | 'no-session';
  following: boolean;
  onClose: () => void;
  onTalk: () => void;
  onOpenPc: () => void;
  onFollow: () => void;
}

const STATE_LABEL: Record<string, { text: string; dot: string }> = {
  working: { text: 'Trabalhando', dot: '#3FD17F' },
  waiting: { text: 'Esperando você', dot: '#ffd166' },
  idle: { text: 'Livre', dot: '#9a948c' },
  'no-session': { text: 'Sem sessão', dot: '#5c5750' },
};

const TOOL_LABEL: Record<MonitorTool, string> = {
  shell: '$ shell',
  edit: '✎ editar',
  read: '▤ ler',
  web: '◍ web',
  mcp: '⚙ mcp',
  agent: '☻ agente',
};

const STATUS_MESSAGE: Partial<Record<MonitorStatus, string>> = {
  loading: 'Carregando a atividade...',
  'no-session': 'Este bot não tem sessão ativa no momento.',
  denied: 'Você não tem permissão para ver esta atividade.',
};

const btn = 'rounded-md border px-3 py-1.5 text-xs font-medium pointer-coarse:min-h-11 pointer-coarse:px-4';
const btnOff = 'border-neutral-700 bg-neutral-800 text-neutral-200 hover:bg-neutral-700';
const btnOn = 'border-[#3FD17F]/50 bg-[#3FD17F]/15 text-[#3FD17F] hover:bg-[#3FD17F]/25';

function Line({ line }: { line: MonitorLine }) {
  if (line.kind === 'user') {
    return (
      <div className="flex justify-end" data-kind="user">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-[#3FD17F]/15 px-3 py-2 text-sm text-neutral-100">{line.text}</p>
      </div>
    );
  }
  if (line.kind === 'thinking') {
    return (
      <details className="text-xs text-neutral-400" data-kind="thinking">
        <summary className="cursor-pointer select-none">Pensamento</summary>
        <p className="mt-1 whitespace-pre-wrap break-words border-l border-neutral-700 pl-3 italic">{line.text}</p>
      </details>
    );
  }
  if (line.kind === 'tool') {
    return (
      <div className="min-w-0 rounded-md border border-neutral-800 bg-neutral-950 px-2.5 py-1.5 font-mono text-xs text-neutral-300" data-kind="tool">
        <span className="mr-2 text-[#3FD17F]">{line.tool ? TOOL_LABEL[line.tool] : '⚙ ferramenta'}</span>
        <span className="whitespace-pre-wrap break-all">{line.text}</span>
      </div>
    );
  }
  return <p className="whitespace-pre-wrap break-words text-sm text-neutral-100" data-kind="assistant">{line.text}</p>;
}

export function BotMonitorModal({ bot, state = 'no-session', following, onClose, onTalk, onOpenPc, onFollow }: BotMonitorModalProps) {
  const { lines, status, error } = useBotMonitor(bot.id);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const badge = STATE_LABEL[state] ?? STATE_LABEL['no-session'];

  useEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const message = error ? `Não foi possível carregar a atividade: ${error}` : STATUS_MESSAGE[status] ?? (lines.length === 0 ? 'Nenhuma atividade ainda.' : null);

  return (
    <Modal open onClose={onClose} fill maxWidth="max-w-3xl" label={`Monitor de ${bot.name}`}>
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-800 px-4 py-2.5">
        <div className="flex min-w-0 basis-full items-center gap-2 sm:flex-1 sm:basis-0">
          <span className="truncate text-sm font-semibold text-neutral-100">{bot.name}</span>
          {bot.label && <span className="truncate text-xs text-neutral-400">{bot.label}</span>}
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-200" data-state={state}>
            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: badge.dot }} />
            {badge.text}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={`${btn} ${btnOn}`} onClick={onTalk}>Conversar</button>
          <button type="button" className={`${btn} ${btnOff}`} onClick={onOpenPc}>Ver o PC</button>
          <button type="button" className={`${btn} ${following ? btnOn : btnOff}`} aria-pressed={following} onClick={onFollow}>{following ? 'Seguindo' : 'Seguir'}</button>
          <button type="button" className={`${btn} ${btnOff}`} aria-label="Fechar" title="Fechar (Esc)" onClick={onClose}>✕</button>
        </div>
      </div>
      <div
        ref={scroller}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
      >
        {message && <p role={error ? 'alert' : 'status'} className={`m-auto text-center text-sm ${error || status === 'denied' ? 'text-red-300' : 'text-neutral-400'}`}>{message}</p>}
        {lines.map((l) => <Line key={l.id} line={l} />)}
      </div>
    </Modal>
  );
}
