import { useEffect, useState } from 'react';
import type { DeployWait } from '../../../shared/protocol';

export const DEPLOY_WAIT_POLL_MS = 15_000;
export const DEPLOY_WAIT_MAX_ROWS = 3;

export interface DeployWaitView {
  wait: DeployWait | null;
  get: () => void;
  sessions: readonly { id: string; title: string }[];
  open: (id: string) => void;
}

export function waitedLabel(since: number | undefined, now: number): string | null {
  if (!since) return null;
  const min = Math.max(0, Math.floor((now - since) / 60_000));
  return min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

export function deployWaitSummary(wait: DeployWait, now: number): string {
  const n = wait.turns.length;
  const turns = wait.checkFailed ? 'turnos desconhecidos' : n === 0 ? 'nenhum turno aberto' : n === 1 ? '1 turno aberto' : `${n} turnos abertos`;
  return [['Deploy esperando', waitedLabel(wait.since, now)].filter(Boolean).join(' '), turns].join(' · ');
}

function outcomeOf(wait: DeployWait): string | null {
  if (wait.checkFailed || wait.turns.length === 0) return null;
  return wait.turns.length === 1 ? 'Sai quando terminar' : 'Sai quando terminarem';
}

export function useDeployWaitLine(view: DeployWaitView) {
  const { get, wait, sessions, open } = view;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    get();
    const id = setInterval(get, DEPLOY_WAIT_POLL_MS);
    return () => clearInterval(id);
  }, [get]);
  if (!wait) return null;
  const rows = wait.turns.map((turn, i) => {
    const session = sessions.find((s) => s.id === turn.sessionId);
    const name = session?.title || (turn.sessionId ? `Conversa ${turn.sessionId.slice(0, 8)}` : 'Processo sem conversa identificada');
    return {
      key: turn.sessionId ?? `unknown-${i}`,
      label: turn.queued ? `${name} (mensagem na fila)` : name,
      open: session ? () => open(session.id) : undefined,
    };
  });
  const hidden = Math.max(0, rows.length - DEPLOY_WAIT_MAX_ROWS);
  return {
    summary: deployWaitSummary(wait, Date.now()),
    subject: wait.subject,
    commit: wait.commit,
    rows: rows.slice(0, DEPLOY_WAIT_MAX_ROWS),
    more: hidden ? `+${hidden} ${hidden === 1 ? 'outra' : 'outras'}` : null,
    outcome: outcomeOf(wait),
    expanded,
    toggle: () => setExpanded((v) => !v),
  };
}
