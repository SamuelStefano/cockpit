import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '../../../components/primitives/Button';
import { EmptyState } from '../../../components/primitives/EmptyState';
import { Icon } from '../../../components/primitives/Icon';
import { Skeleton } from '../../../components/primitives/Skeleton';
import { SkeletonCards } from '../../../components/primitives/SkeletonCards';
import { useDialogFocus } from '../../../components/primitives/useDialogFocus';
import { useEscapeLayer } from '../../../components/primitives/useEscapeLayer';
import { PrDetailPanel } from '../PrDetailPanel';
import { ChatPrsRepoGroup } from './ChatPrsRepoGroup';
import type { ChatPrDeps } from './pr-deps-context';
import { WIDE, type useChatPrs } from './useChatPrs';

interface ChatPrsPanelProps { state: ReturnType<typeof useChatPrs>; deps: ChatPrDeps }

const touch = 'pointer-coarse:min-h-11 pointer-coarse:min-w-11';

const clock = (at: number) => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function useWide(): boolean {
  const query = () => typeof window !== 'undefined' && !!window.matchMedia?.(WIDE).matches;
  const [wide, setWide] = useState(query);
  useEffect(() => {
    const mq = window.matchMedia?.(WIDE);
    if (!mq?.addEventListener) return;
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function Notice({ tone, children }: { tone: 'warn'; children: ReactNode }) {
  return <div role="status" className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-[12px] ${tone === 'warn' ? 'border-yellow-500/30 bg-yellow-500/8 text-yellow-300' : ''}`}>{children}</div>;
}

export function ChatPrsPanel({ state: s, deps }: ChatPrsPanelProps) {
  const { onAllPrs, connected: _connected, canMerge, ...actions } = deps;
  const wide = useWide();
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(typeof document !== 'undefined' ? document.activeElement : null);
  const close = () => s.setOpen(false);
  useEscapeLayer(true, close);
  useDialogFocus(ref, true, opener);
  const go = (fn: () => void) => () => { close(); fn(); };
  const repos = s.groups.length;
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (listRef.current) listRef.current.scrollTop = s.listScroll.current; }, [s.listScroll]);

  const detailScreen = !wide && !!s.selected;
  const listScreen = wide || !s.selected;
  const shown = s.groups.reduce((n, g) => n + g.prs.length, 0);
  const total = s.partial && shown < s.count ? `${shown} de ${s.count}` : `${s.count}`;
  const summary = repos > 0 ? `${repos} ${repos === 1 ? 'repositório' : 'repositórios'} · ${total} ${s.count === 1 ? 'PR' : 'PRs'}` : '';
  const received = s.receivedAt && !s.partial && !s.stale ? `Lista recebida às ${clock(s.receivedAt)}` : '';

  let list;
  if (s.loading) list = <SkeletonCards count={3} stacked />;
  else if (!repos && s.error) {
    list = (
      <EmptyState icon="alertTriangle" size="sm" title={s.unavailable ? 'PRs indisponíveis nesta máquina' : 'Não deu para carregar as PRs'} description={s.unavailable ? s.error : 'Suas PRs continuam lá.'}>
        <Button variant="secondary" size="sm" icon="rotate" onClick={s.refresh} className={touch}>Tentar de novo</Button>
        <Button variant="ghost" size="sm" onClick={close} className={touch}>Voltar à conversa</Button>
      </EmptyState>
    );
  } else if (!repos) {
    list = (
      <EmptyState icon="gitPullRequest" size="sm" title="Nenhuma PR nesta conversa" description="Quando a conversa abrir ou citar uma PR, ela aparece aqui com o código.">
        <Button variant="secondary" size="sm" onClick={close} className={touch}>Voltar à conversa</Button>
        <Button variant="ghost" size="sm" icon="gitPullRequest" onClick={go(onAllPrs)} className={touch}>Todas as PRs</Button>
      </EmptyState>
    );
  } else {
    list = (
      <div className="space-y-4">
        {s.partial && (
          <Notice tone="warn">
            <Icon name="alertTriangle" size={13} className="shrink-0" />
            <span className="min-w-0 flex-1">Algumas PRs podem não ter carregado</span>
            <Button variant="ghost" size="xs" onClick={s.refresh} className={touch}>Tentar de novo</Button>
          </Notice>
        )}
        {s.stale && (
          <Notice tone="warn">
            <Icon name="alertTriangle" size={13} className="shrink-0" />
            <span className="min-w-0 flex-1">Atualização falhou{s.receivedAt ? ` · Lista recebida às ${clock(s.receivedAt)}` : ''}</span>
            <Button variant="ghost" size="xs" onClick={s.refresh} className={touch}>Tentar de novo</Button>
          </Notice>
        )}
        <div className="space-y-5">
          {s.groups.map((g) => <ChatPrsRepoGroup key={g.repo} group={g} created={s.created} selectedUrl={s.selectedUrl} onSelect={s.select} />)}
        </div>
      </div>
    );
  }

  const backLabel = !wide && detailScreen && s.count > 0 ? `PRs desta conversa (${s.count})` : wide ? 'Voltar à conversa' : 'Voltar';
  const onBack = detailScreen ? () => s.select(null) : close;

  return (
    <div
      ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Pull requests desta conversa"
      className="chat-prs-scope fixed inset-0 z-60 flex min-w-0 flex-col overflow-hidden bg-neutral-950 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-neutral-800 px-3">
        <Button variant="ghost" size="xs" icon="chevronLeft" aria-label={detailScreen ? undefined : 'Voltar à conversa'} onClick={onBack} className={`shrink-0 ${touch}`}>{backLabel}</Button>
        {wide && (
          <>
            <span className="h-5 w-px shrink-0 bg-neutral-800" />
            <h1 className="min-w-0 shrink truncate text-[14px] font-semibold text-neutral-100">Pull requests desta conversa</h1>
            {summary && <span className="min-w-0 truncate text-[12px] text-neutral-400">{summary}</span>}
          </>
        )}
        {!wide && listScreen && <h1 className="min-w-0 truncate text-[14px] font-semibold text-neutral-100">PRs desta conversa</h1>}
        <span className="ml-auto" />
        {wide && received && <span className="shrink-0 text-[12px] text-neutral-400">{received}</span>}
        <Button variant="ghost" size="xs" square icon="rotate" loading={s.refreshing} onClick={s.refresh} title="Atualizar" aria-label="Atualizar" className={touch} />
        {wide
          ? <Button variant="secondary" size="xs" icon="gitPullRequest" onClick={go(onAllPrs)}>Todas as PRs</Button>
          : listScreen && repos > 0 && <Button variant="ghost" size="xs" square icon="gitPullRequest" onClick={go(onAllPrs)} title="Todas as PRs" aria-label="Todas as PRs" className={touch} />}
      </header>
      <div className="flex min-h-0 min-w-0 flex-1">
        {listScreen && (
          <div
            ref={listRef} onScroll={(e) => { s.listScroll.current = e.currentTarget.scrollTop; }}
            className={`scroll-thin min-h-0 min-w-0 overflow-y-auto overscroll-contain ${wide ? 'w-[22rem] shrink-0 border-r border-neutral-800/80' : 'w-full'}`}
          >
            <div className="p-3">
              {!wide && (summary || received) && <p className="mb-3 text-[12px] text-neutral-400">{[summary, received].filter(Boolean).join(' · ')}</p>}
              {list}
            </div>
          </div>
        )}
        {s.selected ? (
          <div className="scroll-thin min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
            <PrDetailPanel
              key={s.selected.url} pr={s.selected} entry={s.detail} canMerge={canMerge && s.created.has(s.selected.url)} onRetry={s.retryDetail} hideSessionLink wrapPaths ciFirst
              onOpenSession={(id) => { close(); actions.onOpenSession(id); }} onSendTo={actions.onSendTo} onLaunchAgent={actions.onLaunchAgent}
            />
          </div>
        ) : wide && s.loading && (
          <div className="min-w-0 flex-1 space-y-3 p-5"><Skeleton className="h-6 w-2/3" /><Skeleton className="h-9 w-full" /><Skeleton className="h-40 w-full" /></div>
        )}
      </div>
    </div>
  );
}
