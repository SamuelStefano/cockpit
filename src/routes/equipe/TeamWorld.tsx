import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { TeamBot } from '../../../shared/protocol';
import type { TeamState } from '../../../shared/team-state';
import type { TeamMessage } from '../../../shared/team-messages';
import type { TeamWall } from '../../../shared/team-wall';
import { isRunning, MEETING_LIMITS, type MeetingInput, type TeamMeeting } from '../../../shared/team-meeting';
import type { VillagePanel } from '../../../shared/village-panel';
import { BlockedHopsCard } from './BlockedHopsCard';
import { PlantCard } from './PlantCard';
import { useDemoPlant } from './world/useDemoPlant';
import type { PlantBox } from './world/world-plant';
import { RondaPanel } from './RondaPanel';
import { RondaMobile } from './RondaMobile';
import { useCoarse } from '../../components/primitives/useCoarse';
import type { RondaActions } from './RondaRowCard';
import { useRonda } from './world/useRonda';
import { MeetingPanel } from './MeetingPanel';
import { NpcDialog } from './NpcDialog';
import { WorldMinimap } from './WorldMinimap';
import { WorldSearch } from './WorldSearch';
import { savePref } from '../../lib/persist';
import { AgentModal } from './AgentModal';
import { FishingHud } from './FishingHud';
import type { WatchView } from './world/watch-state';
import { initialTalk, talkReducer, type TalkState } from './world/talk-state';
import { navigateTo } from '../../lib/route-nav';
import { agentPath } from '../../useRoute';
import { WALK_STORAGE_KEY, demoMeeting, initialWorldUi, isDemo, parseInitialMode, parseWalk, serializeWalk, worldUiReducer, type CameraMode } from './world/camera-mode';
import { DEMO_BOTS, DEMO_ROLES, DEMO_TASK_TITLES, DEMO_COUNTS, DEMO_MEETING, DEMO_PROJECTS, demoMergedCounts, demoPanel, demoPanelMode, demoTeamState, demoWall } from './world/demo-data';
import { deriveWorld } from './world/world-state';
import { useCelebrate } from './world/useCelebrate';
import { useWallFeed } from './world/useWallFeed';
import { useVillagePanelFeed } from './world/useVillagePanelFeed';
import { RoundButton } from './RoundPanel';
import type { VillageRoundApi } from '../../cockpit/useVillageRound';
import { itemHouse } from './world/house-health';
import type { RondaView } from './world/ronda-view';
import { botNamer, panelModel, type ClockHold, type PanelFeed } from './world/world-panel';
import { useWallCues } from './world/useWallCues';
import { useWorldMute } from './world/useWorldMute';
import type { MergedCounts } from './world/world-celebrate';
import type { WorldHandle } from './world/world-handle';
import { loadPasseio, savePasseio } from './world/world-passeio';
import { WORLD_SPEEDS, WORLD_SPEED_STORAGE_KEY, parseStoredSpeed, speedLabel } from './world/world-speed';

export type TeamWorldRonda = Omit<RondaActions, 'bots'> & { taskTitles?: ReadonlyMap<string, string> };

interface TeamWorldProps {
  state: TeamState | null;
  connected: boolean;
  onRefresh: () => void;
  bots: TeamBot[];
  meetings: TeamMeeting[];
  onMeetingsGet: () => void;
  onMeetingStart: (input: MeetingInput) => void;
  // Merged PR count per bot id. Not wired to a real source yet; a rise triggers the celebration.
  mergedCounts?: MergedCounts;
  paused?: boolean;
  onPauseSet?: (paused: boolean) => void;
  talk?: TalkState;
  teamMessages?: TeamMessage[];
  onTalkOpen?: (botId: string, recording: boolean) => void;
  onTalkSend?: (botId: string, text: string, recording: boolean) => void;
  onTalkClose?: () => void;
  watch?: WatchView;
  onNewChat?: () => void;
  onWatchOpen?: (botId: string) => void;
  onWatchClose?: () => void;
  teamWall?: TeamWall | null;
  onTeamWallGet?: () => void;
  villagePanel?: VillagePanel | null;
  onVillagePanelGet?: () => void;
  plant?: PlantBox | null;
  ronda?: TeamWorldRonda;
  villageRound?: VillageRoundApi;
  isAdmin?: boolean;
  userId?: string;
}

