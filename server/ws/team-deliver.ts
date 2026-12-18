import type { TeamBot } from '../../shared/protocol';
import { botThreadKey } from '../../shared/team';
import { botName, cronSenderName, teamPrompt, VILLAGE_SENDER } from '../../shared/team-messages';
import { botTurnParams, botDenyRules } from '../team-prompt';
import { executorConfigured } from '../heavy-executor';
import { readMemoriesSafe } from '../memories';
import { startTeamOutbox, type Delivery, type SpoolMessage } from '../team-outbox';
import { getTeam } from '../team';
import { maskTeamMessage } from '../team-log';
import { broadcast } from './broadcast';
import { hasInteractiveClaude } from '../canvas/term-stats';
import { readBusyElsewhereSessionIds } from '../canvas/cv-liveness';
import { applyBotHandoff } from './team-handoff';
import { applyTaskDone } from '../village/done';
import { scheduleTeamStatePush } from './team-state-push';
import { enqueuePending } from './pending';
import { addParked } from './parked';
import { resumableId } from './resume';
import { botLiveKey, isDrainerEnabled, startRun } from './runs';
import { threads, type RunParams } from './threads';
import { isDeployHeld } from '../deploy-hold';

function park(key: string, params: RunParams & { teamMsg?: boolean }, prompt: string, resumeId: string | undefined): Delivery {
  try { return 'reject' in addParked(key, { ...params, prompt, resumeId }) ? 'failed' : 'queued'; }
  catch { return 'failed'; }
}

// A team message becomes a server turn in the recipient's one thread, through the
// same paths a user message takes: a live turn means the existing queues, an idle
// one means startRun with the bot's identity and its bound session resumed.
// Like a routine (fireBotRoutine), it runs under `bot-<id>`; the browser aliases
// that key to the bot's thread.
export async function deliverTeamMessage(m: SpoolMessage, team: TeamBot[]): Promise<Delivery> {
  const turn = botTurnParams(team, botThreadKey(m.to), undefined, await readMemoriesSafe(), executorConfigured());
  if (!turn) return 'failed';
  const resume = resumableId(turn.resumeId);
  const key = botThreadKey(m.to);
  // The drainer finds a live turn by key or by session id, so a disk item keyed
  // by the session still waits for a tab's turn on it.
  const parkKey = resume ?? key;
  const prompt = teamPrompt(m.cron ? cronSenderName(m.cron) : botName(team, m.from), m.text, m.ts);
  // A handoff, a village round and a cron recado keep a turn of their own.
  const teamMsg = !m.handoff && !m.cron && m.from !== VILLAGE_SENDER;
  const params: RunParams & { teamMsg?: boolean } = {
    ...(teamMsg ? { teamMsg } : {}),
    mode: turn.mode, model: turn.model, effort: turn.effort ?? 'low',
    botId: turn.botId, appendSystemPrompt: turn.appendSystemPrompt, teamHop: m.hop,
    // Without this a restricted bot woken by a team message would run unlocked.
    profile: turn.profile,
    ...(await botDenyRules(turn).then((d) => (d.length ? { disallowedSkills: d } : {}))),
  };
  const queueLive = (live: string): Delivery => {
    // Only the drainer's process ticks parked.json; elsewhere the in-turn queue,
    // drained by this process's own onClose, is the one that moves.
    if (isDrainerEnabled()) return park(resume ?? live, params, prompt, resume);
    return enqueuePending(live, { ...params, ws: null, prompt, merge: false, qid: `team-${m.id}`, resumeId: resume }) ? 'queued' : 'failed';
  };
  const live = botLiveKey(m.to, resume);
  if (live) return queueLive(live);
  // Driven by an interactive claude or by the other Deck process: a run here would
  // be a second writer on the transcript. The disk queue waits for it to go idle.
  if (resume && (await hasInteractiveClaude(resume) || (await readBusyElsewhereSessionIds().catch(() => [] as string[])).includes(resume))) {
    return park(parkKey, params, prompt, resume);
  }
  const raced = botLiveKey(m.to, resume);
  if (raced) return queueLive(raced);
  const r = startRun({ ...params, ws: null, sessionKey: key, prompt, resumeId: resume, msgId: `team-${m.id}` });
  if (r === 'pane' || threads.has(key)) return 'delivered';
  if (r === 'parked') return 'queued';
  if (r === 'rejected' || r === 'locked') return park(parkKey, params, prompt, resume);
  console.error(`[team-deliver] ${m.id} to ${m.to}: startRun returned ${String(r)} and no thread is live`);
  return 'failed';
}

// Both Deck processes run this: the rename claim picks who delivers, and each
// process broadcasts from the shared log so every tab sees every message.
export function startTeamMessaging(): void {
  startTeamOutbox({ getTeam, held: isDeployHeld, deliver: deliverTeamMessage, applyHandoff: (m, team) => applyBotHandoff(m, team), applyTaskDone: (m, team) => applyTaskDone(m, team) }, (item) => {
    broadcast({ t: 'team-message', item: maskTeamMessage(item) });
    scheduleTeamStatePush();
  });
}
