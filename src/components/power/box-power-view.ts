export type BoxPowerState = 'on' | 'heavy-paused' | 'off' | 'unknown';

export interface BoxPower {
  state: BoxPowerState;
  canPowerOff: boolean;
  canPauseHeavy: boolean;
  onCommand: string | null;
  at: number | null;
}

export const POWER_LABEL: Record<BoxPowerState, string> = { on: 'Ligado', 'heavy-paused': 'Pausado', off: 'Desligado', unknown: 'Sem sinal' };

export const POWER_TONE: Record<BoxPowerState, string> = {
  on: 'border-green-500/40 bg-green-500/12 text-green-300',
  'heavy-paused': 'border-amber-500/40 bg-amber-500/12 text-amber-300',
  off: 'border-neutral-700 bg-neutral-800 text-neutral-400',
  unknown: 'border-neutral-700 border-dashed bg-neutral-900 text-neutral-400',
};

export const canOpenPower = (p: BoxPower): boolean => p.state === 'off' || p.canPowerOff || p.canPauseHeavy;

export const hasPowerControls = (p: BoxPower | undefined): p is BoxPower => !!p && (p.canPowerOff || p.canPauseHeavy || p.onCommand !== null);
