import { WebSocket } from 'ws';
import { generateKeyPairSync, createPrivateKey, sign as edSign } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, hostname, loadavg, cpus } from 'node:os';
import type { Role } from './auth';
import { capsFor } from './auth';
import { CONFIG } from './config';
import { serveConnection } from './ws/serve-connection';
// Side effect only: registers the canvas "card → review" listener on
// onTurnClosed (server/canvas/turn-hooks.ts) at import time — same as
// server/index.ts, since this entry point never imports that one.
import './canvas/card-review';
import './sessions/turn-outcome';
import { setClientSource, broadcast } from './ws/broadcast';
import { claudeAuthWatch } from './claude-auth-watch';
import { mcpServerDefsSync, claudeReady } from './admin-ops';
import { refreshClaudeAiConnectors } from './mcp/claudeai-connectors';
import { getSlashCommands } from './ws/slash';
import { startParkedDrainer, resumeOrphanRuns } from './ws/runs';
import { startAutoRotate } from './ws/autorotate';
import { startVillageRound } from './village/timer';
import { startVillageAlerts } from './village/alerts';
import { startTeamMessaging } from './ws/team-deliver';
import { takeOrphanRuns } from './ws/recover';
import { freezePending } from './ws/pending';
import { recoverPending } from './ws/pending-recover';
import { readMemInfo } from './ws/mem-guard';
import { startRunReaper } from './ws/reaper';
import { busyFrame, killAllRuns, threads } from './ws/threads';
import { startCvLivenessLoop, startLiveElsewhereLoop, liveElsewhereFrame } from './canvas/cv-liveness';
import { emitCanvasMsg, hasCanvasClients } from './ws/canvas-clients';
import { startModelsLoop, getLastModels } from './ws/models';
import { startAuthKeepAlive } from './ws/auth-health';
import { startPlanUsageLoop, planUsageFrame, requestPlanUsageRefresh } from './ws/usage-plan';
import { startGrokUsageLoop, grokUsageFrame, requestGrokUsageRefresh } from './ws/usage-grok';
import { getLastRate } from './ws/rate';
import { startStatsLoop } from './ws/stats-loop';
import { startSessionsWatch } from './sessions/watch';
import { startPointsWatch } from './points-watch';
import { startDflPointsWatch } from './dfl-points-watch';
import { startDflDraftsWatch } from './dfl-drafts-watch';
import { loadManagedEnv } from './admin-ops';
import { startAutoPauseLoop } from './canvas/autopause-loop';
import { SealedHub, loadE2eKeys, tofuWindow, type AgentKeys } from './e2e/hub';
import { deviceFrameHandler } from './e2e/manage';
import { createEnrollCode, listDevices, revokeDevice, storePreauth } from './e2e/devices';
import { startSelfUpdate } from './self-update';
import { startHealthLoop } from './box-health';
import { startCliAutoUpdate } from './engine/cli-update';
import { startNodeUpgrade } from './node-upgrade';
import { ensureBundledSkills } from './bundled-skills';
import { agentDir, bootConfirmer, CONFIRM_UPTIME_MS, realFs } from './self-update-boot';
import { captureErrors, diagFrame, noteCleanExit, takePending, writePending } from './agent-diag';
import { reportPower, setPowerReporter } from './box-power';
import { currentPowerReport } from './ws/box-power-frames';
import { execFileSync } from 'node:child_process';

// Entrypoint do AGENTE T3 (DR-023): em vez de escutar (attachWs), DISCA pro relay
// e serve o MESMO protocolo pelo socket de saída. O relay encaminha os frames do
// browser daquela conta pra cá; o engine roda local (claude -p na VPS do fellow) e
// as respostas voltam por broadcast → setClientSource([socket]) → relay → browser.
// Reusa serveConnection (idêntico ao listen). A chave privada NASCE e FICA aqui.

const DIR = process.env.DECK_AGENT_DIR || join(homedir(), '.deck-agent');
const ID_FILE = join(DIR, 'identity.json');

// Role do engine deste agente. Default 'student' = least-capability (chat/sessões/
// contexts SEM term-*/bypass/admin) — seguro pra box de fellow. O DONO da própria
// box opta por 'admin' via DECK_AGENT_ROLE pra ter controle total (terminais,
// admin, etc): roteamento é por-conta, então só a conta dona alcança este agente.
// Sem isto, o relay anuncia caps de root/admin pro browser mas o agente nega tudo
// ("sem permissão" em term-open/admin/…).
const AGENT_ROLE: Role = process.env.DECK_AGENT_ROLE === 'admin' ? 'admin' : 'student';
// The owner-only frames (shared/root-frames.ts) need the ACCOUNT to be root, which
// only the relay knows (JWT): it drops them for any other account before they get
// here. Routing is per account, so this agent only ever sees its own account's
// frames; what it adds is the box side — a fellow's student box never serves them.
const AGENT_ROOT = AGENT_ROLE === 'admin';
// Opt-in written by agent-setup for an install on the account's own machine; an
// isolated install on a shared host leaves it off (see authorize).
const OWN_TERMINAL = AGENT_ROLE === 'admin' || process.env.DECK_AGENT_TERMINAL === '1';

