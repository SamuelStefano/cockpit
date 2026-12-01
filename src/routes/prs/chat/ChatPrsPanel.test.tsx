// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PrSummary, SessionPrs } from '../../../../shared/prs';
import { PrDiffFileCard } from '../PrDiffFileCard';
import { prsDispatch, resetPrsBus, setPrsSender } from '../prs-bus';
import { ChatPrsPanel } from './ChatPrsPanel';
import { useChatPrs } from './useChatPrs';

const pr = (n: number, over: Partial<PrSummary> = {}): PrSummary => ({
  url: `https://github.com/acme/web/pull/${n}`, number: n, title: `PR ${n}`, repo: 'acme/web', author: 'ana', state: 'open', isDraft: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', headRef: 'f', baseRef: 'main', additions: 1, deletions: 0, changedFiles: 1,
  checks: 'success', review: 'none', mergeable: 'mergeable', risk: 'safe', riskReasons: [], ...over,
} as PrSummary);

const frame = (s: Partial<SessionPrs>) => act(() => prsDispatch({ t: 'prs-session', session: { sessionId: 's1', createdUrls: [], mentionedUrls: [], ...s } } as never));
const deps = { onAllPrs: vi.fn(), connected: true, onOpenSession: vi.fn(), onSendTo: vi.fn(() => true), onLaunchAgent: vi.fn(() => 'id') };

function Harness() {
  const s = useChatPrs('s1', 0, true);
  return (
    <>
      <textarea aria-label="composer" defaultValue="" />
      <button onClick={() => s.setOpen(true)}>open</button>
      {s.open && <ChatPrsPanel state={s} deps={deps} />}
    </>
  );
}

const open = () => fireEvent.click(screen.getByText('open'));

beforeEach(() => { resetPrsBus(); setPrsSender(() => true); });
afterEach(() => { cleanup(); setPrsSender(null); resetPrsBus(); vi.useRealTimers(); });

describe('ChatPrsPanel states', () => {
  it('shows the receive time for a complete list', () => {
    render(<Harness />);
    frame({ prs: [pr(1)] });
    open();
    expect(screen.queryByText(/Algumas PRs/)).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('partial list warns, offers retry and shows no time text', () => {
    render(<Harness />);
    frame({ prs: [pr(1)], error: 'x' });
    open();
    expect(screen.getByText('Algumas PRs podem não ter carregado')).toBeTruthy();
    expect(screen.getByText('Tentar de novo')).toBeTruthy();
    expect(screen.queryByText(/recebida às/)).toBeNull();
  });

  it('partial list stays partial after an error-only answer', () => {
    render(<Harness />);
    frame({ prs: [pr(1)], error: 'x' });
    frame({ error: 'y' });
    open();
    expect(screen.getByText('Algumas PRs podem não ter carregado')).toBeTruthy();
    expect(screen.queryByText('Atualização falhou')).toBeNull();
  });

  it('stale list shows the failure row, retry and the receive time', () => {
    render(<Harness />);
    frame({ prs: [pr(1)] });
    frame({ error: 'down' });
    open();
    expect(screen.getByText(/Atualização falhou · Lista recebida às \d\d:\d\d/)).toBeTruthy();
    expect(screen.getByText('Tentar')).toBeTruthy();
    expect(screen.getByText('PR 1')).toBeTruthy();
  });

  it('error with no list shows the retry empty state without claiming a cause', () => {
    render(<Harness />);
    frame({ error: 'down' });
    open();
    expect(screen.getByText('Não deu para carregar as PRs')).toBeTruthy();
    expect(screen.getByText('Suas PRs continuam lá.')).toBeTruthy();
    expect(screen.getByText('Tentar de novo')).toBeTruthy();
    expect(screen.getAllByText('Voltar à conversa')).toHaveLength(2);
    expect(screen.queryByText(/GitHub não respondeu/)).toBeNull();
  });

  it('empty list offers both buttons', () => {
    render(<Harness />);
    frame({ prs: [] });
    open();
    expect(screen.getByText('Nenhuma PR nesta conversa')).toBeTruthy();
    expect(screen.getByText('Todas as PRs')).toBeTruthy();
  });

  it('timeout over a complete list keeps the list with the warning', () => {
    vi.useFakeTimers();
    render(<Harness />);
    frame({ prs: [pr(1)] });
    open();
    act(() => { fireEvent.click(screen.getByLabelText('Atualizar')); });
    act(() => { vi.advanceTimersByTime(25_000); });
    expect(screen.getByText(/Atualização falhou/)).toBeTruthy();
    expect(screen.getByText('PR 1')).toBeTruthy();
  });
});

describe('ChatPrsPanel navigation', () => {
  it('Esc closes only the merge modal first, then the panel, keeping the picked PR and the draft', () => {
    render(<Harness />);
    frame({ prs: [pr(1)], createdUrls: [pr(1).url] });
    const composer = screen.getByLabelText('composer') as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: 'rascunho' } });
    open();
    fireEvent.click(screen.getByText('PR 1'));
    fireEvent.click(screen.getByText('Mergear'));
    expect(screen.getByRole('dialog', { name: /^Mergear/ })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /^Mergear/ })).toBeNull();
    expect(screen.getByLabelText('Pull requests desta conversa')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Pull requests desta conversa')).toBeNull();
    expect(composer.value).toBe('rascunho');
    open();
    expect(screen.getByText('PRs desta conversa (1)')).toBeTruthy();
  });

  it('merge confirm still runs on the Mergear button', () => {
    render(<Harness />);
    frame({ prs: [pr(1)], createdUrls: [pr(1).url] });
    open();
    fireEvent.click(screen.getByText('PR 1'));
    fireEvent.click(screen.getByText('Mergear'));
    expect(screen.getByText('Esta PR será mergeada na base. Confirmar?')).toBeTruthy();
  });

  it('back button closes the list screen', () => {
    render(<Harness />);
    frame({ prs: [pr(1)] });
    open();
    fireEvent.click(screen.getByText('Voltar à conversa'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PrDiffFileCard paths', () => {
  const file = { path: 'src/very/long/directory/name/component.tsx', additions: 1, deletions: 0, change: 'modified' as const };
  const props = { file, rows: [], open: false, viewed: false, prUrl: 'https://github.com/a/b/pull/1', threads: [], wrap: false, onToggle: vi.fn(), onViewed: vi.fn() };

  it('wrapPaths shows the whole path without truncation', () => {
    const { container } = render(<PrDiffFileCard {...props} wrapPaths />);
    const span = container.querySelector(`span[title="${file.path}"]`)!;
    expect(span.textContent).toBe(file.path);
    expect(span.className).toContain('break-all');
    expect(span.className).not.toContain('truncate');
  });

  it('default keeps the truncated rtl path', () => {
    const { container } = render(<PrDiffFileCard {...props} />);
    const span = container.querySelector(`span[title="${file.path}"]`)!;
    expect(span.className).toContain('truncate');
    expect(span.getAttribute('dir')).toBe('rtl');
  });
});
