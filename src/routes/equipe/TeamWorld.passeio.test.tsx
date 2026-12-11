// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TeamWorld } from './TeamWorld';
import { PASSEIO_STORAGE_KEY } from './world/world-passeio';

vi.mock('../../components/primitives/useCoarse', () => ({ useCoarse: () => false }));
vi.mock('./world/world-scene-v2', () => ({
  loadWorldFont: async () => {},
  createWorldV2: (opts: { onReady: () => void }) => {
    queueMicrotask(opts.onReady);
    return new Proxy({}, { get: () => () => undefined });
  },
}));

const noop = () => {};
const mount = async () => {
  render(<TeamWorld state={null} connected={false} onRefresh={noop} bots={[]} meetings={[]} onMeetingsGet={noop} onMeetingStart={noop} />);
  fireEvent.click(screen.getByRole('button', { name: 'Deck' }));
  await screen.findByRole('button', { name: 'Passear com WASD' });
};

describe('TeamWorld car controls', () => {
  beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }); });
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('hides the car button and car hints while passeio is off', async () => {
    await mount();
    expect(screen.queryByRole('button', { name: 'Chamar carro' })).toBeNull();
    expect(screen.queryByText(/C para chamar o seu carro/)).toBeNull();
    expect(screen.queryByText(/carro estacionado/)).toBeNull();
  });

  it('shows them with passeio on', async () => {
    localStorage.setItem(PASSEIO_STORAGE_KEY, '1');
    await mount();
    expect(screen.getByRole('button', { name: 'Chamar carro' })).toBeTruthy();
    expect(screen.getByText(/C para chamar o seu carro/)).toBeTruthy();
  });
});
