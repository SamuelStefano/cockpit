import { useCallback, useReducer, useState } from 'react';
import type { ClientMsg, ServerMsg, TeamBot, TeamBotInput, TeamPendingQuestion } from '../../shared/protocol';
import type { MeetingInput, TeamMeeting } from '../../shared/team-meeting';
import type { ExecutorState, HeavyJob, JobInput } from '../../shared/heavy-job';
import type { TeamState } from '../../shared/team-state';
import { initialTalk, talkReducer, type TalkState } from '../routes/equipe/world/talk-state';
import { initialWatch, watchReducer, type WatchView } from '../routes/equipe/world/watch-state';
import { pruneDrafts } from '../routes/equipe/ronda-drafts';
import { mergeTeamMessages, type TeamMessage } from '../../shared/team-messages';
import { toast } from '../components/primitives/toast-bus';

export interface AgentBuildResult { reqId: string; ok: boolean; text?: string; error?: string }
export type AgentBuildRequest = Omit<Extract<ClientMsg, { t: 'agent-build' }>, 't'>;

export interface TeamMessagesQuery { botId?: string; peer?: string; before?: number; limit?: number }

export interface Team {
  bots: TeamBot[];
  teamLoaded: boolean;
  teamMessages: TeamMessage[];
  teamPaused: boolean;
  // Latest team-state snapshot (root/admin only; null until the first frame).
  teamState: TeamState | null;
  onTeamStateGet: () => void;
  pendingQuestions: TeamPendingQuestion[];
  meetings: TeamMeeting[];
  onMeetingsGet: () => void;
  onMeetingStart: (input: MeetingInput) => void;
  talk: TalkState;
  onTalkOpen: (botId: string, recording: boolean) => void;
  onTalkSend: (botId: string, text: string, recording: boolean) => boolean;
  onTalkClose: () => void;
  watch: WatchView;
  onWatchOpen: (botId: string) => void;
  onWatchClose: () => void;
  executor: ExecutorState;
  heavyJobs: HeavyJob[];
  onHeavyGet: () => void;
  onHeavyRun: (input: JobInput) => void;
  onHeavyCancel: (id: string) => void;
  onHeavySwitch: (paused: boolean) => void;
  onTeamGet: () => void;
  onTeamSave: (bot: TeamBotInput) => void;
  onTeamDelete: (id: string) => void;
  onTeamSyncSource: (id: string) => void;
  onTeamMessagesGet: (q?: TeamMessagesQuery) => void;
  onTeamPauseSet: (paused: boolean) => void;
  // Starts the bot on a fresh session; the current one stays in previousSessionIds.
  onTeamRotate: (botId: string) => void;
  rotated: { botId: string } | null;
  agentBuild: AgentBuildResult | null;
  onAgentBuild: (req: AgentBuildRequest) => boolean;
  onMsg: (msg: ServerMsg) => boolean;
}

const NO_EXECUTOR: ExecutorState = { configured: false, label: '', online: null };

