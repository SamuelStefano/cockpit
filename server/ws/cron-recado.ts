import type { Cron } from '../../shared/protocol';
import type { CronRun } from '../../shared/cron-schedule';
import { cronSenderName, teamPrompt } from '../../shared/team-messages';
import { noteCronRun } from '../crons';
import { getTeam } from '../team';
import { deliverCron, type CronDelivery } from '../team-outbox';
import { loadParked } from './parked';
import { queuedPrompts } from './pending-store';
import { deliverTeamMessage } from './team-deliver';
import type { CronFire } from './runs';

// The header only this cron's deliveries start with (a sender's text gets quoted).
function isQueued(cronId: string): boolean {
  const header = teamPrompt(cronSenderName(cronId), '');
  const parked = Object.values(loadParked()).flat().map((i) => i.prompt);
  return [...parked, ...queuedPrompts()].some((p) => p.startsWith(header));
}

function toRun({ status, reason }: CronDelivery, at: number): CronRun {
  if (status === 'delivered') return { at, outcome: 'started' };
  if (status === 'queued') return { at, outcome: 'started', reason: 'na fila' };
  return { at, outcome: 'skipped', reason };
}

export async function fireRecado(cron: Cron): Promise<CronFire> {
  const at = Date.now();
  let run: CronRun;
  try {
    const to = cron.botId ?? '';
    if (!(await getTeam()).some((b) => b.id === to)) run = { at, outcome: 'bot-gone', reason: 'o agente foi removido' };
    else run = toRun(await deliverCron({ id: cron.id, to, text: cron.prompt }, { getTeam, deliver: deliverTeamMessage, queued: () => isQueued(cron.id) }), at);
  } catch (e) {
    run = { at, outcome: 'skipped', reason: (e as Error).message.slice(0, 200) };
  }
  await noteCronRun(cron.id, run);
  return run.outcome;
}
