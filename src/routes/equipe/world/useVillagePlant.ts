import { useMemo } from 'react';
import { boxLabel } from '../../../cockpit/boxes-store';
import { useBoxes } from '../../../cockpit/useBoxes';
import { useBoxPower } from '../../../cockpit/useBoxPower';
import { hasPowerControls } from '../../../components/power/box-power-view';
import type { BoxInfo } from '../../../../shared/boxes';
import type { PlantBox } from './world-plant';

export function pickPlantBox(boxes: BoxInfo[]): BoxInfo | null {
  const eligible = boxes.filter((b) => hasPowerControls(b.power));
  return eligible.find((b) => /\bpc\b/i.test(b.label)) ?? eligible[0] ?? null;
}

export function useVillagePlant(): PlantBox | null {
  const { boxes } = useBoxes();
  const pw = useBoxPower();
  const box = useMemo(() => pickPlantBox(boxes), [boxes]);
  const { run, reset } = pw;
  if (!box?.power) return null;
  const id = box.id;
  const act = (action: 'pause-heavy' | 'resume-heavy' | 'off', force = false) => {
    void run(id, action === 'resume-heavy' ? { action } : { action, confirm: true, ...(force ? { force: true } : {}) });
  };
  return {
    name: boxLabel(box),
    power: box.power,
    inFlight: pw.box === id && pw.result?.code === 'in-flight' ? pw.result.inFlight : 0,
    onPauseHeavy: (paused) => act(paused ? 'pause-heavy' : 'resume-heavy'),
    onDeckOff: (force) => act('off', force),
    onDismissInFlight: reset,
  };
}