export interface Identity { agentId: string; privateKeyPem: string; publicKey: string }

// Gera um par Ed25519. Privada em PKCS8 PEM (fica no disco do fellow, 0600);
// pública em SPKI DER base64 — o formato que o relay (verifyAgentSignature) espera.
export function generateIdentityKeys(): { privateKeyPem: string; publicKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
}

export function loadIdentity(): Identity | null {
  try { return JSON.parse(readFileSync(ID_FILE, 'utf8')) as Identity; } catch { return null; }
}

export function saveIdentity(id: Identity): void {
  // Born private: written with the default umask (0644) and chmod'ed after, the
  // private key was readable by other users of a shared fellow VPS in between (or
  // for good, if the chmod failed). The chmod stays for files that already exist.
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  writeFileSync(ID_FILE, JSON.stringify(id, null, 2), { mode: 0o600 });
  try { chmodSync(ID_FILE, 0o600); } catch { /* best-effort em FS sem perms */ }
}

// Mensagem assinada no handshake = challenge + agentId (domain separation: a
// assinatura vale só pra este agente, não é reusável noutro contexto/endpoint).
export function challengeMessage(challenge: string, agentId: string): string {
  return `${challenge}.${agentId}`;
}

// Assina o challenge (domain-separado) com a privada. Base64, igual ao verify do relay.
export function signChallenge(privateKeyPem: string, challenge: string, agentId: string): string {
  return edSign(null, Buffer.from(challengeMessage(challenge, agentId)), createPrivateKey(privateKeyPem)).toString('base64');
}

// The cv-liveness loop runs only while someone is looking at a canvas.
export function canvasLoopGate(hasClients: () => boolean, hasCanvas: () => boolean): () => boolean {
  return () => hasClients() && hasCanvas();
}

// Backoff exponencial com teto (reconnect do dial; o listen nunca precisou).
export function backoffMs(attempt: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
}

// Socket cujo broadcast está ativo. Compare-and-clear: o 'close' do socket antigo
// NÃO pode zerar a fonte de um socket novo que já reconectou (race de reconnect).
let activeWs: WebSocket | null = null;
// Presença de browser na conta (sinal do relay: browsers-present/no-browsers). Os
// loops periódicos (stats 2s, plan-usage 60s, models) rodavam enquanto o agente
// estivesse pareado, mesmo sem NENHUMA aba aberta — queimava quota OAuth/CPU 24/7.
// Default true: se o relay for uma versão antiga (sem os frames), comporta como antes
// (loops rodam) — sem regressão; só PAUSA quando o relay novo diz que ninguém olha.
let browsersPresent = true;

// T5: by default the agent serves ONLY sealed channels from enrolled devices
// (server/e2e). Plaintext frames from the relay are dropped: the relay is a
// router, not a principal. DECK_E2E=off restores the old trusted-relay mode and
// exists only to recover a box whose devices were lost.
export const E2E_REQUIRED = process.env.DECK_E2E !== 'off';
let hub: SealedHub | null = null;
const tofu = tofuWindow();
let agentKeys: AgentKeys | null = null;

