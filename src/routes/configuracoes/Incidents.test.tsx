// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen } from '@testing-library/react';
import { Incidents } from './Incidents';

afterEach(cleanup);

describe('Incidents', () => {
  it('asks on mount and shows label, action, counts and the data start', () => {
    const onGet = vi.fn();
    const at = '2026-12-13T12:00:00.000Z';
    render(<Incidents onGet={onGet} summary={{ since: at, groups: [{ kind: 'ctx-hard', count24h: 2, count7d: 5, sessions7d: 3, lastAt: at }] }} />);
    expect(onGet).toHaveBeenCalled();
    expect(screen.getByText('Sessão grande demais')).toBeTruthy();
    expect(screen.getByText(/24h: 2 · 7 dias: 5 · sessões \(7 dias\): 3/)).toBeTruthy();
    expect(screen.getByText(/Dados desde/)).toBeTruthy();
  });

  it('warns only when the triager has no key', () => {
    render(<Incidents onGet={() => {}} summary={{ since: null, groups: [], triagerKey: false }} />);
    expect(screen.getByText('triador sem chave')).toBeTruthy();
    cleanup();
    render(<Incidents onGet={() => {}} summary={{ since: null, groups: [], triagerKey: true }} />);
    expect(screen.queryByText('triador sem chave')).toBeNull();
  });

  it('covers unknown kinds and read failures', () => {
    const at = '2026-12-13T12:00:00.000Z';
    render(<Incidents onGet={() => {}} summary={{ since: at, groups: [{ kind: 'toString', count24h: 0, count7d: 0, sessions7d: 0, lastAt: at }] }} />);
    expect(screen.getByText('Outro (toString)')).toBeTruthy();
    cleanup();
    render(<Incidents onGet={() => {}} summary={{ since: null, groups: [], error: true }} />);
    expect(screen.getByText(/Não consegui ler/)).toBeTruthy();
  });
});
