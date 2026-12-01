// Dev-only page: the real Agente "Arquivos" tab fed with synthetic data, no login or socket.
//   ?state=empty|error|loading   ?admin=1 (terminal button + admin note)
// The terminal button is a stand-in for the layout's: Agente itself does not render it.
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import type { TeamBot } from '../../shared/protocol';
import { IconButton } from '../../src/components/primitives';
import { Agente, type AgentePageApi } from '../../src/routes/Agente';
import type { BotView } from '../../src/routes/equipe/team-view';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'empty';
const isAdmin = q.get('admin') === '1';
const noop = () => {};

const bot = { id: 'bot-demo', name: 'bot-demo', label: 'Demo', instructions: '', mascot: { shape: 'drop', color: '#22c55e' }, profile: 'full', createdAt: 0, updatedAt: 0 } as TeamBot;
const views: BotView[] = [{ bot, key: 'bot-bot-demo', preview: '', unread: false, state: 'idle' }];

const api = {
  bots: [bot], models: [], teamLoaded: true, crons: [], term: {},
  botFiles: state === 'loading' ? {} : { [bot.id]: [] },
  botFilesErrors: state === 'error' ? { [bot.id]: 'O servidor não respondeu a tempo.' } : {},
  botFileData: {}, botComputers: {},
  onBotFilesGet: noop, onBotFileGet: noop, onCronsGet: noop, onCronSave: noop, onCronDelete: noop, onCronRun: noop,
  onTeamSave: noop, onTeamDelete: noop, onWsSync: noop, onWsLogGet: noop, onBotComputerGet: noop,
} as unknown as AgentePageApi;

createRoot(document.getElementById('root')!).render(
  <>
    <div className="flex h-12 shrink-0 items-center gap-2 bg-[var(--bg-deep)] px-4">
      <span className="text-[14px] font-medium text-neutral-100">bot-demo</span>
      <div className="ml-auto">{isAdmin && <IconButton icon="terminal" size="xs" label="Abrir terminais" side="bottom" onClick={noop} />}</div>
    </div>
    <Agente agentId={bot.id} tab="arquivos" views={views} api={api} connected isAdmin={isAdmin} isMobile={false} onTab={noop} onList={noop} onChat={noop} />
  </>,
);
