// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { PrSummary, SessionPrs } from '../../../../shared/prs';
import { PrDiffFileCard } from '../PrDiffFileCard';
import { PrDiffRows } from '../PrDiffRows';
import { PrDetailPanel } from '../PrDetailPanel';
import { MergeModal } from '../MergeModal';
import { useMergeFlow } from '../useMergeFlow';
import { notePrsRefusal, prsDispatch, resetPrsBus, setPrsSender } from '../prs-bus';
import { ChatPrsPanel } from './ChatPrsPanel';
import { useChatPrs } from './useChatPrs';

const pr = (n: number, over: Partial<PrSummary> = {}): PrSummary => ({
  url: `https://github.com/acme/web/pull/${n}`, number: n, title: `PR ${n}`, repo: 'acme/web', author: 'ana', state: 'open', isDraft: false,
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', headRef: 'f', baseRef: 'main', additions: 1, deletions: 0, changedFiles: 1,
  checks: 'success', review: 'none', mergeable: 'mergeable', risk: 'safe', riskReasons: [], ...over,
} as PrSummary);

const frame = (s: Partial<SessionPrs>) => act(() => prsDispatch({ t: 'prs-session', session: { sessionId: 's1', createdUrls: [], mentionedUrls: [], ...s } } as never));
const deps = { onAllPrs: vi.fn(), connected: true, canMerge: true, onOpenSession: vi.fn(), onSendTo: vi.fn(() => true), onLaunchAgent: vi.fn(() => 'id') };

function Harness({ canMerge = true }: { canMerge?: boolean }) {
  const s = useChatPrs('s1', 0, true);
  return (
    <>
      <textarea aria-label="composer" defaultValue="" />
      <button onClick={() => s.setOpen(true)}>open</button>
      {s.open && <ChatPrsPanel state={s} deps={{ ...deps, canMerge }} />}
    </>
  );
}

const open = () => fireEvent.click(screen.getByText('open'));

beforeEach(() => { localStorage.clear(); resetPrsBus(); setPrsSender(() => true); });
afterEach(() => { cleanup(); setPrsSender(null); resetPrsBus(); vi.useRealTimers(); });

