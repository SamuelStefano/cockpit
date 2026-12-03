import { Button, Icon } from '../components/primitives';
import type { DeckInfo } from '../../shared/protocol';
import { AdminConfirm } from './AdminConfirm';
import { DeckOffHelp } from './DeckOffHelp';
import { useDeckOff } from './useDeckOff';

interface AdminDeckOffProps {
  deck: DeckInfo | undefined;
  onDeckOff: (force: boolean) => void;
}

export function AdminDeckOff({ deck, onDeckOff }: AdminDeckOffProps) {
  const flying = deck?.inFlight ?? 0;
  const u = useDeckOff(flying, onDeckOff);
  if (!deck?.power) return null;

  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4 hairline">
      <h2 className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wide text-neutral-400">
        <Icon name="zap" size={12} /> Energia desta máquina
      </h2>
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <p className="min-w-0 flex-1 text-[13px] text-neutral-300">O Deck fica desligado, inclusive depois de reiniciar o PC.</p>
        <Button variant="danger" size="sm" icon="zap" onClick={u.ask}>Desligar o Deck nesta máquina</Button>
      </div>
      <DeckOffHelp power={deck.power} />
      {u.confirming && (
        <AdminConfirm
          heading="Desligar o Deck nesta máquina?" icon="zap" tone="danger" cta={flying > 0 ? 'Desligar mesmo assim' : 'Desligar'}
          body={<>
            A máquina fica offline no Deck. Ligar de novo só pode ser feito nela:
            <code className="mt-1 block select-all wrap-anywhere font-mono text-[12px] text-neutral-200">{deck.power.onCommand}</code>
            {flying > 0 && <span className="mt-2 block text-red-400">{flying} turno(s) em voo serão interrompidos.</span>}
          </>}
          onConfirm={u.confirm}
          onCancel={u.cancel}
        />
      )}
    </div>
  );
}