// Reemite o bootstrap inteiro na chegada de um browser. No modo dial o
// serveConnection só faz o bootstrap UMA vez (no agent-ready, antes de qualquer
// aba). Um browser que abre/recarrega depois multiplexa no MESMO socket do agente
// — não dispara novo serveConnection — então precisa receber tudo de novo aqui,
// senão a barra de usage/telemetria/modelos/MCP fica vazia até o próximo poll (60s)
// ou até um prompt. Os snapshots são leituras baratas de cache.
function reemitBootstrap(ws: WebSocket): void {
  try {
    const s = (m: unknown) => ws.send(JSON.stringify(m));
    const authReady = claudeReady();
    s({ t: 'claude-auth', ready: authReady });
    if (!authReady) claudeAuthWatch.ensure();
    s({ t: 'mcp-servers', servers: Object.keys(mcpServerDefsSync()) });
    const slash = getSlashCommands();
    if (slash.length) s({ t: 'slash-commands', items: slash });
    s(busyFrame());
    void liveElsewhereFrame().then(s).catch(() => {});
    const rate = getLastRate();
    if (rate) s({ t: 'rate', ...rate });
    const planFrame = planUsageFrame();
    if (planFrame) s(planFrame);
    // Always ask, like the listen bootstrap: single-flight, MIN_GAP and the 429
    // cooldown already hold the request back.
    requestPlanUsageRefresh();
    const grokFrame = grokUsageFrame();
    if (grokFrame) s(grokFrame);
    void requestGrokUsageRefresh('idle');
    const models = getLastModels();
    if (models.length) s({ t: 'models', models });
    // Reconecta no meio de um turno: replaya o snapshot acumulado pra reconstruir o
    // turno em voo (o serveConnection só replaya no agent-ready).
    for (const [key, thread] of threads) {
      s({ t: 'replay', sessionKey: key, text: thread.text, thinking: thread.thinking, tools: thread.tools, startedAt: thread.startedAt, sessionId: thread.sessionId, model: thread.model });
    }
  } catch { /* socket indo embora */ }
}

