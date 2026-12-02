import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default defineConfig({
  root,
  configFile: false,
  plugins: [
    react(),
    {
      name: 'fake-monitor-hook',
      enforce: 'pre',
      resolveId(id, importer) {
        if (id.endsWith('/useBotMonitor') && importer?.includes('BotMonitorModal')) return path.join(root, 'scripts/shots/monitor-modal-hook.ts');
        return null;
      },
    },
  ],
  css: { postcss: root },
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
} as never);
