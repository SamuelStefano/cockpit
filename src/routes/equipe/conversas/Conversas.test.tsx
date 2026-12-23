// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TeamBot } from '../../../../shared/protocol';
import type { TeamMessage } from '../../../../shared/team-messages';
import { Conversas } from './Conversas';
import { useThreadFeed } from './useThreadFeed';

afterEach(cleanup);

const bot = (id: string, name: string) => ({ id, name, mascot: { shape: 'blob', color: '#f97316' } }) as unknown as TeamBot;
const bots = [bot('otto', 'Otto'), bot('arthur', 'Arthur'), bot('iris', 'Íris')];
const msg = (id: string, from: string, to: string, ts: number, text = 'oi', status: TeamMessage['status'] = 'delivered'): TeamMessage => ({ id, from, to, text, ts, status, hop: 1 });
const base = Date.UTC(2026, 11, 18, 15);

describe('useThreadFeed', () => {
  it('asks for the latest messages of every bot when connected, again on reconnect', () => {
    const onGet = vi.fn();
    const { rerender } = renderHook((p: { connected: boolean }) => useThreadFeed({ messages: [], bots, connected: p.connected, onGet }), { initialProps: { connected: false } });
    expect(onGet).not.toHaveBeenCalled();
    rerender({ connected: true });
    expect(onGet).toHaveBeenCalledWith({ limit: 300 });
    rerender({ connected: false });
    rerender({ connected: true });
    expect(onGet).toHaveBeenCalledTimes(2);
  });

  it('filters by bot and regroups when a live message arrives', () => {
    const onGet = vi.fn();
    const { result, rerender } = renderHook((p: { messages: TeamMessage[] }) => useThreadFeed({ messages: p.messages, bots, connected: true, onGet }), { initialProps: { messages: [msg('m1', 'otto', 'arthur', base)] } });
    expect(result.current.threads).toHaveLength(1);
    rerender({ messages: [msg('m1', 'otto', 'arthur', base), msg('m2', 'iris', 'otto', base + 1000)] });
    expect(result.current.threads.map((t) => t.key)).toEqual(['m2', 'm1']);
    act(() => result.current.setBotId('arthur'));
    expect(result.current.threads.map((t) => t.key)).toEqual(['m1']);
    expect(result.current.nameOf('iris')).toBe('Íris');
  });
});

describe('Conversas', () => {
  const long = Array.from({ length: 6 }, (_, i) => `linha ${i}`).join('\n');
  const log = [msg('m1', 'otto', 'arthur', base, long), msg('m2', 'arthur', 'otto', base + 60_000, 'bloqueei', 'blocked')];

  it('renders a thread with sender → receiver, BRT time and status badge', () => {
    render(<Conversas messages={log} bots={bots} connected onGet={vi.fn()} />);
    const card = screen.getByRole('article');
    expect(within(card).getByText('Arthur · Otto')).toBeTruthy();
    expect(within(card).getByText('12:00')).toBeTruthy();
    expect(within(card).getByText('bloqueada')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('ao vivo');
  });

  it('keeps an expanded message open when a new message arrives', () => {
    const { rerender } = render(<Conversas messages={log} bots={bots} connected onGet={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'ver mais' }));
    expect(screen.getByRole('button', { name: 'ver menos' }).getAttribute('aria-expanded')).toBe('true');
    rerender(<Conversas messages={[...log, msg('m3', 'otto', 'arthur', base + 120_000, 'novo')]} bots={bots} connected onGet={vi.fn()} />);
    expect(screen.getByText('novo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ver menos' })).toBeTruthy();
  });

  it('names the sender once per run and says why a message was deferred', () => {
    const run = [msg('a1', 'otto', 'arthur', base, 'um'), { ...msg('a2', 'otto', 'arthur', base + 1000, 'dois'), deferred: true as const }];
    render(<Conversas messages={run} bots={bots} connected onGet={vi.fn()} />);
    const [first, second] = within(screen.getByRole('article')).getAllByRole('listitem');
    expect(within(first).getByText('Otto')).toBeTruthy();
    expect(within(second).queryByText('Otto')).toBeNull();
    expect(within(second).getByText('Otto para Arthur')).toBeTruthy();
    expect(within(second).getByText('adiada')).toBeTruthy();
    expect(second.textContent).toContain('próximo turno livre');
  });

  it('filters by agent through the app menu', () => {
    render(<Conversas messages={[msg('m1', 'otto', 'arthur', base), msg('m2', 'iris', 'otto', base + 1000)]} bots={bots} connected onGet={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por agente: Todos os agentes' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Íris' }));
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('holds the message being read in place when its thread gains older history', () => {
    const tops: Record<string, number> = { m2: -20 };
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = tops[this.dataset.msg ?? ''] ?? (this.dataset.msg ? -200 : 0);
      return { top, bottom: top + 50, left: 0, right: 0, width: 0, height: 50 } as DOMRect;
    });
    const read = [msg('m2', 'otto', 'arthur', base + 1000)];
    const { container, rerender } = render(<Conversas messages={read} bots={bots} connected onGet={vi.fn()} />);
    const box = container.querySelector<HTMLDivElement>('.scroll-thin')!;
    box.scrollTop = 100;
    fireEvent.scroll(box);
    tops.m2 = 60;
    rerender(<Conversas messages={[msg('m1', 'arthur', 'otto', base), ...read]} bots={bots} connected onGet={vi.fn()} />);
    expect(box.scrollTop).toBe(180);
    rect.mockRestore();
  });

  it('searches the text and shows an empty state when nothing matches', () => {
    render(<Conversas messages={log} bots={bots} connected={false} onGet={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Buscar nas conversas'), { target: { value: 'zzz' } });
    expect(screen.getByText('Nada encontrado')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('sem conexão');
  });
});