// Control frames from the relay itself; everything else on the plaintext path
// is a browser frame that skipped the sealed channel.
const RELAY_CONTROL = /^\{"t":"(browsers-present|no-browsers|agent-ready|challenge)"/;
let plaintextWarned = false;
function warnPlaintextOnce(s: string): void {
  if (plaintextWarned || RELAY_CONTROL.test(s)) return;
  plaintextWarned = true;
  console.error('[agent] e2e: plaintext frame from the relay dropped (only sealed channels are served)');
}

const POWER_REPORT_MS = 30_000;

export const ANOTHER_AGENT_CLOSE = 4409;
// Past the relay's heartbeat window (~60 s), so a half-open socket of a re-paired
// box is gone by the next try, without hammering while another box holds the slot.
export const ANOTHER_AGENT_WAIT_MS = 90_000;
// The relay no longer knows this agent (revoked from the Deck, or deleted): every
// retry is a DB read on the relay and can't succeed until someone re-pairs.
export const UNKNOWN_AGENT_WAIT_MS = 10 * 60_000;

export function redialWaitMs(code: number, reason: string, attempt: number): number {
  if (code === ANOTHER_AGENT_CLOSE) return ANOTHER_AGENT_WAIT_MS;
  if (code === 4401 && reason === 'unknown agent') return UNKNOWN_AGENT_WAIT_MS;
  return backoffMs(attempt);
}

// The name this box shows in the Deck's box list. The relay sanitizes it too.
export function boxLabel(env: NodeJS.ProcessEnv = process.env): string {
  return (env.DECK_BOX_LABEL ?? '').trim() || hostname();
}

export function relayLogLine(event: string, fields: Record<string, string | number> = {}): string {
  return JSON.stringify({ ts: new Date().toISOString(), event, ...fields });
}
function relayLog(event: string, fields: Record<string, string | number> = {}): void {
  console.log(relayLogLine(event, fields));
}

function connect(relayUrl: string, id: Identity, onOpen: () => void, onClose: (code: number, reason: string) => void, onAuthed: () => void): WebSocket {
  relayLog('relay_connect');
  const ws = new WebSocket(`${relayUrl.replace(/\/$/, '')}/agent`);
  const openedAt = Date.now();
  let ready = false;

  const onHandshake = (raw: import('ws').RawData) => {
    let m: { t?: string; nonce?: string } = {};
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (m.t === 'challenge' && typeof m.nonce === 'string') {
      ws.send(JSON.stringify({ t: 'agent-auth', sig: signChallenge(id.privateKeyPem, m.nonce, id.agentId) }));
    } else if (m.t === 'agent-ready') {
      if (ready) return;                            // idempotente: ignora 2º agent-ready
      ready = true;
      onAuthed();                                   // backoff só zera após AUTH ok (não no TCP-open)
      ws.removeListener('message', onHandshake);    // serveConnection assume o loop
      activeWs = ws;
      if (E2E_REQUIRED && agentKeys) {
        const keys = agentKeys;
        const sealed = new SealedHub({
          keys,
          link: ws,
          serve: (peer) => serveConnection(peer as unknown as WebSocket, { role: AGENT_ROLE, root: AGENT_ROOT, ownTerminal: OWN_TERMINAL, transport: 'sealed', human: `${id.agentId}:${peer.devicePub.slice(0, 16)}` }),
          intercept: deviceFrameHandler(keys.pub, () => hub, id.agentId),
          onPeersChanged: () => {},
          boxId: id.agentId,
          tofu,
        });
        hub = sealed;
        setClientSource({ get clients() { return sealed.peers.values() as unknown as Iterable<WebSocket>; } });
        ws.on('message', (raw: Buffer) => {
          const s = raw.toString();
          if (sealed.handle(s)) return;
          warnPlaintextOnce(s);
        });
        ws.on('close', () => { sealed.closeAll(); if (hub === sealed) hub = null; });
      } else {
        setClientSource({ clients: new Set([ws]) });  // broadcast sai por ESTE socket
        serveConnection(ws, { role: AGENT_ROLE, root: AGENT_ROOT, ownTerminal: OWN_TERMINAL, sendCaps: false }); // relay é a fonte do caps
      }
      // bootstrap do serveConnection já replaya o último snapshot (models/plan-usage/
      // stats) PRA ESTE socket; os loops periódicos (startLoops no runAgent) seguem
      // emitindo via broadcast enquanto este socket for o activeWs.
      // canBypass é capacidade LOCAL do agente (allowBypass + localOnly + role admin):
      // o relay sozinho não sabe disso e força false. Reporta a real pro relay casar
      // com o papel do browser — o bypass continua aplicado SÓ aqui (bypassAllowed).
      ws.send(JSON.stringify({ t: 'agent-caps', canBypass: capsFor(AGENT_ROLE, CONFIG).canBypass, terminal: OWN_TERMINAL, sealed: hub !== null && activeWs === ws }));
      sendPendingDiag(ws);
      // Plaintext to the relay on purpose: it is the relay that shows the box as off once this socket drops.
      setPowerReporter((r) => { try { ws.send(JSON.stringify(r)); } catch { /* link going away */ } });
      reportPower(currentPowerReport());
      // Listener adicional (coexiste com o do serveConnection): os frames de presença
      // do relay alternam os loops periódicos. São control-only — o dispatch os ignora
      // como tipo desconhecido, então não há conflito em receberem nos dois listeners.
      ws.on('message', (raw: Buffer) => {
        try {
          const p = JSON.parse(raw.toString()) as { t?: string };
          if (p.t === 'browsers-present') {
            browsersPresent = true;
            // Frames one-shot do bootstrap (mcp-servers, slash) foram enviados no
            // agent-ready — possivelmente antes de QUALQUER browser conectar. Os
            // loops periódicos cobrem stats/usage/models; estes não têm loop, então
            // um browser que chega depois nunca os recebia (seletor de MCP vazio,
            // slash sumido). Reemite na chegada de browser.
            if (!E2E_REQUIRED) reemitBootstrap(ws);
          }
          else if (p.t === 'no-browsers') browsersPresent = false;
          // Qualquer comando do cliente prova que há aba olhando. O relay só emite
          // browsers-present na transição 0→1; um socket fantasma no registry dele
          // faz a transição nunca acontecer e a flag fica presa em false — aí TODOS
          // os loops periódicos param (hasClients) e o seletor de MCP fica vazio pra
          // sempre. Autocura a partir do tráfego real.
          else if (p.t) browsersPresent = true;
        } catch { /* não-JSON: ignora */ }
      });
    }
  };

  ws.on('open', () => { relayLog('relay_open'); onOpen(); ws.send(JSON.stringify({ t: 'agent-hello', agentId: id.agentId })); });
  ws.on('message', onHandshake);
  ws.on('close', (code, reason) => { relayLog('relay_close', { code, reason: reason.toString().slice(0, 40), ms: Date.now() - openedAt }); if (activeWs === ws) { setClientSource(null); setPowerReporter(null); activeWs = null; browsersPresent = true; } onClose(code, reason.toString()); });
  ws.on('error', () => { /* o 'close' cuida do reconnect */ });

  // Health check do link: ping a cada 30s E checa o pong. Sem checar o pong um
  // socket meio-aberto (relay reiniciou, NAT dropou, laptop dormiu) fica "vivo"
  // pra sempre engolindo frames. Se não veio pong desde o último ping, o link
  // está morto → terminate() → dispara o 'close' → reconnect com backoff.
  // Também reconecta se o buffer de saída encalhar: um relay que para de DRENAR
  // (consumidor lento/meio-morto que ainda responde pong) deixa o bufferedAmount
  // crescer sem parar. Aí os loops periódicos (stats é 'droppable' no broadcast)
  // são descartados por backpressure e a telemetria/usage somem na UI mesmo com o
  // socket "aberto" — o bug que sumia com stats após horas. Encalhe = link morto.
  const MAX_BUFFERED = 1_000_000;
  let alive = true;
  ws.on('pong', () => { alive = true; });
  const beat = setInterval(() => {
    if (!alive || ws.bufferedAmount > MAX_BUFFERED) { try { ws.terminate(); } catch { /* indo embora */ } return; }
    alive = false;
    try { ws.ping(); } catch { /* indo embora */ }
  }, 30_000);
  beat.unref();
  ws.on('close', () => clearInterval(beat));
  return ws;
}

// Pareia esta máquina com a conta dona do código. Sempre com uma keypair NOVA: o
// relay recusa a mesma pubkey duas vezes na conta, então reusar a de um box
// revogado queimava o código sem volta. A identidade antiga só é trocada quando o
// relay confirma ('paired'). A privada nunca sai.
export function pairAgent(relayUrl: string, code: string, label = boxLabel()): Promise<void> {
  return new Promise((resolve, reject) => {
    const keys = generateIdentityKeys();
    const ws = new WebSocket(`${relayUrl.replace(/\/$/, '')}/agent`);
    let done = false;
    ws.on('open', () => ws.send(JSON.stringify({ t: 'pair', code, publicKey: keys.publicKey, label })));
    ws.on('message', (raw) => {
      let m: { t?: string; agentId?: string } = {};
      try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.t === 'paired' && typeof m.agentId === 'string') {
        saveIdentity({ agentId: m.agentId, privateKeyPem: keys.privateKeyPem, publicKey: keys.publicKey });
        done = true;
        console.log(`[agent] pareado! identidade salva em ${ID_FILE}`);
        ws.close();
        resolve();
      }
    });
    ws.on('close', (closeCode) => {
      if (done) return;
      reject(new Error(closeCode === 4429
        ? 'pareamento recusado: a conta já tem o limite de máquinas. Revogue uma no Deck e gere outro código.'
        : 'pareamento falhou (código inválido/expirado?)'));
    });
    ws.on('error', (e) => { if (!done) reject(e); });
  });
}

