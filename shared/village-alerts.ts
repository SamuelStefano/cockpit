import type { PanelAlert, PanelAlertKind, PanelAlertOwner, VillagePanel } from './village-panel';

// Work waiting and nobody running for this long is a stopped clock; a shorter gap
// is just the space between two turns.
export const CLOCK_STOPPED_AFTER_MS = 10 * 60_000;

export const PANEL_ALERT_OWNER: Record<PanelAlertKind, PanelAlertOwner> = { 'clock-stopped': 'ada', paused: 'iris', 'hop-held': 'iris' };

export const PANEL_ALERT_TEXT: Record<PanelAlertKind, string> = {
  'clock-stopped': 'Relógio da vila parado com tarefas abertas',
  paused: 'Equipe pausada',
  'hop-held': 'Mensagem entre bots retida',
};

export interface AlertMemory { idleSince: number | null; open: PanelAlert[] }

export const EMPTY_ALERT_MEMORY: AlertMemory = { idleSince: null, open: [] };

// An alert opens once and stays until its state ends, so `opened` never repeats.
export function judgeAlerts(panel: VillagePanel, memory: AlertMemory): { memory: AlertMemory; opened: PanelAlert[] } {
  const now = panel.clock.now;
  const idle = !panel.pause.paused && panel.openTasks.total > 0 && panel.houses.every((h) => !h.running);
  const idleSince = idle ? memory.idleSince ?? now : null;
  const red: Record<PanelAlertKind, boolean> = {
    'clock-stopped': idleSince !== null && now - idleSince >= CLOCK_STOPPED_AFTER_MS,
    paused: panel.pause.paused,
    'hop-held': panel.houses.some((h) => h.balloon === 'blocked'),
  };
  const kinds = (Object.keys(red) as PanelAlertKind[]).filter((k) => red[k]);
  const opened = kinds
    .filter((k) => !memory.open.some((a) => a.kind === k))
    .map((kind): PanelAlert => ({ kind, owner: PANEL_ALERT_OWNER[kind], since: now }));
  return { memory: { idleSince, open: [...memory.open.filter((a) => red[a.kind]), ...opened] }, opened };
}
