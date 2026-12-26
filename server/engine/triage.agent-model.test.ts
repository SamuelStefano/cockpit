import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const spawned: string[][] = [];

vi.mock('node:child_process', async (load) => ({
  ...(await load<typeof import('node:child_process')>()),
  spawn: (_bin: string, args: string[]) => {
    spawned.push(args);
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), pid: undefined, kill: () => true });
    queueMicrotask(() => child.emit('close', 0));
    return child;
  },
}));

const { agentBuilderTurn, meetingTurn } = await import('./triage');

const lastModel = () => {
  const args = spawned[spawned.length - 1]!;
  return args[args.lastIndexOf('--model') + 1];
};

describe('agent turns pick the model', () => {
  it('runs the agent builder on Opus 5.6', async () => {
    await agentBuilderTurn('system', 'prompt');
    expect(lastModel()).toBe('claude-opus-5-6');
  });

  it('runs a meeting bot without a model on Opus 5.6', async () => {
    await meetingTurn('system', 'prompt', undefined);
    expect(lastModel()).toBe('claude-opus-5-6');
  });

  it('keeps the model the bot has', async () => {
    await meetingTurn('system', 'prompt', 'opus');
    expect(lastModel()).toBe('opus');
  });
});
