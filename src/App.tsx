import { clearStoredPrs } from './routes/prs/prs-store';
import './components/delight.css';
import { useTurnHaptics } from './app/useTurnHaptics';
import { useEdgeSwipeOpen } from './components/useEdgeSwipeOpen';
import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { memorizePrompt } from './components/chat/memorize';
import { KanbanButton } from './components/planner/KanbanButton';
import { Sidebar } from './components/chrome/sidebar/Sidebar';
import { DesktopShell } from './components/chrome/rail/DesktopShell';
import { MobileTopBar } from './components/chrome/sidebar/MobileTopBar';
import { TopBarSlotContext } from './components/chrome/sidebar/TopBarSlot';
import { MobileBottomNav } from './components/chrome/sidebar/MobileBottomNav';
import { MobileChatsHeader } from './components/chrome/sidebar/MobileChatsHeader';
import { MobileDrawerShortcuts } from './components/chrome/sidebar/MobileDrawerShortcuts';
import { pendingRequests } from './components/chrome/sidebar/mobile-pending';
import { MobileNavDrawer } from './components/chrome/sidebar/MobileNavDrawer';
import { SessionsPanel } from './components/Sessions';
import { QuotaBanner } from './components/chrome/QuotaBanner';
import { BodyFooter } from './components/chrome/BodyFooter';
import { OfflineNotice } from './components/chrome/OfflineNotice';
import { RestartNotice } from './components/chrome/RestartNotice';
import { UpdateNotice } from './components/chrome/UpdateNotice';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsHelp } from './components/ShortcutsHelp';
import { Toaster, ConfettiHost } from './components/primitives';
import { RewardHost } from './components/game/RewardHost';
import { EggsHost } from './components/game/EggsHost';
import { useGameSignals } from './game/useGameSignals';
import { BoxHealthHost } from './components/health/BoxHealthHost';
import { bitStateFor } from './components/bit/bit-state';
import { useRememberLastSession } from './cockpit/box-open';
import { useJustDone } from './components/bit/useJustDone';
import type { LinkState } from './components/bit/turn-bit-state';
import { RouteContent } from './app/RouteContent';
import { SettingsModal } from './app/SettingsModal';
import { settingsPages } from './app/settings-pages';
import { useSettingsBackdrop } from './app/useSettingsBackdrop';
import { useAgentNav } from './app/useAgentNav';
import { useCockpit } from './useCockpit';
import { useBoxes } from './cockpit/useBoxes';
import { useOtherBoxToasts } from './app/useOtherBoxToasts';
import { DesktopTitleBar } from './app/DesktopTitleBar';
import { useDesktopLinks } from './app/useDesktopLinks';
import { useActiveBoxUnread } from './app/useActiveBoxUnread';
import { totalRed, useBoxUnread } from './cockpit/box-unread';
import { boxStore } from './cockpit/boxes-store';
import { takePendingPrompt, PROMPT_LINK_MAX } from './cockpit/prompt-link';
import { toast } from './components/primitives/toast-bus';
import { takeNewIntent } from './cockpit/box-intent';
import { AGENT_EXECUTOR, AGENT_MEETINGS, AGENT_NEW, AGENT_STORE, menuRoute, useRoute } from './useRoute';
import { capacityBlocksSend } from './lib/capacity';
import { loadPref, usePersisted } from './lib/persist';
import { KANBAN_BUTTON_DEFAULT, KANBAN_BUTTON_KEY } from './lib/prefs';
import { pickRestoredSession } from './app/restore-session';
import { SUPABASE_ENABLED } from './lib/supabase';
import { useSupabaseAuth } from './lib/useSupabaseAuth';
import { useProfileHydration } from './lib/profile';
import { useSessionPrefsHydration } from './lib/session-prefs';
import { resolveAuthGate, useSealState } from './app/AuthGateView';
import { QrApproveModal } from './components/auth/QrApproveModal';
import { relReset } from './lib/time';
import { useTerminalTabs } from './app/useTerminalTabs';
import { useGlobalShortcuts } from './app/useGlobalShortcuts';
import { navRole, navLabel } from './components/chrome/nav-routes';
import { useRoleLanding } from './app/useRoleLanding';
import { useIsMobile } from './app/useIsMobile';
import { useKeyboardOpen } from './app/useKeyboardOpen';
import { useKeyboardViewport } from './app/useKeyboardViewport';
import { entryOpensNewChat, entryLandsOnTeamHome } from './app/entry-landing';
import { useTabTitle } from './app/useTabTitle';
import { useOfflineLatch } from './app/useOfflineLatch';
import { useReconnectAction } from './app/useReconnectAction';
import { useDiagReporter } from './app/diag/useDiagReporter';
import { useAppUpdate } from './app/useAppUpdate';
import { useAutoReload } from './app/useAutoReload';
import { reloadLoses } from './app/auto-reload';
import { usePairingEject } from './app/usePairingEject';
import { useLiveConnection } from './app/useLiveConnection';
import { useQuotaGate } from './app/useQuotaGate';
import { useOverlays } from './app/useOverlays';
import { useChatUrl } from './app/useChatUrl';
import { claudeQuotaApplies, usageAgentOf } from './components/chrome/usage-agent';
import { withoutBotThreads } from './components/sessions/bot-threads';
import { useCall } from './components/chat/call/useCall';
import { useAiConsent } from './components/chat/useAiConsent';
import { AiConsentSheet } from './components/chat/AiConsentSheet';
import { BlockerStrip } from './components/blockers/BlockerStrip';
import { SessionLinkContext } from './components/primitives/markdown/session-link-context';
import { ConnectionsContext } from './cockpit/ConnectionsContext';

