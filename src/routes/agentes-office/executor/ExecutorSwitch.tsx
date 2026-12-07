import type { ExecutorState } from '../../../../shared/heavy-job';
import { SwitchRow } from '../../configuracoes/SwitchRow';
import { switchHint } from './executor-view';

interface ExecutorSwitchProps { state: ExecutorState; onSwitch: (paused: boolean) => void }

export function ExecutorSwitch({ state, onSwitch }: ExecutorSwitchProps) {
  if (!state.configured) return null;
  return (
    <section aria-label="Disponibilidade do PC" className="min-w-0 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-900/60">
      <SwitchRow label="PC disponível para trabalho pesado" hint={switchHint(state)} checked={state.paused !== 'owner'} onChange={() => onSwitch(state.paused !== 'owner')} />
    </section>
  );
}