// Memória disponível em MB: implementação única em ws/mem-guard.ts (readMemInfo),
// reusada pelo gate de retomada/admissão (D1/D2/D5) pra não haver duas leituras
// de /proc/meminfo divergindo entre si.
function availableMemMb(): number {
  return readMemInfo().availMb;
}

// Health check de RECURSO da VPS do fellow. O agente roda `claude -p` local: um run
// desgovernado pode estourar a RAM/CPU e TRAVAR a box (foi o medo do Samuel). A cada
// 60s, se o load passar de 4x os cores OU a memória cair abaixo de 120MB, mata os
// runs em andamento (killAllRuns) pra liberar a box ANTES do OOM-killer agir. O
// socket fica vivo; só os runs caem. unref() pra não segurar o processo.
export function startHealthGuard(): void {
  const cores = cpus().length || 1;
  const timer = setInterval(() => {
    const load1 = loadavg()[0];
    const memMb = availableMemMb();
    if (load1 > cores * 4 || memMb < 120) {
      console.error(`[agent] health: pressão (load1=${load1.toFixed(2)} mem=${memMb}MB) — matando runs pra não travar a VPS`);
      // Avisa antes de matar: sem isto o turno morria e a UI mostrava um turno
      // concluído vazio (o mesmo "chat parou sozinho" que este lote está fechando).
      for (const sessionKey of threads.keys()) {
        broadcast({ t: 'error', sessionKey, message: 'A VPS ficou sob pressão e este turno foi interrompido pra não travar a máquina. Mande de novo.' });
      }
      killAllRuns();
    }
  }, 60_000);
  timer.unref();
}

