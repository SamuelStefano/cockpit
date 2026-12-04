export type BoxPowerState = 'on' | 'paused' | 'off';

export interface BoxPower {
  state: BoxPowerState;
  canControl: boolean;
  inFlight: number;
  onCommand?: string;
}

export const POWER_LABEL: Record<BoxPowerState, string> = { on: 'Ligado', paused: 'Pausado', off: 'Desligado' };

export const POWER_TONE: Record<BoxPowerState, string> = {
  on: 'border-green-500/40 bg-green-500/12 text-green-300',
  paused: 'border-amber-500/40 bg-amber-500/12 text-amber-300',
  off: 'border-neutral-700 bg-neutral-800 text-neutral-400',
};
