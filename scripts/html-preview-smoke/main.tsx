import { createRoot } from 'react-dom/client';
import '../../src/index.css';
import { ChatWithFilePanel } from '../../src/components/chat/file-panel/ChatWithFilePanel';
import { Markdown } from '../../src/components/primitives';
import { sessionFileKey, type SessionFileData } from '../../src/cockpit/useSessionFiles';

// Synthetic files injected by run.mjs; no backend involved.
const files = (window as unknown as { __files: Record<string, { text: string; truncated?: boolean }> }).__files;
const data: Record<string, SessionFileData> = Object.fromEntries(Object.entries(files).map(([name, f]) => [
  sessionFileKey('s1', `out/${name}`),
  { status: 'ok', mime: 'text/plain', size: f.text.length, url: '', ...f } as SessionFileData,
]));

createRoot(document.getElementById('root')!).render(
  <div className="h-dvh bg-neutral-950 text-neutral-200">
    <ChatWithFilePanel sessionId="s1" files={{ data, get: () => {} }} isMobile={window.innerWidth < 768}>
      <div className="h-full overflow-auto p-4">
        {Object.keys(files).map((name) => <Markdown key={name} md={`[${name}](out/${name})`} />)}
      </div>
    </ChatWithFilePanel>
  </div>,
);
