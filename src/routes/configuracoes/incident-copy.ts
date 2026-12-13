interface Copy { label: string; action: string }

const COPY: Record<string, Copy> = {
  'ctx-hard': { label: 'Sessão grande demais', action: 'Faça handoff para uma sessão nova.' },
  'resume-ctx-cap': { label: 'Retomada cancelada: sessão grande', action: 'Faça handoff e continue na sessão nova.' },
  'auth-expired': { label: 'Login do Claude expirou', action: 'Entre de novo na conta Claude desta máquina.' },
  'run-error': { label: 'Turno terminou com erro', action: 'Abra a sessão, leia o erro e reenvie o pedido.' },
  'silent-death': { label: 'Turno morreu sem resposta', action: 'Reenvie o pedido. Se repetir, peça para investigar.' },
  'oom-kill': { label: 'Faltou memória na máquina', action: 'Rode menos sessões ao mesmo tempo.' },
  'external-kill': { label: 'Turno morto por fora do Deck', action: 'Nada a fazer se houve deploy; se repetir, veja a memória.' },
  'external-kill-give-up': { label: 'Retomada desistiu após várias mortes', action: 'Veja deploys e memória, depois retome a sessão.' },
  'reaped': { label: 'Turno parado foi encerrado', action: 'Abra a sessão e peça para continuar.' },
  'resume-exhausted': { label: 'Retomada automática falhou', action: 'Abra a sessão e retome manualmente.' },
  'orphan-resume': { label: 'Retomado após reinício', action: 'Nada a fazer, a retomada é automática.' },
  'cli-too-old': { label: 'Claude Code desatualizado', action: 'Confira a versão em "Claude Code e Deck" e atualize.' },
  'parked-requeue-cap': { label: 'Item da fila falhou várias vezes', action: 'Revise o item na fila e retome ou apague.' },
  'parked-resume-morto': { label: 'Item da fila perdeu a conversa', action: 'Confira o resultado: rodou como conversa nova.' },
  'team-unreadable': { label: 'Arquivo da equipe ilegível', action: 'Restaure o ~/.cockpit/team.json.' },
  'parked-migrate-reject': { label: 'Pedido em espera foi perdido', action: 'Reenvie o pedido na sessão.' },
  'file-lock-timeout': { label: 'Arquivo interno ficou travado', action: 'Se repetir, reinicie o Deck quando ocioso.' },
};

export function incidentCopy(kind: string): Copy {
  return Object.hasOwn(COPY, kind) ? COPY[kind] : { label: `Outro (${kind})`, action: 'Peça para investigar.' };
}
