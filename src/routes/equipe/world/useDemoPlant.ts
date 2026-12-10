import { useMemo, useState } from 'react';
import type { BoxPowerState } from '../../../components/power/box-power-view';
import { isDemo } from './camera-mode';
import type { PlantBox } from './world-plant';

const STATES: readonly BoxPowerState[] = ['on', 'heavy-paused', 'off', 'unknown'];

// QA only: ?demo=1&power=on drives the plant with synthetic data.
export function useDemoPlant(search: string): PlantBox | null {
  const asked = useMemo(() => (isDemo(search) ? STATES.find((s) => s === new URLSearchParams(search).get('power')) ?? null : null), [search]);
  const [state, setState] = useState(asked);
  return useMemo(() => (state === null ? null : {
    name: 'PC de exemplo',
    power: { state, canPowerOff: state !== 'off', canPauseHeavy: state !== 'off', onCommand: 'deck-power on', at: null },
    onPauseHeavy: (paused: boolean) => setState(paused ? 'heavy-paused' : 'on'),
    onDeckOff: () => setState('off'),
  }), [state]);
}
