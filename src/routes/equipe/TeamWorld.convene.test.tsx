// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RondaActions } from './RondaRowCard';
import { TeamWorld } from './TeamWorld';

const done = vi.fn();
const close = vi.fn();

vi.mock('./world/useRonda', () => ({
  useRonda: () => ({ view: { status: 'live', rows: [] }, count: 0, open: true, setOpen: () => {}, close, markDone: () => {}, dismiss: () => {}, summary: null }),
}));

vi.mock('../../components/primitives/useCoarse', () => ({ useCoarse: () => true }));
vi.mock('./RondaMobile', () => ({
  RondaMobile: ({ actions }: { actions: RondaActions }) => (actions.onConvene
    ? <button type="button" onClick={() => actions.onConvene?.({ participants: ['a', 'b'], question: 'Como destravar?' }, done)}>Convocar reunião</button>
    : null),
}));

const noop = () => {};
const bots = ['a', 'b'].map((id) => ({ id, name: id })) as never;
const ronda = { questions: [] } as never;
const world = (isAdmin: boolean, onMeetingStart = noop) => (
  <TeamWorld state={null} connected onRefresh={noop} bots={bots} meetings={[]} onMeetingsGet={noop} onMeetingStart={onMeetingStart} ronda={ronda} isAdmin={isAdmin} />
);

describe('convening from a Ronda item', () => {
  afterEach(() => { cleanup(); done.mockClear(); close.mockClear(); });

  it('offers nothing to a non-admin', () => {
    render(world(false));
    expect(screen.queryByRole('button', { name: 'Convocar reunião' })).toBeNull();
  });

  it('closes the ronda on convene so what was seen is saved', () => {
    render(world(true));
    fireEvent.click(screen.getByRole('button', { name: 'Convocar reunião' }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('keeps the item when the meeting is cancelled', () => {
    render(world(true));
    fireEvent.click(screen.getByRole('button', { name: 'Convocar reunião' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(done).not.toHaveBeenCalled();
  });

  it('marks the item done only once the meeting starts', () => {
    const onStart = vi.fn();
    render(world(true, onStart));
    fireEvent.click(screen.getByRole('button', { name: 'Convocar reunião' }));
    expect(done).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Convocar$|Iniciar|Começar/ }));
    expect(onStart).toHaveBeenCalled();
    expect(done).toHaveBeenCalledTimes(1);
  });
});