function CockpitBody() {
  const cockpit = useCockpit();
  const {
    sessions, loading, activeId: activeSessionId, setActiveId: setActiveSessionId,
    messages, phase, settled, terminalBusy, sessionTodos, running, runningAnywhere, stalled, updated, runStart, draft, setDraft, conn, reconnectNow, authRequired, agentOnline, submitToken, rate, planUsage, planBlockedUntil, planReadAt, planNextReadAt, stats, capacity, mode, setMode, caps, claudeReady, claudeLogin, onClaudeLoginStart, onClaudeLoginCode, onClaudeLoginCancel, bypass, setBypass, model, setModel, models, onRefreshModels, onRefreshPlanUsage, effort, setEffort, selectedSkills, setSelectedSkills, mcpServers, selectedMcps, setSelectedMcps, slashCommands, term, discoveredTerms, listTerms,
    archived, onUnhide: handleUnhide, contextTokens, contextModel, sendCost, liveTurnTokens, turnStartedAt, bgAgents, usage, truncated, lastTurn, lastEnd, searchResults, onSearch,
    skills,
    attachments, onUpload, onRemoveAttachment, attPreview, onAttOpen, onAttClose, attThumbs, onAttThumb,
    onSend: rawSend, onApproveWorkflow, onEditUser: editUser, onStop: handleStop, onNew: cockpitNew, onNewWithDraft, marathon, onToggleMarathon, onRename: handleRename, onDescribe: handleDescribe, onClose: handleCloseSession, onDelete: handleDeleteSession,
    onOpenFull, onLoadOlder, onOpenSummary, onHandoff, handoffBusy,
    queue, queueAdd, queueRemove, queueEdit, queueMove, queueClear, queuePaused, queueReleaseAt, queueSetPaused, queueRetry, queueRetarget, queueRunBg, queueRunNow, queueForce, resumeOffer, resumeRun,
    drops, dropsLoaded, lastDrop, onDropList, onDropPut, onDropRm,
  } = cockpit;

  const { route, chatId, agentId, agentTab, skillId, nav, navChat, navAgent, navSkill } = useRoute();
  // Escolha explícita do usuário empilha history (voltar volta pro chat anterior);
  // trocas derivadas passam pelo useChatUrl com replace.
  const selectSession = useCallback((id: string) => {
    setActiveSessionId(id);
    if (id.startsWith('new-')) nav('/');
    else navChat(id);
  }, [setActiveSessionId, nav, navChat]);
  useChatUrl({ route, chatId, navChat, activeId: activeSessionId, setActiveId: setActiveSessionId, sessions, archived });
  const sessionLinks = useMemo(() => ({ ids: [...sessions, ...archived].map((x) => x.id), open: selectSession }), [sessions, archived, selectSession]);
  // Default-deny: sem caps (ainda não chegou) = não-admin. No T3 o caps vem do
  // relay (papel da conta no JWT); no loopback, do token/role local.
  const role = navRole(caps?.role);
  const isAdmin = role !== 'student';
  const isRoot = role === 'root';
  // Drop privado só existe pra admin (drop-* fora do STUDENT_ALLOWED): sem isso a
  // UI ofereceria um botão que o servidor responde com 'sem permissão'.
  const dropApi = useMemo(
    () => (isAdmin ? { drops, dropsLoaded, lastDrop, onDropList, onDropPut, onDropRm } : undefined),
    [isAdmin, drops, dropsLoaded, lastDrop, onDropList, onDropPut, onDropRm],
  );

  // Produto multi-conta (DR-023): quando o Supabase está ligado (deploy do relay),
  // a sessão vem do login e o access_token alimenta o WS. No loopback (Supabase
  // desligado) este hook fica inerte e o gate de token de sempre vale.
  const sbAuth = useSupabaseAuth((token) => submitToken(token ?? ''));
  const consent = useAiConsent(sbAuth.session?.user.id, rawSend, setDraft);
  const handleSend = consent.send;
  useProfileHydration(sbAuth.session?.user.id);
  useSessionPrefsHydration(sbAuth.session?.user.id);

  const rowRef = useRef<HTMLDivElement>(null);
  const { terminals, activeTermId, setActiveTermId, handleAddTerm, handleCloseTerm, attachable, attachExisting, runningTerm } = useTerminalTabs(term, discoveredTerms, listTerms);

  const [quotaClosed, setQuotaClosed] = useState(false);
  const quotaGate = useQuotaGate(planUsage, rate);
  const usageCtx = { activeId: activeSessionId, bots: cockpit.bots };
  const usageAgent = usageAgentOf(model, usageCtx);
  // Switching to Grok (or opening an Equipe bot pinned to it) must not keep the
  // Claude window's lock on the composer.
  const claudeQuota = claudeQuotaApplies(model, usageCtx);
  const composerPaused = claudeQuota && quotaGate.paused;
  const composerResetsAt = claudeQuota ? quotaGate.resetsAt : null;
  const capacityFull = capacityBlocksSend(capacity, running.has(activeSessionId));
  // Fechar o aviso vale pra ESTA janela de cota: sem o reset, quem fechou uma vez
  // nunca mais era avisado (nem na janela seguinte) até dar F5.
  const quotaWindow = rate?.resetsAt ?? null;
  useEffect(() => { setQuotaClosed(false); }, [quotaWindow]);

  useLiveConnection({ wsState: conn.ws, reconnectNow });
  const { showOffline, restarting, offlineSince } = useOfflineLatch(conn.ws, authRequired);
  const reconnect = useReconnectAction(reconnectNow, conn.ws);
  const diag = useDiagReporter({ conn: conn.ws, authRejected: SUPABASE_ENABLED && authRequired, agentOnline, showOffline, offlineSince });
  const [updateClosed, setUpdateClosed] = useState(false);
  const { updateReady, applyUpdate, newEntry } = useAppUpdate(conn.ws === 'connected');
  const seal = useSealState();
  const ejectPairing = usePairingEject(agentOnline, sbAuth.session?.user.id, conn.ws === 'connected');
  const isMobile = useIsMobile();
  const [topBarSlot, setTopBarSlot] = useState<HTMLElement | null>(null);
  // Só o celular tem teclado por cima da tela; num desktop de janela baixa a
  // heurística acertaria pelo motivo errado e mutilaria o chat à toa.
  const keyboardOpen = useKeyboardOpen() && isMobile;
  useKeyboardViewport();
  useOtherBoxToasts(!isMobile);
  useDesktopLinks();
  const link: LinkState = conn.ws === 'connected' ? 'open' : conn.ws === 'reconnecting' ? 'connecting' : 'closed';
  const anyRunning = runningAnywhere.size > 0;
  const justDone = useJustDone(anyRunning);
  useTurnHaptics(phase, justDone);
  const bitState = bitStateFor({ conn: link, agentOnline, running: anyRunning, thinking: phase === 'thinking', justDone });

  const { drawer, setDrawer, termSheet, setTermSheet, palette, setPalette, help, setHelp } = useOverlays(route);
  useEdgeSwipeOpen(isMobile && !drawer, () => setDrawer(true));
  useGameSignals(route, palette, cockpit.canvasBoard.cards);
  const [focusSignal, setFocusSignal] = useState(0);

  // Citar uma mensagem: vira blockquote no topo do rascunho atual (trunca longos).
  // Ref + useCallback: identidade estável pro memo do MessageRow (setDraft não
  // aceita updater funcional — é keyed pela sessão ativa no hook).
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const quoteMsg = useCallback((text: string) => {
    const clipped = text.length > 280 ? text.slice(0, 280).trimEnd() + '…' : text;
    const quoted = clipped.split('\n').map((l) => '> ' + l).join('\n');
    const cur = draftRef.current;
    setDraft((cur ? cur.trimEnd() + '\n\n' : '') + quoted + '\n\n');
    setFocusSignal((n) => n + 1);
  }, [setDraft]);
  const memorizeMsg = useCallback((text: string) => {
    const cur = draftRef.current;
    setDraft((cur ? cur.trimEnd() + '\n\n' : '') + memorizePrompt(text) + '\n\n');
    setFocusSignal((n) => n + 1);
  }, [setDraft]);

  // Pós-F5 restaura o chat da URL (/c/<id>), senão a última sessão aberta
  // (persistida); só cai na mais recente se nenhuma existir mais ou no 1º acesso.
  useEffect(() => {
    if (activeSessionId || !sessions.length) return;
    const pick = pickRestoredSession({ chatId, saved: loadPref('activeId', ''), sessions, archived, loading });
    if (pick) setActiveSessionId(pick);
  }, [activeSessionId, sessions, archived, chatId, loading, setActiveSessionId]);

  useRoleLanding({ route, capsKnown: !!caps, role, nav, landOnTeam: entryLandsOnTeamHome && !isMobile });

  // Between a reload and the first session list there is no active session yet: without
  // this the chat flashed the empty "new chat" screen before jumping back to the open one.
  const restoring = !entryOpensNewChat && !activeSessionId && (loading || sessions.length > 0) && (!!chatId || !!loadPref('activeId', ''));

  const activeSession = sessions.find((s) => s.id === activeSessionId) || archived.find((s) => s.id === activeSessionId) || null;

  const handleNew = useCallback(() => {
    cockpitNew();
    setDrawer(false);
    nav('/');
  }, [cockpitNew, setDrawer, nav]);
  useEffect(() => { if (takeNewIntent(boxStore.get().pref)) handleNew(); }, [handleNew]);
  const enteredNew = useRef(false);
  useEffect(() => {
    if (!entryOpensNewChat || enteredNew.current) return;
    enteredNew.current = true;
    handleNew();
  }, [handleNew]);

  const call = useCall({ messages, phase, onSend: handleSend, sessionKey: activeSessionId, pendingIds: cockpit.pendingSessionIds });
  const reloadHeld = updateClosed || showOffline || restarting || phase !== 'idle' || call.state.phase !== 'off' || reloadLoses(cockpit.unsent);
  useAutoReload(newEntry, reloadHeld, applyUpdate);

  const sidebarSessions = useMemo(() => withoutBotThreads(sessions, cockpit.bots), [sessions, cockpit.bots]);
  useActiveBoxUnread(sidebarSessions, cockpit.seen, activeSessionId, runningAnywhere);
  useTabTitle(running, updated, totalRed(useBoxUnread()), cockpit.blockers.visible ? cockpit.blockers.items.length : 0);
  const openPalette = useCallback(() => { setDrawer(false); setPalette(true); }, [setDrawer, setPalette]);
  const sessionsProps = { onPalette: openPalette, sessions: sidebarSessions, loading, activeId: activeSessionId, onSelect: selectSession, onNew: handleNew, marathon, onToggleMarathon, onRename: handleRename, onDescribe: handleDescribe, onClose: handleCloseSession, onDelete: handleDeleteSession, onStop: handleStop, archived, onUnhide: handleUnhide, running: runningAnywhere, stalled, updated, runStart, searchResults, onSearch, userId: sbAuth.session?.user.id };
  useRememberLastSession(activeSessionId);
  useGlobalShortcuts({ sessions: sidebarSessions, running: runningAnywhere, activeSessionId, setActiveSessionId: selectSession, updated, nav, onNew: handleNew, setPalette, setHelp });
  const usageDock = { usageAgent, planUsage, planBlockedUntil, planReadAt, planNextReadAt, onRefreshPlanUsage, grokUsage: cockpit.grokUsage, onRefreshGrokUsage: cockpit.onRefreshGrokUsage, quotaWarn: quotaGate.warn, quotaPaused: quotaGate.paused, quotaResetsAt: quotaGate.resetsAt, stats, capacity };
  const chatProps = { session: activeSession, messages, phase, settled, terminalBusy, sessionTodos, draft, setDraft, onSend: handleSend, onPrompt: handleSend, onApproveWorkflow, onStop: handleStop, mode, setMode, caps, claudeReady, claudeLogin, agents: cockpit.agents, onClaudeLoginStart, onClaudeLoginCode, onClaudeLoginCancel, bypass, setBypass, model, setModel, models, onRefreshModels, effort, setEffort, skills, selectedSkills, setSelectedSkills, selectedMcps, setSelectedMcps, mcpServers, slashCommands, contextTokens, contextModel, sendCost, liveTurnTokens, turnStartedAt, bgAgents, lastTurn, lastEnd, onNew: handleNew, onHandoff, handoffBusy, attachments, onUpload, onRemoveAttachment, attPreview, onAttOpen, onAttClose, attThumbs, onAttThumb, onEditUser: editUser, onQuote: quoteMsg, onMemorize: memorizeMsg, onRename: handleRename, onDelete: handleDeleteSession, onOpenFull, onLoadOlder, onOpenSummary, truncated, onShowHelp: () => setHelp(true), focusSignal, isMobile, onMenu: () => setDrawer(!drawer), keyboardOpen, quotaPaused: composerPaused, capacityFull, quotaResetsAt: composerResetsAt, queue, queueAdd, queueRemove, queueEdit, queueMove, queueClear, queuePaused, queueReleaseAt, queueSetPaused, queueRetry, queueRetarget, queueRunBg, queueRunNow, queueForce, resumeOffer, resumeRun, conn: link, call, usage: usageDock, restoring, sessionFiles: { data: cockpit.sessionFileData, get: cockpit.onSessionFileGet }, onRotateAgent: isAdmin ? cockpit.onTeamRotate : undefined, deployWait: isAdmin ? { wait: cockpit.deployWait, get: cockpit.onDeployWaitGet, sessions: [...sessions, ...archived], open: selectSession } : undefined };
  const termProps = { terminals, activeId: activeTermId, onSelect: setActiveTermId, onAdd: handleAddTerm, onClose: handleCloseTerm, term, attachable, onAttach: attachExisting };

  const agent = useAgentNav({
    bots: cockpit.bots, teamLoaded: cockpit.teamLoaded, rotated: cockpit.rotated, sessions, running, activeId: activeSessionId, phase, interrupted: cockpit.interrupted, runStart,
    pendingQuestions: cockpit.pendingQuestions, teamMessages: cockpit.teamMessages, connected: conn.ws === 'connected', onTeamGet: cockpit.onTeamGet, onOpenBot: cockpit.onOpenBot,
  }, route, nav, navAgent);
  const sidebarProps = { ...sessionsProps, agents: agent.views, activeAgentId: agent.active?.bot.id ?? null, onOpenAgent: agent.open, onNewAgent: isAdmin ? agent.openNew : undefined };
  const quotaNotice = claudeQuota && quotaGate.warn && !quotaClosed && rate ? <QuotaBanner reset={relReset(rate.resetsAt)} onClose={() => setQuotaClosed(true)} /> : null;
  const bodyFooter = isMobile ? null : <BodyFooter end={quotaNotice} />;
  const agentSwitch = useMemo(() => ({ views: agent.views, activeId: agent.active?.bot.id ?? null, onOpen: agent.open, onFree: handleNew }), [agent.views, agent.active, agent.open, handleNew]);
  const [showKanban] = usePersisted<boolean>(KANBAN_BUTTON_KEY, KANBAN_BUTTON_DEFAULT);
  const kanbanOn = isAdmin && showKanban && !!cockpit.planner;
  const phoneTeam = useMemo(
    () => (kanbanOn && cockpit.planner ? { kanban: { planner: cockpit.planner, bots: cockpit.bots } } : undefined),
    [kanbanOn, cockpit.planner, cockpit.bots],
  );
  const chatWithTeam = { ...chatProps, teamSlot: kanbanOn && cockpit.planner ? <KanbanButton planner={cockpit.planner} bots={cockpit.bots} /> : undefined, agentSwitch, phoneTeam, footer: bodyFooter };
  const userId = sbAuth.session?.user.id;
  const account = useMemo(
    () => ({ userId, onSignOut: SUPABASE_ENABLED ? async () => { clearStoredPrs(); await sbAuth.signOut(); } : undefined, onChangePassword: SUPABASE_ENABLED ? sbAuth.changePassword : undefined, drops: dropApi }),
    [userId, sbAuth.signOut, sbAuth.changePassword, dropApi],
  );

  const closeDrawer = useCallback(() => setDrawer(false), [setDrawer]);
  const drawerNav = drawer ? (
    <Sidebar
      route={menuRoute(route, agentId)} nav={(to) => { setDrawer(false); nav(to); }} role={role}
      onNew={handleNew} onPalette={openPalette}
      bitState={bitState} conn={conn.ws} account={account}
      sessions={(
        <div className="flex h-full flex-col">
          <MobileChatsHeader views={agent.views} onOpenAgent={(id) => { closeDrawer(); agent.open(id); }} onTeam={role === 'student' ? undefined : () => { closeDrawer(); nav('/equipe'); }} />
          <MobileDrawerShortcuts role={role} views={agent.views} onNavigate={(to) => { closeDrawer(); nav(to); }} />
          <div className="min-h-0 flex-1"><SessionsPanel {...sidebarProps} embedded onCloseMobile={closeDrawer} /></div>
        </div>
      )}
      drawer={{ onClose: closeDrawer }}
    />
  ) : null;
  const settings = useSettingsBackdrop(route);
  const viewRoute = settings.viewRoute;
  const chatSurface = viewRoute === '/';
  const pageTitle = viewRoute === '/agentes'
    ? (!agentId ? 'Agentes' : agentId === AGENT_NEW ? 'Novo agente' : agentId === AGENT_STORE ? 'Loja' : agentId === AGENT_MEETINGS ? 'Reuniões' : agentId === AGENT_EXECUTOR ? 'Executor' : agent.views.find((v) => v.bot.id === agentId)?.bot.name ?? 'Agente')
    : navLabel(viewRoute) ?? (viewRoute === '/onboarding' ? 'Começar' : 'Deck');

  const connectionsCtx = useMemo(() => ({ connections: cockpit.connections, loaded: cockpit.connectionsLoaded, refresh: cockpit.onConnectionsGet }), [cockpit.connections, cockpit.connectionsLoaded, cockpit.onConnectionsGet]);
  const gate = resolveAuthGate({ sbAuth, seal, ejectPairing, authRequired, submitToken });

  // Only past the auth/pairing gate, with the socket up and sessions loaded: the
  // stored prompt is consumed exactly once and never sent, only drafted.
  const promptReady = !gate && conn.ws === 'connected' && !loading;
  useEffect(() => {
    if (!promptReady) return;
    const link = takePendingPrompt();
    if (!link) return;
    onNewWithDraft(link.prompt);
    setDrawer(false);
    nav('/');
    setFocusSignal((n) => n + 1);
    if (link.hadInvisible) toast('O link tinha caracteres invisíveis — foram removidos. Confira o texto antes de enviar.', { tone: 'error', durationMs: 10000 });
    if (link.truncated) toast(`O prompt do link passou de ${PROMPT_LINK_MAX} caracteres e foi cortado.`);
  }, [promptReady, onNewWithDraft, setDrawer, nav]);

  if (gate) return gate;

  return (
    <ConnectionsContext.Provider value={connectionsCtx}>
    <SessionLinkContext.Provider value={sessionLinks}>
      {SUPABASE_ENABLED && <QrApproveModal signedIn={!!sbAuth.session} />}
      <AiConsentSheet open={consent.open} onAgree={consent.agree} onDecline={consent.decline} />
    <TopBarSlotContext.Provider value={topBarSlot}>
    {/* Safe-area nos quatro lados: com `viewport-fit=cover` o notch em landscape
        come a lateral, e sem left/right o header e o composer ficam sob o entalhe. */}
    <div
      className="relative flex h-full flex-col bg-neutral-950"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      <CommandPalette
        open={palette} onClose={() => setPalette(false)}
        nav={nav} onNew={handleNew}
        mode={mode} setMode={setMode}
        sessions={sessions} onSelectSession={selectSession}
        running={running} onStop={handleStop} onFocusComposer={() => setFocusSignal((n) => n + 1)}
        onShowHelp={() => setHelp(true)}
        draft={palette ? draft : ''}
        role={role}
      />
      <ShortcutsHelp open={help} onClose={() => setHelp(false)} />
      <DesktopTitleBar />
      <BlockerStrip {...cockpit.blockers} held={cockpit.held} />
      <div className="flex min-h-0 flex-1">
        {!isMobile && (
          <DesktopShell
            route={menuRoute(route, agentId)} nav={nav} navAgent={navAgent} role={role} onNew={handleNew} onPalette={openPalette}
            bitState={bitState} conn={conn.ws} account={account}
            agents={agent.views} activeAgentId={agent.active?.bot.id ?? null} onOpenAgent={agent.open} onNewAgent={isAdmin ? agent.openNew : undefined}
            onRotateAgent={isAdmin ? cockpit.onTeamRotate : undefined}
            sessionsPanel={<SessionsPanel {...sessionsProps} embedded />}
            chatSessions={sidebarSessions} sessions={sessions} activeSessionId={activeSessionId} running={runningAnywhere} onSelectSession={selectSession}
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {isMobile && !chatSurface && viewRoute !== '/equipe' && (
            <MobileTopBar onMenu={() => setDrawer(!drawer)} menuOpen={drawer} title={pageTitle} slotRef={setTopBarSlot} />
          )}
          {/* Âncora de altura zero no fluxo: o aviso pende daqui, logo abaixo do topo da coluna. */}
          <div className="relative z-40">
            <OfflineNotice show={showOffline} cause={diag.cause} box={diag.box} reconnect={reconnect} offlineSince={offlineSince} />
            {/* Um de cada vez na mesma âncora, e offline ganha: sem servidor não há
                versão nova pra buscar, e recarregar ali só daria página em branco. */}
            <RestartNotice show={restarting && !showOffline} />
            <UpdateNotice show={updateReady && !updateClosed && !showOffline && !restarting} loses={reloadLoses(cockpit.unsent)} onApply={applyUpdate} onDismiss={() => setUpdateClosed(true)} />
          </div>

          <RouteContent
            route={viewRoute} agentRoute={{ id: agentId, tab: agentTab, open: navAgent }} skillRoute={{ id: skillId, open: navSkill }} isMobile={isMobile} isAdmin={isAdmin} capsKnown={!!caps} isRoot={isRoot} connected={conn.ws === 'connected'}
            cockpit={cockpit} chatProps={chatWithTeam} termProps={termProps}
            onOpenSession={selectSession} agent={agent} userId={userId}
            layout={{ rowRef }}
            mobile={{ drawer, setDrawer, termSheet, setTermSheet, runningTerm, drawerNav }}
          />
          <SettingsModal
            open={settings.open} onClose={settings.close} route={route} role={role} nav={nav} isMobile={isMobile} connected={conn.ws === 'connected'}
            cockpit={cockpit} account={account} usageDock={usageDock} onOpenSession={selectSession}
            pages={settingsPages({ cockpit, connected: conn.ws === 'connected', isAdmin, isRoot, onOpenAgentChat: (m) => { handleNew(); setModel(m); nav('/'); } })}
          />
          {!isMobile && !chatSurface && bodyFooter}
          {isMobile && !keyboardOpen && !chatSurface && (
            <MobileBottomNav
              role={role} route={viewRoute} pending={pendingRequests(agent.views)} conn={conn.ws} account={account}
              onNavigate={nav} onConversations={() => setDrawer(true)}
            />
          )}
        </div>
      </div>
      {isMobile && !chatSurface && (
        <MobileNavDrawer open={drawer} onClose={() => setDrawer(false)}>{drawerNav}</MobileNavDrawer>
      )}
      <BoxHealthHost />
      <Toaster phoneTop={isMobile && chatSurface} aboveTabBar={isMobile && !keyboardOpen && !chatSurface} />
      <ConfettiHost />
      <RewardHost />
      <EggsHost />
    </div>
    </TopBarSlotContext.Provider>
    </SessionLinkContext.Provider>
    </ConnectionsContext.Provider>
  );
}

// The box is the identity of everything the cockpit holds in memory (sessions,
// terminals, queues): switching remounts the tree so none of it leaks across boxes.
export function CockpitApp() {
  const { current } = useBoxes();
  return <CockpitBody key={current ?? ''} />;
}