export function useTeam(send: (m: ClientMsg) => boolean): Team {
  const [bots, setBots] = useState<TeamBot[]>([]);
  const [teamLoaded, setTeamLoaded] = useState(false);
  const [teamMessages, setTeamMessages] = useState<TeamMessage[]>([]);
  const [teamPaused, setTeamPaused] = useState(false);
  const [teamState, setTeamState] = useState<TeamState | null>(null);
  const [rotated, setRotated] = useState<{ botId: string } | null>(null);
  const [agentBuild, setAgentBuild] = useState<AgentBuildResult | null>(null);
  const [pendingQuestions, setPendingQuestions] = useState<TeamPendingQuestion[]>([]);
  const [meetings, setMeetings] = useState<TeamMeeting[]>([]);
  const [talk, dispatchTalk] = useReducer(talkReducer, initialTalk);
  const [watch, dispatchWatch] = useReducer(watchReducer, initialWatch);
  const [executor, setExecutor] = useState<ExecutorState>(NO_EXECUTOR);
  const [heavyJobs, setHeavyJobs] = useState<HeavyJob[]>([]);

  const onMsg = useCallback((msg: ServerMsg) => {
    switch (msg.t) {
      case 'team':
        setBots(msg.bots);
        setTeamLoaded(true);
        return true;
      case 'team-messages':
        setTeamMessages((prev) => mergeTeamMessages(prev, msg.items));
        return true;
      case 'team-message':
        setTeamMessages((prev) => mergeTeamMessages(prev, [msg.item]));
        return true;
      case 'team-state':
        setTeamState(msg.state);
        return true;
      case 'team-paused':
        setTeamPaused(msg.paused);
        return true;
      case 'agent-build-result':
        setAgentBuild({ reqId: msg.reqId, ok: msg.ok, text: msg.text, error: msg.error });
        return true;
      case 'team-meetings':
        setMeetings(msg.items);
        return true;
      case 'team-meeting':
        setMeetings((prev) => [msg.item, ...prev.filter((m) => m.id !== msg.item.id)].sort((a, b) => b.createdAt - a.createdAt));
        return true;
      case 'team-talk':
        dispatchTalk({ t: 'snapshot', talk: msg.talk });
        return true;
      case 'team-talk-chunk':
        dispatchTalk({ t: 'chunk', botId: msg.botId, msgId: msg.msgId, chunk: msg.chunk });
        return true;
      case 'team-watch':
        dispatchWatch({ t: 'snapshot', botId: msg.botId, state: msg.state, items: msg.items, message: msg.message });
        return true;
      case 'team-watch-chunk':
        dispatchWatch({ t: 'chunk', botId: msg.botId, chunk: msg.chunk });
        return true;
      case 'heavy':
        setExecutor(msg.executor);
        setHeavyJobs(msg.jobs);
        return true;
      case 'team-rotate-result':
        if (msg.ok) setRotated({ botId: msg.botId });
        else toast(msg.error ? `Não deu pra começar do zero: ${msg.error}` : 'Não deu pra começar do zero.', { tone: 'error' });
        return true;
      case 'team-pending':
        pruneDrafts(msg.items);
        setPendingQuestions(msg.items);
        return true;
      default:
        return false;
    }
  }, []);

  return {
    bots,
    teamLoaded,
    rotated,
    teamMessages,
    teamPaused,
    teamState,
    onTeamStateGet: useCallback(() => { send({ t: 'team-state-get' }); }, [send]),
    pendingQuestions,
    meetings,
    executor,
    heavyJobs,
    onHeavyGet: useCallback(() => { send({ t: 'heavy-get' }); }, [send]),
    onHeavyRun: useCallback((input: JobInput) => { send({ t: 'heavy-run', ...input }); }, [send]),
    onHeavyCancel: useCallback((id: string) => { send({ t: 'heavy-cancel', id }); }, [send]),
    onHeavySwitch: useCallback((paused: boolean) => { send({ t: 'heavy-switch', paused }); }, [send]),
    onMeetingsGet: useCallback(() => { send({ t: 'team-meetings-get' }); }, [send]),
    onMeetingStart: useCallback((input: MeetingInput) => { send({ t: 'team-meeting-start', ...input }); }, [send]),
    agentBuild,
    onAgentBuild: useCallback((req: AgentBuildRequest) => send({ t: 'agent-build', ...req }), [send]),
    talk,
    onTalkOpen: useCallback((botId: string, recording: boolean) => { dispatchTalk({ t: 'open', botId }); send({ t: 'team-talk-get', botId, recording }); }, [send]),
    onTalkSend: useCallback((botId: string, text: string, recording: boolean) => {
      const msgId = `talk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      dispatchTalk({ t: 'sent', msgId });
      const sent = send({ t: 'team-talk-send', botId, text, msgId, recording });
      if (!sent) dispatchTalk({ t: 'chunk', botId, chunk: { kind: 'error', message: 'Sem conexão.' } });
      return sent;
    }, [send]),
    onTalkClose: useCallback(() => { dispatchTalk({ t: 'close' }); }, []),
    watch,
    onWatchOpen: useCallback((botId: string) => { dispatchWatch({ t: 'open', botId }); send({ t: 'team-watch-get', botId }); }, [send]),
    onWatchClose: useCallback(() => { dispatchWatch({ t: 'close' }); send({ t: 'team-watch-stop' }); }, [send]),
    onTeamGet: useCallback(() => { send({ t: 'team-get' }); }, [send]),
    onTeamSave: useCallback((bot: TeamBotInput) => { send({ t: 'team-save', bot }); }, [send]),
    onTeamDelete: useCallback((id: string) => { send({ t: 'team-delete', id }); }, [send]),
    onTeamSyncSource: useCallback((id: string) => { send({ t: 'team-sync-source', id }); }, [send]),
    onTeamMessagesGet: useCallback((q: TeamMessagesQuery = {}) => { send({ t: 'team-messages-get', ...q }); }, [send]),
    onTeamPauseSet: useCallback((paused: boolean) => { send({ t: 'team-pause-set', paused }); }, [send]),
    onTeamRotate: useCallback((botId: string) => { send({ t: 'team-rotate', botId, allowNoHandoff: true }); }, [send]),
    onMsg,
  };
}
