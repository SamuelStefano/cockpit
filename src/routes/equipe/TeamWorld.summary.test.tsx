// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TeamWorld } from './TeamWorld';

const dismiss = vi.fn();

vi.mock('../../components/primitives/useCoarse', () => ({ useCoarse: () => true }));
vi.mock('./world/useRonda', () => ({
  useRonda: () => ({
    view: { status: 'live', rows: [] }, count: 0, open: true, setOpen: () => {}, close: () => {}, markDone: () => {}, dismiss,
    summary: { resolved: 1, added: 0, finished: 0, lines: ['1 resolvido'] },
  }),
}));

const noop = () => {};

describe('Enquanto você dormia on a coarse pointer', () => {
  afterEach(cleanup);

  it('shows the summary above the card list and dismisses it', () => {
    render(<TeamWorld state={null} connected onRefresh={noop} bots={[]} meetings={[]} onMeetingsGet={noop} onMeetingStart={noop} />);
    expect(screen.getByRole('region', { name: 'Enquanto você dormia' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dispensar resumo' }));
    expect(dismiss).toHaveBeenCalled();
  });
});
