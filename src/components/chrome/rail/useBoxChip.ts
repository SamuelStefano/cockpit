import { openBox } from '../../../cockpit/box-open';
import { useBoxUnread } from '../../../cockpit/box-unread';
import { useBoxPower } from '../../../cockpit/useBoxPower';
import { useBoxSwitcher } from '../../sessions/useBoxSwitcher';

export function useBoxChip(onAdd: () => void) {
  const s = useBoxSwitcher();
  const unread = useBoxUnread();
  let red = 0;
  let white = 0;
  for (const [id, u] of Object.entries(unread)) {
    if (id === s.active) continue;
    red += u.red;
    white += u.white;
  }
  const pw = useBoxPower();
  const act = (id: string, action: 'pause-heavy' | 'resume-heavy' | 'off', force = false) => {
    void pw.run(id, action === 'resume-heavy' ? { action } : { action, confirm: true, ...(force ? { force: true } : {}) });
  };
  return {
    s, unread,
    power: {
      powerOf: (id: string) => s.sorted.find((b) => b.id === id)?.power,
      onPauseHeavy: (id: string, paused: boolean) => act(id, paused ? 'pause-heavy' : 'resume-heavy'),
      onDeckOff: (id: string, force: boolean) => act(id, 'off', force),
      inFlightOf: (id: string) => (pw.box === id && pw.result?.code === 'in-flight' ? pw.result.inFlight : 0),
      onDismissInFlight: () => pw.reset(),
    }, other: { red, white },
    select: (id: string) => { s.close(); openBox(id, s.active, s.select); },
    add: () => { s.close(); onAdd(); },
  };
}
