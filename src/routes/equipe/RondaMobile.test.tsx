// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RondaRow } from './world/ronda-view';
import { RondaMobile } from './RondaMobile';

const rows: RondaRow[] = [
  { item: { kind: 'task', key: 't:t1', taskId: 't1', since: 0 }, title: 'Fazer X', detail: 'sem dono', age: 'há 2 d', action: 'assign' },
  { item: { kind: 'pause', key: 'pause', by: 'admin', since: 3 }, title: 'Equipe pausada', detail: '', age: 'agora', action: 'resume' },
];
const actions = { bots: [{ id: 'b', name: 'Ada' }], questions: [], onResume: vi.fn(), onAssign: vi.fn() };

describe('RondaMobile', () => {
  afterEach(cleanup);

  it('highlights and scrolls to the deep-linked item', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<RondaMobile view={{ status: 'live', rows }} count={2} actions={actions} onDone={vi.fn()} focusKey="pause" />);
    const hl = document.querySelectorAll('[data-highlighted="1"]');
    expect(hl.length).toBe(1);
    expect((hl[0] as HTMLElement).dataset.rondaKey).toBe('pause');
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Retomar')).toBeTruthy();
  });

  it('shows the empty state', () => {
    render(<RondaMobile view={{ status: 'live', rows: [] }} count={0} actions={actions} onDone={vi.fn()} />);
    expect(screen.getByText('Nada esperando você')).toBeTruthy();
  });

  it('gives action buttons a 44px target on touch', () => {
    render(<RondaMobile view={{ status: 'live', rows }} count={2} actions={actions} onDone={vi.fn()} />);
    for (const name of ['Retomar', 'Atribuir']) expect(screen.getByRole('button', { name }).className).toContain('pointer-coarse:min-h-11');
  });
});