export function runAgent(relayUrl: string): void {
  const id = loadIdentity();
  if (!id?.agentId) {
    console.error('[agent] não pareado. Gere um código no Deck e rode o instalador:\n  curl -fsSL https://raw.githubusercontent.com/SamuelStefano/cockpit/main/scripts/agent-setup.sh | DECK_PAIR_CODE=CÓDIGO bash\n  (no Windows, copie o comando em Adicionar à Fleet)');
    process.exit(1);
  }
  if (!E2E_REQUIRED) console.error('[agent] DECK_E2E=off: serving PLAINTEXT relay frames — whoever controls the relay controls this box');
  const diag = captureErrors(realFs, agentDir());
  startHealthGuard();
  void loadManagedEnv(); // tokens gerenciados (#162) p/ o spawn herdar
  // Loops periódicos (telemetria/usage/modelos) que o modo listen roda no attachWs.
  // No dial não há WebSocketServer, então a "presença de cliente" é o socket ativo
  // pro relay (activeWs). broadcast já sai por ele via setClientSource. Sem isto a
  // UI nunca recebe stats/plan-usage atualizados (barra de usage e telemetria
  // travadas em "carregando") nem as versões concretas dos modelos.
  const hasClients = () => activeWs !== null && (E2E_REQUIRED ? (hub?.hasFullPeers() ?? false) : browsersPresent);
  // Peeks live on the session list, so the watcher must keep pushing for them alone.
  const hasPeers = () => activeWs !== null && (E2E_REQUIRED ? (hub?.peers.size ?? 0) > 0 : browsersPresent);
  startStatsLoop(hasClients);
  // Without this, this process never learns about a turn started on the
  // OTHER Deck backend (server/index.ts, the one deckctl talks to) — the
  // browser's kanban would keep showing a deckctl-started session as
  // stopped/Done, and this process's own 'send' guard would have nothing to
  // check before spawning a second `--resume` on it (server/canvas/cv-liveness.ts).
  // Display only (the 'send' guard reads fresh): the relay socket stays a canvas
  // client after the last tab closes, so it also needs a browser present, or the
  // 5s /proc + JSONL scan ran for as long as the agent was paired.
  startCvLivenessLoop(canvasLoopGate(hasClients, hasCanvasClients), emitCanvasMsg);
  startLiveElsewhereLoop(hasClients, broadcast);
  startPlanUsageLoop(hasClients, () => threads.size > 0);
  startGrokUsageLoop(hasClients, () => threads.size > 0);
  startModelsLoop(hasClients);
  startHealthLoop(hasClients, broadcast);
  startAuthKeepAlive();
  startSessionsWatch(hasPeers);
  startPointsWatch(hasClients);
  startDflPointsWatch();
  startDflDraftsWatch();
  // Só o agente liga (mesma trava de startParkedDrainer): o loop para/reenfileira
  // turno, e dois processos fariam a mesma escrita compartilhada em corrida.
  startAutoPauseLoop(); // canvas: para o turno mais pesado de uma área com orçamento estourado (opt-in por área)
  // Drainer da fila ESTACIONADA (overnight/quota-out): SÓ o agente liga (a trava
  // drainerEnabled em runs.ts evita dreno dobrado com o index/loopback). Roda
  // sem depender de browser aberto — é justamente o ponto: enfileirar à noite e
  // acordar com tudo drenado quando a quota voltou.
  recoverPending(); // in-turn messages a dead process left on disk
  startParkedDrainer();
  startAutoRotate();
  startVillageRound();
  startVillageAlerts();
  startTeamMessaging();
  // Reaper no agente também: um item drenado que trava mudo ("garimpando" eterno)
  // deixaria a sessão ocupada pra sempre e travaria o resto da fila overnight. No
  // modo listen isto roda no attachWs; no dial (agente) não rodava — sem ele o
  // dreno automático não é robusto sem ninguém olhando.
  startRunReaper();
  // Retomada dos turnos que o restart matou. Depois do startParkedDrainer (a flag
  // drainerEnabled precisa estar ligada pra o turno retomado se re-registrar) e
  // adiada um pouco: o relay ainda não conectou aqui, então o aviso de retomada se
  // perderia — o cliente só recebe broadcast com o socket de pé.
  const orphans = takeOrphanRuns();
  setTimeout(() => resumeOrphanRuns(orphans), 15_000).unref();
  // Backstop relay-agnóstico: se o relay não emitir 'browsers-present' (versão
  // antiga), a reemissão instantânea não dispara — rebroadcasta mcp-servers/slash
  // periodicamente pra o seletor de MCP nunca ficar vazio num browser tardio.
  void refreshClaudeAiConnectors(fetch, true).then((changed) => {
    if (changed) broadcast({ t: 'mcp-servers', servers: Object.keys(mcpServerDefsSync()) });
  });
  const bootstrapTimer = setInterval(() => {
    if (!hasClients()) return;
    void refreshClaudeAiConnectors().then((changed) => {
      if (changed) broadcast({ t: 'mcp-servers', servers: Object.keys(mcpServerDefsSync()) });
    });
    broadcast({ t: 'mcp-servers', servers: Object.keys(mcpServerDefsSync()) });
    const slash = getSlashCommands();
    if (slash.length) broadcast({ t: 'slash-commands', items: slash });
  }, 60_000);
  bootstrapTimer.unref();
  // A pause from the CLI (pc-heavy, the heavy switch file) reaches the relay too.
  setInterval(() => { try { reportPower(currentPowerReport(), true); } catch { /* next tick */ } }, POWER_REPORT_MS).unref();
  const boot = bootConfirmer(realFs, agentDir(), Date.now(), Date.now);
  setTimeout(boot.check, CONFIRM_UPTIME_MS + 1000).unref();
  let attempt = 0;
  const loop = () => {
    if (E2E_REQUIRED && !agentKeys) {
      loadE2eKeys()
        .then((k) => { agentKeys = k; loop(); })
        .catch((e) => { console.error('[agent] e2e: identity key unusable:', e); process.exit(1); });
      return;
    }
    connect(
      relayUrl, id,
      () => { /* TCP-open não zera o backoff: auth pode falhar logo após (4401) */ },
      (code, reason) => {
        // 4409 (old relays: another box held the slot) and a revoked/unknown agent
        // wait long and don't count as a backoff step.
        const wait = redialWaitMs(code, reason, attempt++);
        if (wait === UNKNOWN_AGENT_WAIT_MS) console.error('[agent] o relay não reconhece esta máquina (revogada?). Pareie de novo com um código novo do Deck.');
        relayLog('relay_reconnect_scheduled', { delayMs: wait, attempt });
        console.error(`[agent] desconectado; reconectando em ${Math.round(wait / 1000)}s`);
        setTimeout(loop, wait);
      },
      () => { attempt = 0; boot.connected(); },                        // reset SÓ após auth ok (agent-ready) — evita martelar relay+DB numa rejeição
    );
  };
  loop();
  ensureBundledSkills(CONFIG.skillsDir);
  startSelfUpdate({ cwd: process.cwd(), busy: () => threads.size > 0, restart: restartForUpdate });
  startCliAutoUpdate({ busy: () => threads.size > 0 });
  startNodeUpgrade({ cwd: process.cwd(), busy: () => threads.size > 0, restart: restartForUpdate });
  installCleanExit(process, gracefulShutdown);
  installCrashBackstop(process, gracefulShutdown, (err) => {
    diag.flush();
    writePending(realFs, agentDir(), 'crash', String((err as Error)?.stack ?? err).split('\n').slice(0, 15));
  });
}

