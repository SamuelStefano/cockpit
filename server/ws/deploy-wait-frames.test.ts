import { describe, it, expect, vi } from 'vitest';
import type { WebSocket } from 'ws';
import { authorize } from './authz';
import { sendDeployWait } from './deploy-wait-frames';

vi.mock('../deploy-wait', () => ({ readDeployWait: async () => null }));

const socket = () => ({ readyState: 1, OPEN: 1, send: vi.fn() });

describe('deploy wait frame', () => {
  it('is refused to a student and to a missing role', async () => {
    expect(authorize('student', 'deploy-wait-get')).toBe(false);
    const ws = socket();
    await sendDeployWait(ws as unknown as WebSocket, 'student');
    await sendDeployWait(ws as unknown as WebSocket);
    expect(ws.send).not.toHaveBeenCalled();
  });

  it('answers an admin', async () => {
    const ws = socket();
    await sendDeployWait(ws as unknown as WebSocket, 'admin');
    expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({ t: 'deploy-wait', wait: null });
  });
});
