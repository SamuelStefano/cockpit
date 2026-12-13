import { Button } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import type { BlockersApi } from '../../cockpit/useBlockers';
import type { HeldApi } from '../../cockpit/useHeldMessages';
import { useBlockerStrip } from './useBlockerStrip';

const NONE: HeldApi['items'] = [];

export function BlockerStrip({ items, visible, unavailable, push, onEnablePush, onRetry, held }: BlockersApi & { held?: HeldApi }) {
  const waiting = held?.items ?? NONE;
  const { sorted, expanded, toggle, since } = useBlockerStrip(items, waiting);
  const count = sorted.length + waiting.length;
  if (!visible || (!count && !unavailable)) return null;
  const newest = sorted[0];
  const last = waiting[waiting.length - 1];
  const preview = last && (!newest || last.ts > newest.at) ? `${last.from} → ${last.to}: ${last.text}` : newest && `${newest.owner}: ${newest.text}`;
  return (
    <section aria-label="Precisa de você" className="shrink-0 border-b border-orange-500/40 bg-orange-500/10 text-[13px]">
      {unavailable && (
        <div role="alert" className="flex items-center gap-2 px-3 py-1.5 text-red-300">
          <Icon name="alertTriangle" size={14} />
          <span className="min-w-0 flex-1">{newest ? 'Bloqueios podem estar desatualizados' : 'Não deu pra carregar os bloqueios'}</span>
          <Button size="xs" variant="ghost" onClick={onRetry}>Tentar de novo</Button>
        </div>
      )}
      {count > 0 && (
        <button type="button" onClick={toggle} aria-expanded={expanded} className="flex min-h-11 w-full items-center gap-2 px-3 py-1.5 text-left">
          <span className="shrink-0 font-semibold text-orange-300">Precisa de você · {count}</span>
          <span className="min-w-0 flex-1 truncate text-(--text)">{expanded ? '' : preview}</span>
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={14} />
        </button>
      )}
      {count > 0 && expanded && (
        <div className="max-h-[35dvh] overflow-y-auto overscroll-contain">
          {held?.error && waiting.length > 0 && <p role="alert" className="border-t border-orange-500/20 px-3 py-2 text-red-300">Não entregue: {held.error}</p>}
          <ul>
            {waiting.map((m) => (
              <li key={m.id} className="border-t border-orange-500/20 px-3 py-2">
                <div className="break-words text-[12px] text-(--text-weak)">Mensagem retida · {m.from} → {m.to} · {since(m.ts)}</div>
                <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-(--text)">{m.text}</div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" onClick={() => held?.onDeliver(m.id)}>Entregar</Button>
                  <Button size="xs" variant="ghost" className="pointer-coarse:min-h-11" onClick={() => held?.onDiscard(m.id)}>Descartar</Button>
                </div>
              </li>
            ))}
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