// What went wrong on the previous run (crash, unclean exit, rolled-back update)
// goes to the relay once, right after auth; the relay files it for the admin.
function sendPendingDiag(ws: WebSocket): void {
  const p = takePending(realFs, agentDir());
  if (!p) return;
  let version: string | undefined;
  try { version = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 5_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a checkout */ }
  try { ws.send(diagFrame(p, version)); relayLog('diag_report_sent', { kind: p.kind }); } catch { /* next boot has no copy; the relay log has the event */ }
}

// Planned restart (self-update, Node upgrade): tell the open tabs first so they show
// a neutral notice instead of "backend unreachable", and give the frame time to leave.
export function restartForUpdate(): void {
  broadcast({ t: 'agent-restarting', reason: 'update' });
  setTimeout(() => gracefulShutdown(0), 1000);
}

// SIGHUP is a closed terminal (on Windows, a closed console window). Without a
// handler the process dies with the running marker on disk and the next boot files
// an unclean-exit report. SIGBREAK (Ctrl+Break) exists only on Windows.
export function installCleanExit(proc: NodeJS.EventEmitter, shutdown: (code: number) => void, platform: NodeJS.Platform = process.platform): void {
  const signals = ['SIGTERM', 'SIGINT', 'SIGHUP', ...(platform === 'win32' ? ['SIGBREAK'] : [])];
  for (const signal of signals) proc.on(signal, () => shutdown(0));
}

// Same backstop index.ts has. Without it an unexpected throw in the agent made
// Node exit on its default path: no killAllRuns, the detached `claude` children
// kept running as orphans, and 15s after run-agent.sh restarted us
// resumeOrphanRuns started a second `--resume` on the same sessions.
export function installCrashBackstop(proc: NodeJS.EventEmitter, shutdown: (code: number) => void, onCrash: (err: unknown) => void = () => {}): void {
  const crash = (label: string, err: unknown) => {
    console.error(`[agent] ${label}`, err);
    try { onCrash(err); } catch { /* the shutdown must still run */ }
    shutdown(1);
  };
  proc.on('uncaughtException', (err) => crash('uncaughtException', err));
  proc.on('unhandledRejection', (reason) => crash('unhandledRejection', reason));
}

