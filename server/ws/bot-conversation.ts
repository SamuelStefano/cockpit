import type { TeamBot, TeamPendingQuestion } from '../../shared/protocol';
import { botThreadKey } from '../../shared/team';

export interface BotConversation { side: boolean; keys: Set<string> }

// Every key and session id one conversation of a bot answers to. The main one is
// reached by `bot-<id>` or by the bound session; a parallel one only by its own.
export function botConversation(botId: string, bot: TeamBot | undefined, sessionKey: string, resumeId?: string, side = false): BotConversation {
  const extra = bot?.extraSessionIds ?? [];
  const isSide = side || extra.includes(sessionKey) || (!!resumeId && extra.includes(resumeId));
  const sid = bot?.sessionId;
  const main = !isSide && (sessionKey === botThreadKey(botId) || (!!sid && (sessionKey === sid || resumeId === sid)));
  const ids = [sessionKey, resumeId, ...(main ? [botThreadKey(botId), sid] : [])];
  return { side: isSide, keys: new Set(ids.filter((x): x is string => !!x)) };
}

// `sessionId` covers a first turn, whose question is filed under a `new-…` key.
export const isQuestionOf = (q: TeamPendingQuestion, keys: ReadonlySet<string>): boolean =>
  keys.has(q.sessionKey) || (!!q.sessionId && keys.has(q.sessionId));
