import { AdminConfirm } from '../../routes/AdminConfirm';
import { Button, Icon, tokens } from '../primitives';
import { POWER_LABEL, POWER_TONE, type BoxPower } from './box-power-view';
import { useBoxPower } from './useBoxPower';

interface BoxPowerSwitchProps {
  name: string;
  power: BoxPower;
  onPauseHeavy: (paused: boolean) => void;
  onDeckOff: (force: boolean) => void;
}

export function BoxPowerSwitch({ name, power, onPauseHeavy, onDeckOff }: BoxPowerSwitchProps) {
  const u = useBoxPower(onPauseHeavy, onDeckOff, power.inFlight);
  const label = POWER_LABEL[power.state];

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button" onClick={u.toggle} disabled={!power.canControl} aria-expanded={u.open} aria-label={`Energia de ${name}: ${label}`}
        className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-semibold transition disabled:cursor-default ${POWER_TONE[power.state]} ${tokens.focusRing}`}
      >
        <Icon name={power.state === 'paused' ? 'pause' : 'zap'} size={15} />
        {label}
      </button>
      {u.open && power.canControl && (
        <div className="flex flex-col gap-1.5 [&>button]:min-h-11 [&>button]:w-full">
          {power.state === 'off' ? (
            <p className="text-[12px] leading-snug text-(--text-muted)">
              Ligar só na própria máquina.
              {power.onCommand && <code className="mt-1 block select-all wrap-anywhere font-mono text-(--text-body)">{power.onCommand}</code>}
            </p>
          ) : (
            <>
              {power.state === 'paused'
                ? <Button variant="secondary" size="sm" icon="play" onClick={u.resume}>Retomar trabalho pesado</Button>
                : <Button variant="secondary" size="sm" icon="pause" onClick={() => u.ask('pause')}>Pausar trabalho pesado</Button>}
              <Button variant="danger" size="sm" icon="zap" onClick={() => u.ask('off')}>Desligar o Deck aqui</Button>
            </>
          )}
        </div>
      )}
      {u.asking === 'pause' && (
        <AdminConfirm
          heading={`Pausar trabalho pesado em ${name}?`} icon="pause" tone="accent" cta="Pausar"
          body="Jobs novos esperam na fila até você retomar."
          onConfirm={u.confirm} onCancel={u.cancel}
        />
      )}
      {u.asking === 'off' && (
        <AdminConfirm
          heading={`Desligar o Deck em ${name}?`} icon="zap" tone="danger" cta={power.inFlight > 0 ? 'Desligar mesmo assim' : 'Desligar'}
          body={<>
            Ligar de novo só na própria máquina.
            {power.inFlight > 0 && <span className="mt-2 block text-red-400">{power.inFlight} turno(s) em voo serão interrompidos.</span>}
          </>}
          onConfirm={u.confirm} onCancel={u.cancel}
        />
      )}
    </div>
  );
}
