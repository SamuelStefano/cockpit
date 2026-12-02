import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { WebSocket } from 'ws';

const sent = vi.hoisted(() => ({ fn: vi.fn() }));
const fsApi = vi.hoisted(() => ({
  listDeliverables: vi.fn(async () => []),
  readDeliverable: vi.fn(async () => ({ path: 'a.md', mime: 'text/markdown', size: 0, mtime: 1, dataB64: '' })),
}));
vi.mock('./broadcast', () => ({ send: sent.fn }));
vi.mock('../deliverables', () => fsApi);

import { authorize } from './authz';
import { sendDeliverable, sendDeliverables } from './deliverables-frames';

const ws = {} as WebSocket;
beforeEach(() => vi.clearAllMocks());

describe('deliverables frames are admin only', () => {
  it('authz refuses non-admins, also with root/ownTerminal flags', () => {
    for (const t of ['deliverables-get', 'deliverable-get'] as const) {
      expect(authorize('admin', t)).toBe(true);
      expect(authorize('student', t)).toBe(false);
      expect(authorize('student', t, true, true)).toBe(false);
      expect(authorize('guest' as never, t)).toBe(false);
      expect(authorize('relay' as never, t)).toBe(false);
    }
  });

  it('handlers never touch the disk without the admin role', async () => {
    for (const role of ['student', undefined, 'guest' as never] as const) {
      await sendDeliverables(ws, role);
      await sendDeliverable(ws, 'a.md', role);
    }
    expect(fsApi.listDeliverables).not.toHaveBeenCalled();
    expect(fsApi.readDeliverable).not.toHaveBeenCalled();
    expect(sent.fn).toHaveBeenCalledWith(ws, { t: 'deliverable', path: 'a.md', error: 'sem permissão' });
  });

  it('admin is served', async () => {
    await sendDeliverables(ws, 'admin');
    await sendDeliverable(ws, 'a.md', 'admin');
    expect(sent.fn).toHaveBeenCalledWith(ws, { t: 'deliverables', items: [] });
    expect(sent.fn).toHaveBeenCalledWith(ws, { t: 'deliverable', path: 'a.md', mime: 'text/markdown', size: 0, mtime: 1, dataB64: '' });
  });
});
