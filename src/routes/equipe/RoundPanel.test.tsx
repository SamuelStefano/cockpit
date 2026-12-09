// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RoundPanel } from './RoundPanel';
import type { VillageRoundApi } from '../../cockpit/useVillageRound';

afterEach(cleanup);

const view = { enabled: false, dailyCap: 6, paused: false, claimed: [], events: [] };
const api = (over: Partial<VillageRoundApi> = {}): VillageRoundApi => ({ view, plan: null, onGet: vi.fn(), onDry: vi.fn(), onConfig: vi.fn(), ...over });

describe('RoundPanel', () => {
  it('asks for config and preview on open, and hides enabling until the preview arrives', () => {
    const a = api();
    render(<RoundPanel api={a} onClose={() => {}} />);
    expect(a.onGet).toHaveBeenCalled();
    expect(a.onDry).toHaveBeenCalled();
    expect(screen.queryByText('Ligar rodada')).toBeNull();
    expect(screen.getByText('Veja a prévia antes de ligar.')).toBeTruthy();
  });

  it('enables only after one confirmation with the chosen cap', () => {
    const a = api({ plan: { claims: [{ botId: 'ada', taskId: 't1' }], releases: [], blocked: 'disabled' } });
    render(<RoundPanel api={a} onClose={() => {}} />);
    expect(screen.getByText('ada')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Limite diário'), { target: { value: '3' } });
    fireEvent.click(screen.getByText('Ligar rodada'));
    expect(a.onConfig).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Confirmar'));
    expect(a.onConfig).toHaveBeenCalledWith({ enabled: true, dailyCap: 3 });
  });

  it('turns off without preview', () => {
    const a = api({ view: { ...view, enabled: true } });
    render(<RoundPanel api={a} onClose={() => {}} />);
    fireEvent.click(screen.getByText('Desligar rodada'));
    expect(a.onConfig).toHaveBeenCalledWith({ enabled: false });
  });
});
