import { AdminConfirm } from '../../routes/AdminConfirm';
import { Button, Icon, tokens } from '../primitives';
import { canOpenPower, POWER_LABEL, POWER_TONE, type BoxPower } from './box-power-view';
import { useBoxPower } from './useBoxPower';

interface BoxPowerSwitchProps {
  name: string;
  power: BoxPower;
  onPauseHeavy: (paused: boolean) => void;
  onDeckOff: (force: boolean) => void;
  inFlight?: number;
  onDismissInFlight?: () => void;
}

export function BoxPowerSwitch({ name, power, onPauseHeavy, onDeckOff, inFlight = 0, onDismissInFlight = () => {} }: BoxPowerSwitchProps) {
  const u = useBoxPower(onPauseHeavy, onDeckOff, inFlight, onDismissInFlight);
  const usable = canOpenPower(power);
  const label = POWER_LABEL[power.state];

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button" onClick={u.toggle} disabled={!usable} aria-expanded={u.open} aria-label={`Energia de ${name}: ${label}`}
        className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-semibold transition disabled:cursor-default ${POWER_TONE[power.state]} ${tokens.focusRing}`}
      >
        <Icon name={power.state === 'heavy-paused' ? 'pause' : 'zap'} size={15} />
        {label}
      </button>
      {u.open && usable && (
        <div className="flex flex-col gap-1.5 [&>button]:min-h-11 [&>button]:w-full">
          {power.state === 'off' ? (
            <p className="text-[12px] leading-snug text-(--text-muted)">
              Ligar só na própria máquina.
              {power.onCommand && <code className="mt-1 block select-all wrap-anywhere font-mono text-(--text-body)">{power.onCommand}</code>}
            </p>
          ) : (
            <>
              {power.canPauseHeavy && (power.state === 'heavy-paused'
                ? <Button variant="secondary" size="sm" icon="play" onClick={u.resume}>Retomar trabalho pesado</Button>
                : <Button variant="secondary" size="sm" icon="pause" onClick={() => u.ask('pause')}>Pausar trabalho pesado</Button>)}
              {power.canPowerOff && <Button variant="danger" size="sm" icon="zap" onClick={() => u.ask('off')}>Desligar o Deck aqui</Button>}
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
          heading={`Desligar o Deck em ${name}?`} icon="zap" tone="danger" cta="Desligar"
          body="Ligar de novo só na própria máquina."
          onConfirm={u.confirm} onCancel={u.cancel}
        />
      )}
      {inFlight > 0 && (
        <AdminConfirm
          heading={`Há turnos em voo em ${name}`} icon="zap" tone="danger" cta="Desligar mesmo assim"
          body={`${inFlight} turno(s) serão interrompidos.`}
          onConfirm={u.force} onCancel={u.cancel}
        />
      )}
    </div>
  );
}
