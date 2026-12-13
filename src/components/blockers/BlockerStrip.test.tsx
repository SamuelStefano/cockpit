// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BlockersApi } from '../../cockpit/useBlockers';
import { requestBlockersOpen } from '../../lib/blocker-open';
import { BlockerStrip } from './BlockerStrip';

afterEach(cleanup);

const base: BlockersApi = { items: [], visible: true, unavailable: false, push: 'off', onEnablePush: vi.fn(), onRetry: vi.fn() };
const items = [
  { id: 'aaaaaaaaaaaa', owner: 'Ada', text: 'older ask', at: Date.now() - 3_600_000 },
  { id: 'bbbbbbbbbbbb', owner: 'Iris', text: 'newest ask', at: Date.now() },
];

describe('BlockerStrip', () => {
  it('renders nothing with no blockers, or for who may not read them', () => {
    expect(render(<BlockerStrip {...base} />).container.innerHTML).toBe('');
    expect(render(<BlockerStrip {...base} items={items} visible={false} />).container.innerHTML).toBe('');
  });

  it('shows a load error instead of looking empty', () => {
    render(<BlockerStrip {...base} unavailable />);
    expect(screen.getByRole('alert').textContent).toContain('Não deu pra carregar');
    fireEvent.click(screen.getByText('Tentar de novo'));
    expect(base.onRetry).toHaveBeenCalled();
  });

  it('collapses to count plus newest and expands to who, since when and what', () => {
    render(<BlockerStrip {...base} items={items} />);
    const toggle = screen.getByRole('button', { expanded: false });
    expect(toggle.textContent).toContain('Precisa de você · 2');
    expect(toggle.textContent).toContain('Iris: newest ask');
    expect(screen.queryByText('older ask')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText('older ask')).toBeTruthy();
    expect(screen.getByText('Ada · há 1h00')).toBeTruthy();
    fireEvent.click(screen.getByText('Ativar avisos neste aparelho'));
    expect(base.onEnablePush).toHaveBeenCalled();
    expect(screen.getByText(/uma máquina por vez/)).toBeTruthy();
  });

  it('opens expanded after a notification tap', () => {
    requestBlockersOpen();
    render(<BlockerStrip {...base} items={items} />);
    expect(screen.getByRole('button', { expanded: true })).toBeTruthy();
  });

  it('shows a held message with deliver and discard', () => {
    const held = { items: [{ id: 'mheld0001', from: 'Ada', to: 'Iris', text: 'retida', ts: Date.now() }], onDeliver: vi.fn(), onDiscard: vi.fn() };
    render(<BlockerStrip {...base} held={held} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByText('Entregar'));
    fireEvent.click(screen.getByText('Descartar'));
    expect(held.onDeliver).toHaveBeenCalledWith('mheld0001', undefined);
    expect(held.onDiscard).toHaveBeenCalledWith('mheld0001');
  });

  const openHeld = (extra: object) => {
    const held = { items: [{ id: 'mheld0001', from: 'Ada', to: 'Iris', text: 'retida', ts: Date.now(), ...extra }], onDeliver: vi.fn(), onDiscard: vi.fn() };
    render(<BlockerStrip {...base} held={held} />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    return held;
  };

  it('asks before delivering a text with a masked secret', () => {
    const held = openHeld({ masked: true });
    fireEvent.click(screen.getByText('Entregar'));
    expect(held.onDeliver).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('sem máscara');
    fireEvent.click(screen.getByText('Entregar o original'));
    expect(held.onDeliver).toHaveBeenCalledWith('mheld0001', true);
  });

  it('shows the delivery failure and offers a retry', () => {
    openHeld({ failure: 'fila cheia' });
    expect(screen.getByRole('alert').textContent).toContain('fila cheia');
    expect(screen.getByText('Tentar de novo')).toBeTruthy();
  });
});
