import { createServer } from 'node:http';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { attachWs, killAllRuns, runStats } from './ws';
import { threads } from './ws/threads';
// Side effect only: registers the canvas "card → review" listener on
// onTurnClosed (server/canvas/turn-hooks.ts) at import time.
import './canvas/card-review';
import './sessions/turn-outcome';
import { broadcast } from './ws/broadcast';
import { makeStatic } from './static';
import { buildManifest } from './build-id';
import { sweepAttachments } from './attachments';
import { checkpointWal, sweepUsage } from './db';
import { sweepMcpConfigs } from './engine/claude';
import { sweepDrops } from './drop';
import { loadManagedEnv, mcpServerDefsSync } from './admin-ops';
import { refreshClaudeAiConnectors } from './mcp/claudeai-connectors';
import { handleMcpRequest, isMcpPath } from './mcp/serve';
import { CONFIG } from './config';
import { ensureBundledSkills } from './bundled-skills';
import { failInterruptedMeetings } from './team-meetings';
import { recoverHeavyJobs } from './heavy-jobs';
import { freezePending } from './ws/pending';
import { recoverPending } from './ws/pending-recover';
import { liveHeavyDeps } from './ws/heavy-frames';
import { visibleMeeting } from '../shared/team-meeting';
import { sandboxUpstream, proxySandbox } from './sandbox-proxy';

const distDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

async function main() {
  await mkdir(CONFIG.workdir, { recursive: true }); // cwd isolado (DR-004 #4)
  await loadManagedEnv(); // tokens gerenciados (#162) p/ o spawn herdar

  const serveStatic = makeStatic(distDir);

  const server = createServer((req, res) => {
    const sandbox = sandboxUpstream(req.headers.host);
    if (sandbox) { proxySandbox(sandbox, req, res); return; }
    // Liveness: o supervisor (run-backend.sh) faz poll disto pra detectar backend
    // pendurado-mas-vivo — se isto responde, o event loop não travou de vez.
    // Path only: with a query string these fell through to the SPA's index.html.
    const path = (req.url ?? '').split('?')[0];
    if (path === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      // sandboxProxy: o painel de preview só aponta o iframe pra `<slug>.localhost`
      // se o backend em execução souber proxiar. Num backend velho esse host cai no
      // estático e o iframe carregaria o próprio Deck dentro do chat.
      res.end(JSON.stringify({ ok: true, sandboxProxy: true, ...runStats() }));
      return;
    }
    // Manifesto do bundle servido agora: a PWA instalada compara com o entry que
    // ela própria carregou e oferece recarregar quando um deploy troca o hash.
    // Sem auth de propósito — é o mesmo dado que qualquer um que carrega o app já
    // recebe no index.html, e a PWA precisa dele antes de ter sessão.
    if (path === '/api/build' || path === '/build.json') {
      const manifest = buildManifest(distDir);
      res.writeHead(manifest ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(manifest ?? { error: 'sem build' }));
      return;
    }
    // Superfície MCP read-only (contextos/sessões/skills) pra um agente externo.
    // Antes do static: o serveStatic cai no index.html da SPA pra path
    // desconhecido, e o cliente MCP receberia HTML no lugar de JSON-RPC.
    if (isMcpPath(req.url)) {
      handleMcpRequest(req, res).catch(() => { if (!res.headersSent) res.writeHead(500).end(); });
      return;
    }

    serveStatic(req, res).then((served) => {
      if (served) return;
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('cockpit backend ok (rode `npm run build` p/ servir a UI)\n');
    }).catch(() => { res.writeHead(500).end(); });
  });

  attachWs(server);

  // Limpeza de anexos velhos: na subida + a cada 6h (daily driver fica de pé).
  const sweep = () => { sweepAttachments().catch(() => {}); sweepUsage(); checkpointWal(); sweepMcpConfigs(); sweepDrops().catch(() => {}); };
  sweep();
  setInterval(sweep, 6 * 60 * 60 * 1000).unref();

  ensureBundledSkills(CONFIG.skillsDir);

  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log(`cockpit em http://${CONFIG.host}:${CONFIG.port} (ws /ws, permission=${CONFIG.permissionMode})`);
  });

  void failInterruptedMeetings().then((items) => { for (const item of items) broadcast({ t: 'team-meeting', item: visibleMeeting(item) }); }, () => {});

  recoverPending();

  void recoverHeavyJobs(liveHeavyDeps()).catch(() => {});

  void refreshClaudeAiConnectors(fetch, true).then((changed) => {
    if (changed) broadcast({ t: 'mcp-servers', servers: Object.keys(mcpServerDefsSync()) });
  });

  // Encerramento limpo: mata as árvores de run antes de sair, senão os `claude`
  // detached viram zumbis órfãos no restart. SIGTERM já foi enviado ao grupo de
  // forma síncrona em kill(); o pequeno atraso só garante a entrega antes do exit.
  let closing = false;
  const shutdown = (code: number) => {
    if (closing) return;
    closing = true;
    freezePending();
    // Paridade com o gracefulShutdown do agent.ts (PR #390): sem este aviso, um
    // restart local (tsx watch, supervisor, Ctrl-C) matava os turnos em voo SEM
    // nenhum frame pro cliente — o chat "parava do nada" com o spinner eterno.
    for (const sessionKey of threads.keys()) {
      broadcast({ t: 'error', sessionKey, message: 'Servidor reiniciado — turno interrompido. Mande a mensagem de novo.' });
    }
    killAllRuns();
    setTimeout(() => process.exit(code), 300);
  };
  process.once('SIGINT', () => shutdown(0));
  process.once('SIGTERM', () => shutdown(0));

  // Backstop pro throw inesperado que escapa dos try/catch por-caminho (callback
  // de pty, handler de connection, tick de stats). Sem isto o Node morre no
  // default SEM matar a árvore de runs — cada `claude -p` detached vira zumbi
  // queimando token a noite toda. Falha alto e LIMPO: mata os runs, depois sai.
  process.on('uncaughtException', (err) => { console.error('uncaughtException', err); shutdown(1); });
  process.on('unhandledRejection', (reason) => { console.error('unhandledRejection', reason); shutdown(1); });
}

main().catch((e) => { console.error(e); process.exit(1); });
