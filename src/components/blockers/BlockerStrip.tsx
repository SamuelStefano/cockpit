import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import type { BlockersApi } from '../../cockpit/useBlockers';
import { useBlockerStrip } from './useBlockerStrip';

export function BlockerStrip({ items, visible, unavailable, push, onEnablePush, onRetry }: BlockersApi) {
  const { sorted, expanded, toggle, since } = useBlockerStrip(items);
  if (!visible || (!sorted.length && !unavailable)) return null;
  const newest = sorted[0];
  return (
    <section aria-label="Precisa de você" className="shrink-0 border-b border-orange-500/40 bg-orange-500/10 text-[13px]">
      {unavailable && (
        <div role="alert" className="flex items-center gap-2 px-3 py-1.5 text-red-300">
          <Icon name="alertTriangle" size={14} />
          <span className="min-w-0 flex-1">{newest ? 'Bloqueios podem estar desatualizados' : 'Não deu pra carregar os bloqueios'}</span>
          <Button size="xs" variant="ghost" onClick={onRetry}>Tentar de novo</Button>
        </div>
      )}
      {newest && (
        <button type="button" onClick={toggle} aria-expanded={expanded} className="flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left">
          <span className="shrink-0 font-semibold text-orange-300">Precisa de você · {sorted.length}</span>
          <span className="min-w-0 flex-1 truncate text-(--text)">{expanded ? '' : `${newest.owner}: ${newest.text}`}</span>
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={14} />
        </button>
      )}
      {newest && expanded && (
        <div className="max-h-[35dvh] overflow-y-auto overscroll-contain">
          <ul>
            {sorted.map((b) => (
              <li key={b.id} className="border-t border-orange-500/20 px-3 py-2">
                <div className="text-[12px] text-(--text-weak)">{b.owner} · {since(b.at)}</div>
                <div className="break-words text-(--text)">{b.text}</div>
              </li>
            ))}
          </ul>
          {(push === 'off' || push === 'other-box') && (
            <div className="border-t border-orange-500/20 px-3 py-2">
              <Button size="xs" variant="secondary" onClick={onEnablePush}>{push === 'off' ? 'Ativar avisos neste aparelho' : 'Receber avisos desta máquina'}</Button>
            </div>
          )}
          {push !== 'unsupported' && push !== 'blocked' && <p className="px-3 pb-2 text-[12px] text-(--text-weak)">Cada aparelho recebe avisos de uma máquina por vez.</p>}
          {push === 'blocked' && <p className="border-t border-orange-500/20 px-3 py-2 text-[12px] text-(--text-weak)">Notificações bloqueadas nas permissões do navegador.</p>}
        </div>
      )}
    </section>
  );
}