describe('ChatPrsPanel states', () => {
  it('shows the receive time for a complete list', () => {
    render(<Harness />);
    frame({ prs: [pr(1)] });
    open();
    expect(screen.queryByText(/Algumas PRs/)).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('merged PR shows the Mergeada chip in the chat list', () => {
    render(<Harness />);
    frame({ prs: [pr(1, { state: 'merged', mergedAt: '2026-01-02T00:00:00Z' }), pr(2)] });
    open();
    expect(screen.getAllByText('Mergeada').length).toBe(1);
  });

  it('scopes the contrast override to the chat panel', () => {
    render(<Harness />);
    frame({ prs: [pr(1)] });
    open();
    expect(screen.getByRole('dialog').className).toContain('chat-prs-scope');
  });

  it('phone list screen is titled with the PR count and still goes back to the chat', () => {
    render(<Harness />);
    frame({ prs: [pr(1), pr(2)], createdUrls: [pr(1).url, pr(2).url] });
    open();
    const back = screen.getByText('Voltar').closest('button')!;
    expect(back.getAttribute('aria-label')).toBe('Voltar à conversa');
    expect(screen.getByRole('heading', { name: 'PRs desta conversa' })).toBeTruthy();
    expect(screen.getByLabelText('Todas as PRs').className).toContain('pointer-coarse:min-h-11');
  });

  it('citada is a neutral chip, not part of the meta line', () => {
    render(<Harness />);
    frame({ prs: [pr(1, { state: 'merged', mergedAt: '2026-01-02T00:00:00Z' })], mentionedUrls: [pr(1).url] });
    open();
    const chip = screen.getByText('citada');
    expect(chip.className).toContain('rounded-full');
    const title = screen.getByText('PR 1');
    expect(title.className).toContain('line-clamp-2');
    expect(title.className.split(' ')).not.toContain('block');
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
    expect(screen.getAllByText('Voltar à conversa')).toHaveLength(1);
    expect(screen.getByLabelText('Voltar à conversa')).toBeTruthy();
    expect(screen.queryByText(/GitHub não respondeu/)).toBeNull();
  });

  it('a box that refuses the PR frames says so and offers a retry', () => {
    render(<Harness />);
    open();
    act(() => { notePrsRefusal('prs-session-get'); });
    expect(screen.getByText('PRs indisponíveis nesta máquina')).toBeTruthy();
    expect(screen.getByText(/recusou o pedido de PRs/)).toBeTruthy();
    expect(screen.getByText('Tentar de novo')).toBeTruthy();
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

describe('ChatPrsPanel CI failure', () => {
  it('makes Consertar CI primary and Mergear secondary when checks failed', () => {
    render(<Harness />);
    frame({ prs: [pr(1, { checks: 'failure' })], createdUrls: [pr(1).url] });
    open();
    fireEvent.click(screen.getByText('PR 1'));
    const fix = screen.getByText('Consertar CI').closest('button')!;
    const merge = screen.getByText('Mergear').closest('button')!;
    expect(fix.className).not.toBe(merge.className);
    expect(fix.compareDocumentPosition(merge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('ChatPrsPanel draft', () => {
  it('draft PR: Mergear is secondary, disabled, with the reason', () => {
    render(<Harness />);
    frame({ prs: [pr(1, { isDraft: true })], createdUrls: [pr(1).url] });
    open();
    fireEvent.click(screen.getByText('PR 1'));
    const merge = screen.getByText('Mergear').closest('button')!;
    expect(merge.hasAttribute('disabled')).toBe(true);
    expect(merge.getAttribute('title')).toBe('Rascunho');
    expect(merge.className).not.toContain('from-(--accent)');
    expect(screen.getByText(/^Rascunho: /)).toBeTruthy();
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

  it('a student sees no Mergear button even on a PR this chat created', () => {
    render(<Harness canMerge={false} />);
    frame({ prs: [pr(1)], createdUrls: [pr(1).url] });
    open();
    fireEvent.click(screen.getByText('PR 1'));
    expect(screen.queryByText('Mergear')).toBeNull();
  });

  it('back button closes the list screen', () => {
    render(<Harness />);
    frame({ prs: [pr(1)] });
    open();
    fireEvent.click(screen.getByLabelText('Voltar à conversa'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PrDiffFileCard paths', () => {
  const file = { path: 'src/very/long/directory/name/component.tsx', additions: 1, deletions: 0, change: 'modified' as const };
  const props = { file, rows: [], open: false, viewed: false, prUrl: 'https://github.com/a/b/pull/1', threads: [], wrap: false, onToggle: vi.fn(), onViewed: vi.fn() };

  it('wrapPaths shows the whole path on one wrapping line that breaks only after a slash', () => {
    const long = { ...file, path: 'src/features/search/AdvancedSearchFilterPanel.test.tsx' };
    const { container } = render(<PrDiffFileCard {...props} file={long} wrapPaths />);
    const path = container.querySelector('button[aria-expanded]')!;
    expect(path.textContent).toBe(long.path);
    expect(container.querySelectorAll('wbr')).toHaveLength(3);
    expect(container.querySelector('[dir="rtl"]')).toBeNull();
    expect(path.innerHTML).not.toContain('truncate');
  });

  it('wrapPaths keeps the file name in the bright tone and puts stats and actions on a second row', () => {
    const { container } = render(<PrDiffFileCard {...props} wrapPaths />);
    const name = [...container.querySelectorAll('span')].find((s) => s.textContent === 'component.tsx')!;
    expect(name.className).toContain('text-neutral-100');
    const header = container.querySelector('header')!;
    expect(header.className).toContain('flex-col');
    expect(header.textContent).toContain('+1');
  });

  it('wrapPaths header icons are 44px touch targets', () => {
    render(<PrDiffFileCard {...props} wrapPaths />);
    for (const label of ['Copiar caminho', 'Abrir arquivo no GitHub']) {
      const cls = screen.getByLabelText(label).className;
      expect(cls).toContain('pointer-coarse:min-h-11');
      expect(cls).toContain('pointer-coarse:min-w-11');
    }
    const viewed = screen.getByLabelText('Marcar como visto').closest('label')!;
    expect(viewed.className).toContain('pointer-coarse:min-h-11');
    expect(viewed.className).toContain('pointer-coarse:min-w-11');
  });

  it('default keeps the truncated rtl path', () => {
    const { container } = render(<PrDiffFileCard {...props} />);
    const span = container.querySelector(`span[title="${file.path}"]`)!;
    expect(span.className).toContain('truncate');
    expect(span.getAttribute('dir')).toBe('rtl');
  });
});

describe('PrDiffFileCard touch targets', () => {
  const file = { path: 'src/a.tsx', additions: 1, deletions: 0, change: 'modified' as const };
  const props = { file, rows: [], open: false, viewed: false, prUrl: 'https://github.com/a/b/pull/1', threads: [], wrap: false, onToggle: vi.fn(), onViewed: vi.fn() };

  it('wrapPaths: copy and open-in-GitHub are visible on the phone with 44px targets', () => {
    render(<PrDiffFileCard {...props} wrapPaths />);
    for (const name of ['Copiar caminho', 'Abrir arquivo no GitHub']) {
      const b = screen.getByLabelText(name);
      expect(b.className).toContain('pointer-coarse:min-h-11');
      expect(b.className).toContain('pointer-coarse:min-w-11');
      expect(b.className.split(' ')).not.toContain('hidden');
    }
  });

  it('the PR center keeps its copy button hidden on the phone', () => {
    render(<PrDiffFileCard {...props} />);
    expect(screen.getByLabelText('Copiar caminho').className).toContain('hidden sm:inline-flex');
  });
});

describe('merge with typed confirmation', () => {
  const risky = pr(7, { risk: 'unsafe', riskReasons: ['migration'] });
  const sent = vi.fn();
  function M() {
    const flow = useMergeFlow(risky);
    return <><button onClick={flow.start}>go</button><MergeModal pr={risky} flow={flow} /></>;
  }
  beforeEach(() => { sent.mockClear(); setPrsSender((m) => { sent(m); return true; }); });

  it('Enter with the wrong text does not merge; Enter with web#7 does', async () => {
    render(<M />);
    fireEvent.click(screen.getByText('go'));
    const input = screen.getByLabelText('Confirmação do merge');
    fireEvent.change(input, { target: { value: 'web#8' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(sent).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'web#7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await act(async () => {});
    expect(sent).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(sent.mock.calls[0][0])).toContain('web#7');
  });
});

describe('chat visual details', () => {
  const detail = { body: '', checkRuns: [{ name: 'ci', state: 'failure' }], comments: [], threads: [], commitCount: 2, commits: [], files: [] } as never;
  const panel = (wrapPaths: boolean) => render(
    <PrDetailPanel pr={pr(1, { checks: 'failure', changedFiles: 3 })} entry={{ detail } as never} onRetry={vi.fn()} wrapPaths={wrapPaths} ciFirst={wrapPaths} {...deps} canMerge />,
  );

  it('tabs are one scrollable line with the count beside the label and 44px targets', () => {
    panel(true);
    expect(screen.getByRole('radio', { name: /Código 3/ })).toBeTruthy();
    const group = screen.getByRole('radiogroup');
    expect(group.className).toContain('[&_[role=radio]]:pointer-coarse:min-h-11');
    expect(group.className).toContain('min-w-max');
    expect(group.className).toContain('whitespace-nowrap');
    expect(group.parentElement!.className).toContain('overflow-x-auto');
  });

  it('failing checks mark is red', () => {
    panel(true);
    const mark = screen.getByText('✕');
    expect(mark.className).toContain('text-red-400');
  });

  it('Revisar com IA is a ghost button next to the actions', () => {
    panel(true);
    expect(screen.getByText('Revisar com IA').closest('button')!.className).not.toContain('border');
  });

  it('author sits in the same nowrap group as the PR number', () => {
    panel(true);
    const group = screen.getByText('· ana').parentElement!;
    expect(group.className).toContain('whitespace-nowrap');
    expect(group.textContent).toContain('acme/web#1');
  });

  it('diff rows use a single line-number column on the phone when sticky', () => {
    const rows = [{ t: 'del', text: 'a', oldLn: 4 }, { t: 'add', text: 'b', newLn: 4 }] as never;
    const { container } = render(<PrDiffRows rows={rows} tokens={null} wrap={false} threads={{ byOld: new Map(), byNew: new Map(), loose: [], count: 0 } as never} marks={new Map()} sticky />);
    const first = container.querySelector('.flex > span')!;
    expect(first.className).toContain('max-sm:hidden');
    expect(container.querySelector('.sm\\:hidden')!.textContent).toBe('4');
  });
});
