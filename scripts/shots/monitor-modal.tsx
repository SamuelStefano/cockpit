import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import type { TeamBot } from '../../shared/protocol';
import { BotMonitorModal } from '../../src/routes/equipe/world/BotMonitorModal';

const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'open';
const bot = { id: 'a', name: 'Ada Demo', label: 'Ops assistant', instructions: '', mascot: { shape: 'blob', color: '#3fd17f' }, profile: 'full', createdAt: 0, updatedAt: 0 } as TeamBot;
const noop = () => {};

createRoot(document.getElementById('root')!).render(
  <BotMonitorModal bot={bot} state={view === 'nosession' ? 'no-session' : 'working'} following={false} onClose={noop} onTalk={noop} onOpenPc={noop} onFollow={noop} />,
);
if (params.get('think') === '1') requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('details').forEach((d) => { d.open = true; })));
