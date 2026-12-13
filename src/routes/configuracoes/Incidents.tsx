import { useEffect } from 'react';
import { Button } from '../../components/primitives';
import type { IncidentSummary } from '../../../shared/protocol';
import { incidentCopy } from './incident-copy';
import { SettingsCard } from './SettingsCard';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function Incidents({ summary, onGet }: { summary: IncidentSummary | null; onGet: () => void }) {
  useEffect(() => { onGet(); }, [onGet]);
  return (
    <SettingsCard
      title="Falhas de turno"
      description={summary?.since ? `Dados desde ${when(summary.since)}. O registro apaga o que é antigo.` : undefined}
      actions={<Button variant="secondary" size="sm" icon="rotate" onClick={onGet}>Atualizar</Button>}
    >
      {summary?.triagerKey === false && <p className="text-[13px] text-amber-400">triador sem chave</p>}
      {!summary && <p className="text-[13px] text-neutral-500">Carregando…</p>}
      {summary?.error && <p className="text-[13px] text-amber-400">Não consegui ler o registro de falhas.</p>}
      {summary && !summary.error && summary.groups.length === 0 && <p className="text-[13px] text-neutral-500">Nenhuma falha registrada.</p>}
      <ul className="divide-y divide-neutral-800">
        {summary?.groups.map((g) => {
          const { label, action } = incidentCopy(g.kind);
          return (
            <li key={g.kind} className="py-2.5 wrap-anywhere">
              <p className="text-[13px] font-medium text-neutral-100">{label}</p>
              <p className="text-[12px] text-neutral-400">{action}</p>
              <p className="mt-1 text-[12px] text-neutral-500">
                24h: {g.count24h} · 7 dias: {g.count7d} · sessões (7 dias): {g.sessions7d} · última: {when(g.lastAt)}
              </p>
            </li>
          );
        })}
      </ul>
    </SettingsCard>
  );
}
