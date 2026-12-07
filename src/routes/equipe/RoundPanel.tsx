import { useEffect, useState } from 'react';
import { VILLAGE_MAX_DAILY_CAP, type VillagePlanView } from '../../../shared/village';
import type { VillageRoundApi } from '../../cockpit/useVillageRound';

const btn = 'rounded-md border px-3 py-1.5 text-xs font-medium disabled:opacity-40 pointer-coarse:min-h-11';
const BLOCKED_TEXT: Record<NonNullable<VillagePlanView['blocked']>, string> = { paused: 'A vila está pausada: nada seria feito.', disabled: 'A rodada está desligada: com ela ligada, faria isto.' };

function PlanList({ title, items }: { title: string; items: { botId: string; taskId: string }[] }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="text-neutral-400">{title} ({items.length})</p>
      <ul className="ml-3 list-disc">{items.map((i) => <li key={`${i.botId}:${i.taskId}`}><b>{i.botId}</b> · {i.taskId}</li>)}</ul>
    </div>
  );
}

export function RoundPanel({ api, onClose }: { api: VillageRoundApi; onClose: () => void }) {
  const { view, plan, onGet, onDry, onConfig } = api;
  const [cap, setCap] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { onGet(); onDry(); }, [onGet, onDry]);
  const dailyCap = cap ?? view?.dailyCap ?? 1;
  const save = () => { onConfig({ enabled: true, dailyCap }); setConfirming(false); };
  return (
    <div role="dialog" aria-label="Rodada automática" className="absolute right-2 top-12 z-10 flex max-h-[calc(100%-4rem)] w-80 max-w-[calc(100%-1rem)] flex-col gap-2 overflow-y-auto rounded-xl border border-white/10 bg-neutral-950/90 p-3 text-xs text-neutral-200 backdrop-blur">
      <div className="flex items-center justify-between">
        <b className="text-[13px]">Rodada automática</b>
        <button type="button" aria-label="Fechar" className="px-1 text-neutral-400 hover:text-white" onClick={onClose}>×</button>
      </div>
      {view ? (
        <p>{view.enabled ? 'Ligada' : 'Desligada'} · limite de {view.dailyCap} por dia{view.paused ? ' · vila pausada' : ''} · {view.claimed.length} em andamento</p>
      ) : <p className="text-neutral-400">Carregando configuração...</p>}
      <section className="flex flex-col gap-1 rounded-md border border-white/10 p-2">
        <div className="flex items-center justify-between">
          <b>O que a rodada faria agora</b>
          <button type="button" className={`${btn} border-white/10`} onClick={onDry}>Atualizar</button>
        </div>
        {!plan ? <p className="text-neutral-400">Calculando prévia...</p> : (
          <>
            {plan.blocked && <p className="text-amber-200">{BLOCKED_TEXT[plan.blocked]}</p>}
            {!plan.claims.length && !plan.releases.length && <p className="text-neutral-400">Nada a fazer agora.</p>}
            <PlanList title="Pegaria" items={plan.claims} />
            <PlanList title="Soltaria" items={plan.releases} />
          </>
        )}
      </section>
      {view?.enabled && <button type="button" className={`${btn} border-red-400/40 text-red-200`} onClick={() => onConfig({ enabled: false })}>Desligar rodada</button>}
      {plan && view && !confirming && (
        <div className="flex items-end gap-2">
          <label className="flex flex-col gap-1">
            Limite diário
            <input type="number" min={1} max={VILLAGE_MAX_DAILY_CAP} value={dailyCap} onChange={(e) => setCap(Math.min(VILLAGE_MAX_DAILY_CAP, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))} className="w-20 rounded-md border border-white/10 bg-neutral-900 px-2 py-1" />
          </label>
          <button type="button" className={`${btn} border-emerald-400/40 text-emerald-200`} onClick={() => setConfirming(true)}>{view.enabled ? 'Salvar limite' : 'Ligar rodada'}</button>
        </div>
      )}
      {!plan && <p className="text-neutral-400">Veja a prévia antes de ligar.</p>}
      {confirming && (
        <div role="alertdialog" className="flex flex-col gap-2 rounded-md border border-emerald-400/30 p-2">
          <p>Ligar a rodada com até {dailyCap} por dia?</p>
          <div className="flex gap-2">
            <button type="button" className={`${btn} border-emerald-400/40 text-emerald-200`} onClick={save}>Confirmar</button>
            <button type="button" className={`${btn} border-white/10`} onClick={() => setConfirming(false)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function RoundButton({ api, className }: { api: VillageRoundApi; className: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-pressed={open} onClick={() => setOpen((v) => !v)}>Rodada</button>
      {open && <RoundPanel api={api} onClose={() => setOpen(false)} />}
    </>
  );
}
