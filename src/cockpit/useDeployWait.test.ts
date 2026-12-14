// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ServerMsg } from '../../shared/protocol';
import { useDeployWait } from './useDeployWait';

const denial: ServerMsg = { t: 'error', message: 'sem permissão', denied: 'deploy-wait-get' };

function mount() {
  const send = vi.fn(() => true);
  const hook = renderHook(({ box, connected }) => useDeployWait(send, box, connected), {
    initialProps: { box: 'a', connected: true },
  });
  const refuse = () => {
    let claimed = false;
    act(() => { claimed = hook.result.current.onMsg(denial); });
    return claimed;
  };
  const poll = () => { act(() => { hook.result.current.onDeployWaitGet(); }); };
  return { send, hook, refuse, poll };
}

describe('useDeployWait', () => {
  it('claims its own refusal and stops polling', () => {
    const { send, refuse, poll } = mount();
    poll();
    expect(refuse()).toBe(true);
    poll();
    poll();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('leaves other errors to the generic handling', () => {
    const { hook } = mount();
    expect(hook.result.current.onMsg({ t: 'error', message: 'x', denied: 'team-get' })).toBe(false);
    expect(hook.result.current.onMsg({ t: 'error', message: 'x' })).toBe(false);
  });

  it('polls again on another box or a new connection', () => {
    const { send, hook, refuse, poll } = mount();
    refuse();
    hook.rerender({ box: 'b', connected: true });
    poll();
    expect(send).toHaveBeenCalledTimes(1);
    refuse();
    hook.rerender({ box: 'b', connected: false });
    hook.rerender({ box: 'b', connected: true });
    poll();
    expect(send).toHaveBeenCalledTimes(2);
  });
});
