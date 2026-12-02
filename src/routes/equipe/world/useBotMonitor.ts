import type { MonitorLine, MonitorStatus } from '../../../../shared/bot-monitor';

export function useBotMonitor(botId: string | null): { lines: MonitorLine[]; status: MonitorStatus; error?: string } {
  void botId;
  return { lines: [], status: 'loading' };
}