const DEMO_TEAM: TeamBot[] = DEMO_BOTS.map((b) => ({ id: b.id, name: b.name, label: DEMO_ROLES[b.id] ?? '', instructions: '', mascot: { shape: 'blob', color: '#3fd17f' }, profile: 'full', createdAt: 0, updatedAt: 0 }));

const DEMO_TICK_MS = 7000;
const NO_CELEBRATION: string[] = [];
const isCoarse = (): boolean => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const storedWalk = (): boolean => { try { return parseWalk(localStorage.getItem(WALK_STORAGE_KEY)); } catch { return false; } };
const storedSpeed = (): number => { try { return parseStoredSpeed(localStorage.getItem(WORLD_SPEED_STORAGE_KEY)); } catch { return parseStoredSpeed(null); } };
const loadFactory = () => import('./world/world-scene-v2').then((m) => ({ create: m.createWorldV2, loadFont: m.loadWorldFont }));

const chip = 'inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-xs font-medium backdrop-blur pointer-coarse:min-h-11 pointer-coarse:px-4';
const chipOff = 'border-white/10 bg-neutral-950/75 text-neutral-200 hover:bg-neutral-900/90';
const chipOn = 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200';

// 2D team world: bots as NPCs on a plaza, projects as houses on a street. The
// canvas only ever receives names, states and counts (see world-state.ts).
export function TeamWorld({ state, connected, onRefresh, bots, meetings, onMeetingsGet, onMeetingStart, mergedCounts, teamMessages, paused = false, onPauseSet, talk, onTalkOpen, onTalkSend, onTalkClose, watch, onWatchOpen, onWatchClose, onNewChat, teamWall, onTeamWallGet, villagePanel = null, onVillagePanelGet, ronda, villageRound, plant = null, isAdmin = false, userId }: TeamWorldProps) {
  const mobile = useCoarse();
  const demo = useMemo(() => isDemo(location.search), []);
  const [passeio, setPasseio] = useState(loadPasseio);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ui, dispatch] = useReducer(worldUiReducer, location.search, (s) => initialWorldUi(parseInitialMode(s)));
  const [ready, setReady] = useState(false);
  const [speed, setSpeed] = useState(storedSpeed);
  const sound = useWorldMute(true);
  const [walk, setWalk] = useState(storedWalk);
  const walkRef = useRef(walk);
  walkRef.current = walk;
  const toggleWalk = (): void => { const next = !walk; setWalk(next); try { localStorage.setItem(WALK_STORAGE_KEY, serializeWalk(next)); } catch { /* storage unavailable */ } };
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  // Re-derives the world so the plaza breaks of long-idle bots start and end on time.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 10_000);
    return () => clearInterval(id);
  }, []);
  const [panel, setPanel] = useState(false);
  const [miniOpen, setMiniOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState({ question: '', n: 0 });
  const [demoTalk, dispatchDemo] = useReducer(talkReducer, initialTalk);
  const [side, setSide] = useState<'top' | 'bottom'>('bottom');
  const [talkId, setTalkId] = useState<string | null>(null);
  const [followId, setFollowId] = useState<string | null>(null);
  const [watchId, setWatchId] = useState<string | null>(null);
  const recordingRef = useRef(false);
  const [demoMeet, setDemoMeet] = useState(() => demoMeeting(location.search));
  const host = useRef<HTMLDivElement>(null);
  const world = useRef<WorldHandle | null>(null);
  const modeRef = useRef<CameraMode>(ui.mode);
  modeRef.current = ui.mode;
  recordingRef.current = ui.recording;

  useEffect(() => { if (connected && !demo) { onRefresh(); onMeetingsGet(); } }, [connected, demo, onRefresh, onMeetingsGet]);
  // Only ids reach the world: never the question, answers or minutes.
  const live = useMemo(() => meetings.find(isRunning), [meetings]);
  const meeting = useMemo(
    () => (demo ? (demoMeet ? { participantIds: DEMO_MEETING, moderatorId: DEMO_MEETING[0] } : null) : live ? { participantIds: [...new Set([...live.participantIds, live.moderatorId])], moderatorId: live.moderatorId } : null),
    [demo, demoMeet, live],
  );
  useEffect(() => {
    if (!demo) return;
    const id = setInterval(() => setTick((t) => t + 1), DEMO_TICK_MS);
    return () => clearInterval(id);
  }, [demo]);

  const merged = useMemo(() => (demo ? demoMergedCounts(tick) : mergedCounts), [demo, tick, mergedCounts]);
  const celebrateAll = useCelebrate(merged);
  const celebrate = useMemo(() => (passeio ? celebrateAll : NO_CELEBRATION), [passeio, celebrateAll]);

  const view = useMemo(
    () => (demo ? deriveWorld(demoTeamState(Date.now(), tick), { counts: DEMO_COUNTS, projects: DEMO_PROJECTS, meeting, celebrate }) : deriveWorld(state, { meeting, celebrate, now: clock, talks: teamMessages })),
    [demo, state, tick, meeting, celebrate, clock, teamMessages],
  );
  const [wallVisible, setWallVisible] = useState(false);
  const wallLive = useWallFeed((wallVisible || ready) && connected && !demo, onTeamWallGet);
  useWallCues(wallLive && wallVisible, teamWall);
  const wallItems = useMemo(() => (demo ? demoWall(tick) : teamWall?.items ?? []), [demo, tick, teamWall]);
  const polled = useVillagePanelFeed(connected && !demo, villagePanel, onVillagePanelGet);
  const demoFeed = useMemo((): PanelFeed | null => {
    if (!demo) return null;
    const mode = demoPanelMode(location.search);
    if (mode === 'loading' || mode === 'offline') return { status: mode };
    const now = Date.now();
    return { status: 'live', panel: demoPanel(now, mode), receivedAt: now, now };
  }, [demo, tick]);
  const feed = demoFeed ?? polled;
  const hold = useRef<ClockHold | null>(null);
  const village = useMemo(() => {
    const next = panelModel(feed, botNamer(demo ? DEMO_TEAM : bots), hold.current);
    hold.current = next.hold;
    return next.model;
  }, [feed, demo, bots]);
  const nameOf = useMemo(() => botNamer(demo ? DEMO_TEAM : bots), [demo, bots]);
  const taskTitle = useMemo(() => (id: string) => (demo ? DEMO_TASK_TITLES[id] : ronda?.taskTitles?.get(id)), [demo, ronda?.taskTitles]);
  const round = useRonda(feed, nameOf, taskTitle, userId);
  const [houseFilter, setHouseFilter] = useState<string | null>(null);
  const online = demo || connected;
  const presenceKnown = demo || !!teamWall;
  const rondaItems = useMemo(() => (online && presenceKnown && round.view.status === 'live' ? round.view.rows.map((r) => r.item) : null), [online, presenceKnown, round.view]);
  const offlineBots = useMemo(() => new Set(wallItems.filter((i) => i.status === 'offline').map((i) => i.agentId)), [wallItems]);
  useEffect(() => { world.current?.setRonda?.(rondaItems, offlineBots); }, [rondaItems, offlineBots, ready, view.npcs]);
  const shownView = useMemo((): RondaView => {
    const houseOf = world.current?.houseOf?.();
    if (!houseFilter || !houseOf || round.view.status !== 'live') return round.view;
    return { status: 'live', rows: round.view.rows.filter((r) => itemHouse(r.item, houseOf) === houseFilter) };
  }, [round.view, houseFilter, ready, view.npcs]);
  const conveneDone = useRef<(() => void) | undefined>(undefined);
  useEffect(() => { if (!panel) conveneDone.current = undefined; }, [panel]);
  const convene = useCallback((d: { participants: string[]; question: string }, onStarted?: () => void) => {
    conveneDone.current = onStarted;
    setPicked(d.participants.slice(0, MEETING_LIMITS.maxParticipants));
    setDraft((p) => ({ question: d.question, n: p.n + 1 }));
    setPanel(true);
    round.close();
  }, [round.close]);
  const rondaActions = useMemo((): RondaActions => (demo
    ? { bots: DEMO_TEAM, questions: [] }
    : { bots, questions: ronda?.questions ?? [], onAnswer: ronda?.onAnswer, onResume: ronda?.onResume, onResend: ronda?.onResend, onAssign: ronda?.onAssign, onOpenTask: ronda?.onOpenTask, onConvene: isAdmin ? convene : undefined }), [demo, bots, ronda, convene, isAdmin]);
  const [carrierOpen, setCarrierOpen] = useState(false);
  const demoPlant = useDemoPlant(location.search);
  const shownPlant = demo ? demoPlant : plant;
  const [plantOpen, setPlantOpen] = useState(false);
  useEffect(() => { world.current?.setPlant?.(shownPlant?.power.state ?? null); }, [shownPlant?.power.state, ready]);
  useEffect(() => { world.current?.setPanel?.(village); }, [village, ready]);
  useEffect(() => { if (!village.carrier) setCarrierOpen(false); }, [village.carrier]);
  const onTalkOpenRef = useRef(onTalkOpen);
  onTalkOpenRef.current = onTalkOpen;
  const closeTalkRef = useRef(() => {});
  const onNewChatRef = useRef(onNewChat);
  onNewChatRef.current = onNewChat;
  const [pcNote, setPcNote] = useState(false);
  useEffect(() => {
    if (!pcNote) return;
    const id = setTimeout(() => setPcNote(false), 3000);
    return () => clearTimeout(id);
  }, [pcNote]);
  const viewRef = useRef(view);
  viewRef.current = view;

  useEffect(() => {
    const el = host.current;
    if (!el || mobile) return;
    let dead = false;
    let ro: ResizeObserver | null = null;
    loadFactory().then(async ({ create, loadFont }) => {
      await loadFont().catch(() => {});
      if (dead) return;
      const h = create({
        parent: el,
        mode: modeRef.current,
        coarse: isCoarse(),
        passeio,
        walkKeys: () => walkRef.current,
        onOpenBot: (id) => {
          setTalkId(id);
          setFollowId(null);
          if (demo) {
            const b = DEMO_BOTS.find((x) => x.id === id);
            dispatchDemo({ t: 'open', botId: id });
            if (b) dispatchDemo({ t: 'snapshot', talk: { redacted: false, botId: id, name: b.name, label: DEMO_ROLES[id] ?? '', state: b.status, task: 'Revisar a PR da vila', prs: [], needs: [], at: Date.now() } });
            return;
          }
          onTalkOpenRef.current?.(id, recordingRef.current);
        },
        onOpenHouseRonda: (house) => { if (demo) return; setHouseFilter(house); round.setOpen(true); },
        onOpenHouse: (department) => { if (demo) return; savePref('canvas.mode', 'kanban'); navigateTo(`/canvas?dept=${department}`); },
        onUsePc: () => {
          if (recordingRef.current) return;
          if (demo) { setPcNote(true); return; }
          closeTalkRef.current();
          onNewChatRef.current?.();
        },
        onToggleBot: (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MEETING_LIMITS.maxParticipants ? p : [...p, id])),
        onSpeedChange: setSpeed,
        onWallVisible: setWallVisible,
        onOpenCarrier: () => setCarrierOpen(true),
        onOpenPlant: () => setPlantOpen(true),
        onReady: () => { setReady(true); h.update(viewRef.current); },
        onError: () => { if (!dead) setFailed(true); },
      } as Parameters<typeof create>[0]);
      world.current = h;
      ro = new ResizeObserver(() => h.refresh());
      ro.observe(el);
    }).catch(() => { if (!dead) setFailed(true); });
    return () => { dead = true; setWallVisible(false); ro?.disconnect(); world.current?.destroy(); world.current = null; };
  }, [demo, passeio, mobile]);

  useEffect(() => { world.current?.update(view); }, [view]);
  useEffect(() => { world.current?.setWall?.(wallItems); }, [wallItems, ready]);
  useEffect(() => { world.current?.follow(followId); }, [followId, ready]);
  const closeTalk = useMemo(() => () => { setTalkId(null); setFollowId(null); dispatchDemo({ t: 'close' }); onTalkClose?.(); }, [onTalkClose]);
  closeTalkRef.current = () => { if (talkId) closeTalk(); };
  useEffect(() => {
    if (!talkId) return;
    const id = setInterval(() => {
      const p = world.current?.screenPos(talkId);
      if (p) setSide(p.y > p.h * 0.5 ? 'top' : 'bottom');
    }, 250);
    return () => clearInterval(id);
  }, [talkId]);
  const demoSend = (botId: string, text: string) => {
    dispatchDemo({ t: 'sent', msgId: `demo-${Date.now()}` });
    const reply = `Recebi: "${text.slice(0, 60)}". Já estou olhando isso agora.`;
    setTimeout(() => { dispatchDemo({ t: 'chunk', botId, chunk: { kind: 'delta', text: reply } }); dispatchDemo({ t: 'chunk', botId, chunk: { kind: 'done' } }); }, 600);
  };
  const activeTalk = demo ? demoTalk : talk;
  useEffect(() => {
    if (talkId && onTalkOpen && !demo) onTalkOpen(talkId, ui.recording);
  }, [ui.recording]); // eslint-disable-line react-hooks/exhaustive-deps
  const searchable = useMemo(() => (demo ? DEMO_TEAM : bots).map((b) => ({ id: b.id, name: b.name, label: b.label })), [demo, bots]);
  const watchBot = watchId && !demo ? bots.find((b) => b.id === watchId) : undefined;
  const closeWatch = () => { setWatchId(null); onWatchClose?.(); };
  const talkBot = talkId ? (demo ? DEMO_TEAM : bots).find((b) => b.id === talkId) : undefined;
  useEffect(() => {
    world.current?.setSpeed?.(speed);
    try { localStorage.setItem(WORLD_SPEED_STORAGE_KEY, String(speed)); } catch { return; }
  }, [speed, ready]);
  useEffect(() => { world.current?.setMode(ui.mode); }, [ui.mode]);
  useEffect(() => { world.current?.setSelection(panel, picked); }, [panel, picked, ready]);
  useEffect(() => {
    world.current?.setRecording(ui.recording);
    window.dispatchEvent(new Event('resize'));
  }, [ui.recording]);
  useEffect(() => {
    if (!ui.recording) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dispatch({ t: 'exit-recording' }); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ui.recording]);


  const demoBadge = demo && <span className="rounded-md border border-amber-400/30 bg-amber-500/15 px-2 py-1 text-[11px] text-amber-200">demo</span>;
  const pauseButton = onPauseSet && !demo && (
    <button type="button" className={`${chip} ${paused ? chipOn : chipOff}`} aria-pressed={paused} onClick={() => onPauseSet(!paused)}>{paused ? 'Retomar vila' : 'Pausar vila'}</button>
  );
  const meetingButton = (
    <button type="button" className={`${chip} ${panel ? chipOn : chipOff}`} aria-pressed={panel} onClick={() => setPanel((v) => !v)}>Reunião</button>
  );
  const roundButton = villageRound && !demo && <RoundButton api={villageRound} className={`${chip} ${chipOff}`} />;
  const meetingPanel = panel && (
    <MeetingPanel
      key={draft.n} initialQuestion={draft.question}
      bots={demo ? DEMO_TEAM : bots} running={!!meeting} picked={picked} onPick={setPicked} onClose={() => setPanel(false)}
      onStart={(i) => { if (demo) setDemoMeet(true); else onMeetingStart(i); conveneDone.current?.(); conveneDone.current = undefined; }}
    />
  );
  const plantCard = plantOpen && shownPlant && !ui.recording && <PlantCard plant={shownPlant} onClose={() => setPlantOpen(false)} />;
  const carrierCard = carrierOpen && village.carrier && !ui.recording && <BlockedHopsCard carrier={village.carrier} onClose={() => setCarrierOpen(false)} />;

  if (mobile) {
    return (
      <div className="relative flex min-h-[420px] flex-1 flex-col gap-2" data-world-mobile="1">
        <div className="flex flex-wrap items-center gap-1.5">
          {demoBadge}
          {pauseButton}
          {meetingButton}
          {roundButton}
          {shownPlant && <button type="button" className={`${chip} ${chipOff}`} aria-pressed={plantOpen} onClick={() => setPlantOpen((v) => !v)}>Usina</button>}
          {village.carrier && <button type="button" className={`${chip} ${chipOff}`} aria-pressed={carrierOpen} onClick={() => setCarrierOpen((v) => !v)}>{`Recados retidos (${village.carrier.count})`}</button>}
        </div>
        <RondaMobile view={round.view} count={round.count} actions={rondaActions} onDone={round.markDone} focusKey={new URLSearchParams(location.search).get('ronda')} summary={round.summary} onDismissSummary={round.dismiss} />
        {meetingPanel}
        {plantCard}
        {carrierCard}
      </div>
    );
  }

  const wrap = ui.recording ? 'fixed inset-0 z-[70] bg-[#0a0908]' : 'relative min-h-[420px] flex-1 overflow-hidden rounded-xl border border-white/10 bg-[#0a0908]';
  return (
    <div className={wrap} data-world-ready={ready ? '1' : '0'} data-world-mode={ui.mode} data-world-passeio={passeio ? '1' : '0'}>
      <div ref={host} className="absolute inset-0 touch-none" />
      {!ready && !failed && <div className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-neutral-400">Carregando o mundo...</div>}
      {failed && <div className="absolute inset-0 grid place-items-center text-xs text-red-300">Não foi possível carregar o mundo.</div>}
      {!ui.recording && (
        <>
          <div className="absolute left-2 top-2 flex gap-1.5">
            <button type="button" className={`${chip} ${ui.mode === 'avatar' ? chipOn : chipOff}`} aria-pressed={ui.mode === 'avatar'} onClick={() => dispatch({ t: 'set-mode', mode: 'avatar' })}>Deck</button>
            <button type="button" className={`${chip} ${ui.mode === 'god' ? chipOn : chipOff}`} aria-pressed={ui.mode === 'god'} onClick={() => dispatch({ t: 'set-mode', mode: 'god' })}>Modo Deus</button>
            {ui.mode === 'god' && <WorldSearch bots={searchable} onPick={(id) => world.current?.flyTo?.(id)} />}
          </div>
          <div className="absolute right-2 top-2 flex items-center gap-1.5 max-sm:left-2 max-sm:right-auto max-sm:top-12">
            {demoBadge}
            {pauseButton}
            {(
              <div role="group" aria-label="Velocidade do personagem" title="Velocidade do personagem ([ e ])" className="flex gap-1">
                {WORLD_SPEEDS.map((s) => (
                  <button key={s} type="button" className={`${chip} ${speed === s ? chipOn : chipOff}`} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{speedLabel(s)}</button>
                ))}
              </div>
            )}
            {(
              <button type="button" className={`${chip} ${sound.muted ? chipOn : chipOff}`} aria-pressed={sound.muted} title="Tecla M" onClick={sound.toggle}>{sound.muted ? 'Som desligado' : 'Som ligado'}</button>
            )}
            <button type="button" className={`${chip} ${round.open ? chipOn : chipOff}`} aria-pressed={round.open} onClick={() => round.setOpen(!round.open)}>{`Precisa de você${round.count !== null ? ` (${round.count})` : ''}`}</button>
            {meetingButton}
            {roundButton}
            <div className="relative">
              <button type="button" className={`${chip} ${menuOpen ? chipOn : chipOff}`} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="Mais opções da vila" onClick={() => setMenuOpen((v) => !v)}>⋯</button>
              {menuOpen && (
                <div role="menu" className="absolute right-0 top-full z-20 mt-1 flex min-w-44 flex-col gap-1 rounded-md border border-white/10 bg-neutral-950/95 p-1.5 backdrop-blur">
                  <button type="button" role="menuitemcheckbox" aria-checked={passeio} className={`${chip} ${passeio ? chipOn : chipOff} justify-start`} onClick={() => { const next = !passeio; savePasseio(next); setPasseio(next); }}>{passeio ? 'Modo passeio: ligado' : 'Modo passeio: desligado'}</button>
                  <button type="button" role="menuitem" className={`${chip} ${chipOff} justify-start`} onClick={() => { setMenuOpen(false); dispatch({ t: 'toggle-recording' }); }}>Gravação</button>
                  {ui.mode === 'god' && <button type="button" role="menuitemcheckbox" aria-checked={miniOpen} className={`${chip} ${miniOpen ? chipOn : chipOff} justify-start`} onClick={() => setMiniOpen((v) => !v)}>{miniOpen ? 'Ocultar mapa' : 'Mostrar mapa'}</button>}
                </div>
              )}
            </div>
          </div>
          {passeio && <FishingHud chipClass={`${chip} ${chipOff}`} />}
          {meetingPanel}
          {ui.mode === 'avatar' && ready && (
            <button type="button" className={`${chip} ${walk ? chipOn : chipOff} absolute bottom-10 right-2`} aria-pressed={walk} onClick={toggleWalk}>Passear com WASD</button>
          )}
          {passeio && ui.mode === 'avatar' && ready && (
            <button type="button" className={`${chip} ${chipOff} absolute bottom-2 right-2`} title="Tecla C" onClick={() => world.current?.callCar?.()}>Chamar carro</button>
          )}
          {ui.mode === 'god' && ready && miniOpen && (
            <div className="absolute bottom-2 right-2 max-sm:hidden">
              <WorldMinimap world={world} />
            </div>
          )}
          <p className="pointer-events-none absolute bottom-2 left-2 max-w-[calc(100%-10rem)] rounded bg-neutral-950/70 px-2 py-1 text-[11px] text-neutral-400 max-sm:hidden">
            {ui.mode === 'avatar' ? `${walk ? 'WASD ou setas · ' : ''}botão direito para andar · clique num bot (ou E perto dele) para conversar · E num computador para abrir um chat${passeio ? ' · E num carro estacionado para dirigir · C para chamar o seu carro' : ''}` : 'arraste para mover · roda ou pinça para o zoom · clique num bot'}
          </p>
        </>
      )}
      {pcNote && <p role="status" className="pointer-events-none absolute left-1/2 top-14 z-20 -translate-x-1/2 rounded-md border border-[#3fd17f]/40 bg-neutral-950/90 px-3 py-1.5 text-xs text-[#a8f0b8]">Demo: aqui abre um chat novo no Deck</p>}
      {activeTalk && talkBot && !watchId && (demo || onTalkSend) && (
        <NpcDialog
          bot={talkBot} talk={activeTalk} side={side} recording={ui.recording} following={followId === talkBot.id}
          onSend={(t) => (demo ? demoSend(talkBot.id, t) : onTalkSend?.(talkBot.id, t, ui.recording))}
          onOpenPc={() => { if (!demo) navigateTo(agentPath(talkBot.id, 'computador')); }}
          onOpenFiles={demo ? undefined : () => navigateTo(agentPath(talkBot.id, 'arquivos'))}
          onWatch={onWatchOpen && !demo ? () => { setWatchId(talkBot.id); onWatchOpen(talkBot.id); } : undefined}
          onUseComputer={onNewChat && !demo ? () => { closeTalk(); onNewChat(); } : undefined}
          onFollow={() => setFollowId((f) => (f === talkBot.id ? null : talkBot.id))}
          onClose={closeTalk}
        />
      )}
      {plantCard}
      {round.open && !ui.recording && <RondaPanel view={shownView} count={houseFilter && shownView.status === 'live' ? shownView.rows.length : round.count} filter={houseFilter ? { label: `Projeto: ${houseFilter}`, onClear: () => setHouseFilter(null) } : undefined} actions={rondaActions} onDone={round.markDone} onClose={round.close} summary={round.summary} onDismissSummary={round.dismiss} />}
      {carrierCard}
      {watchId && watch && watchBot && !ui.recording && <AgentModal bot={watchBot} watch={watch} onClose={closeWatch} onOpenFiles={demo ? undefined : () => { closeWatch(); navigateTo(agentPath(watchBot.id, 'arquivos')); }} />}
      {ui.recording && (
        <button type="button" aria-label="Sair da gravação" className="absolute right-2 top-2 h-7 w-7 rounded-full border border-white/10 bg-white/5 text-[11px] text-white/40 opacity-30 hover:opacity-100" onClick={() => dispatch({ t: 'exit-recording' })}>×</button>
      )}
    </div>
  );
}
