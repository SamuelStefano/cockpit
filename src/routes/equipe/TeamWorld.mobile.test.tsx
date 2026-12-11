// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TeamWorld } from './TeamWorld';

vi.mock('../../components/primitives/useCoarse', () => ({ useCoarse: () => true }));

const noop = () => {};

describe('TeamWorld on a coarse pointer', () => {
  afterEach(cleanup);

  it('keeps pause and meetings around the card list and skips only the canvas', () => {
    const onPauseSet = vi.fn();
    render(<TeamWorld state={null} connected={false} onRefresh={noop} bots={[]} meetings={[]} onMeetingsGet={noop} onMeetingStart={noop} onPauseSet={onPauseSet} />);
    expect(document.querySelector('[data-ronda-mobile]')).toBeTruthy();
    expect(document.querySelector('[data-world-version]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pausar vila' }));
    expect(onPauseSet).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Reunião' }));
    expect(screen.getByText('Sala de Reunião')).toBeTruthy();
  });
});