// SIGTERM/SIGINT matam o processo inteiro (deploy, doctor, restart manual) — mas
// threads ativas de QUALQUER sessão conectada (não só a que pediu o restart)
// morrem juntas. handle.kill() é fire-and-forget: o child.on('close') que dispara
// o 'done' do turno só roda num ciclo futuro do event loop, e process.exit(0)
// logo em seguida não dá esse ciclo — o cliente nunca recebe o 'done'/'error',
// fica com a bolha "pensando" pra sempre e não sabe que a run morreu (turno mudo).
// Fix: avisa cada sessão com turno ativo ANTES de matar, e só sai depois de dar
// tempo do frame de WS realmente sair pela rede.
let shuttingDown = false;
function gracefulShutdown(code = 0): void {
  // A second signal or a throw during the 300ms grace must not re-run this.
  if (shuttingDown) return;
  shuttingDown = true;
  freezePending();
  for (const sessionKey of threads.keys()) {
    broadcast({ t: 'error', sessionKey, message: 'Agente reiniciado — retomando este turno assim que ele voltar.' });
  }
  // preserveLive: mantém os turnos no live-runs.json pra o boot retomá-los. Sem isto
  // o onClose que chega dentro dos 300ms apaga o registro e o turno morre de vez.
  killAllRuns({ preserveLive: true });
  noteCleanExit(realFs, agentDir());
  setTimeout(() => process.exit(code), 300);
}

// Prints a one-time code for enrolling a browser. Shown only on this box's own
// terminal: that is what makes the code a channel the relay never sees.
async function enrollDeviceCli(): Promise<void> {
  const id = loadIdentity();
  if (!id?.privateKeyPem) { console.error('[agent] not paired yet'); process.exit(1); }
  const keys = await loadE2eKeys();
  const { code, expiresAt } = await createEnrollCode(keys.pub);
  console.log(`\nEnrollment code (single use, expires ${new Date(expiresAt).toLocaleTimeString()}):\n\n  ${code}\n\nType it in the Deck on the device you want to trust. Never paste it in a chat.\n`);
  process.exit(0);
}

// The browser that showed the setup command put its device code in the
// environment (never argv, which `ps` shows): it may enroll itself once.
export function preauthFromEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const code = env.DECK_DEVICE_CODE;
  if (!code) return false;
  try {
    storePreauth(code);
    console.log('[agent] o navegador que gerou o comando fica autorizado por 10 min: abra o Deck nele.');
    return true;
  } catch {
    console.error('[agent] DECK_DEVICE_CODE inválido; cadastre o navegador com --enroll-device.');
    return false;
  }
}

// Execução direta: `tsx server/agent.ts [--pair=CÓDIGO | --pair]` (relay via
// DECK_RELAY_URL). Com `--pair` sem valor, o código vem de DECK_PAIR_CODE — argv é
// legível por qualquer usuário local no `ps`. Só o flag explícito ativa o pairing:
// um DECK_PAIR_CODE esquecido no ambiente não pode transformar o boot do agente
// em re-pareamento.
// Device management works on the local trust list only and never needs the relay.
export function main(): void {
  const url = process.env.DECK_RELAY_URL ?? '';
  const pairArg = process.argv.find((a) => a === '--pair' || a.startsWith('--pair='));
  const revokeArg = process.argv.find((a) => a.startsWith('--revoke-device='));
  const gitCred = process.argv.indexOf('--git-credential');
  if (gitCred >= 0) {
    void import('./github-app').then((m) => m.gitCredentialCli(process.argv[gitCred + 1]));
    return;
  }
  const local = process.argv.includes('--enroll-device') || process.argv.includes('--devices') || !!revokeArg;
  if (!url && !local) { console.error('[agent] defina DECK_RELAY_URL'); process.exit(1); }
  if (process.argv.includes('--enroll-device')) {
    void enrollDeviceCli();
  } else if (process.argv.includes('--devices')) {
    for (const d of listDevices()) console.log(`${d.pub}  ${d.label}  added ${d.addedAt}${d.lastSeen ? `  seen ${d.lastSeen}` : ''}`);
    process.exit(0);
  } else if (revokeArg) {
    const prefix = revokeArg.slice('--revoke-device='.length);
    const hit = listDevices().filter((d) => prefix.length >= 6 && d.pub.startsWith(prefix));
    if (hit.length !== 1) { console.error(`[agent] ${hit.length} devices match "${prefix}" (need exactly 1, prefix >= 6 chars)`); process.exit(1); }
    revokeDevice(hit[0].pub);
    console.log(`[agent] revoked ${hit[0].label}. A running agent drops it on its next handshake.`);
    process.exit(0);
  } else if (pairArg) {
    const code = pairArg === '--pair' ? (process.env.DECK_PAIR_CODE ?? '') : pairArg.slice('--pair='.length);
    if (!code) { console.error('[agent] --pair sem código: passe --pair=CÓDIGO ou defina DECK_PAIR_CODE'); process.exit(1); }
    pairAgent(url, code)
      .then(() => { preauthFromEnv(); process.exit(0); })
      .catch((e) => { console.error('[agent]', e.message ?? e); process.exit(1); });
  } else {
    runAgent(url);
  }
}
