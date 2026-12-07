import { useMemo, useState } from 'react';
import { searchBots, type SearchableBot } from './world/world-search';

export function WorldSearch({ bots, onPick }: { bots: SearchableBot[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const found = useMemo(() => searchBots(bots, q), [bots, q]);
  const pick = (b: SearchableBot) => { onPick(b.id); setQ(''); setOpen(false); };
  return (
    <div className="relative">
      <input
        role="combobox" aria-expanded={open && found.length > 0} aria-controls="world-search-list" aria-label="Buscar agente" placeholder="Buscar agente"
        value={q} autoComplete="off"
        className="w-40 rounded-md border border-white/10 bg-neutral-950/75 px-2 py-1.5 text-xs text-neutral-100 outline-none backdrop-blur placeholder:text-neutral-500 focus:border-emerald-400/40 pointer-coarse:min-h-11"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, found.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter' && found[active]) pick(found[active]!);
          else if (e.key === 'Escape') { setQ(''); setOpen(false); }
        }}
      />
      {open && found.length > 0 && (
        <ul id="world-search-list" role="listbox" className="absolute left-0 top-full z-10 mt-1 w-56 overflow-hidden rounded-md border border-white/10 bg-neutral-950/95 text-xs backdrop-blur">
          {found.map((b, i) => (
            <li key={b.id} role="option" aria-selected={i === active}
              className={`cursor-pointer px-2 py-1.5 ${i === active ? 'bg-emerald-500/20 text-emerald-200' : 'text-neutral-200 hover:bg-white/5'}`}
              onMouseDown={(e) => { e.preventDefault(); pick(b); }}>
              {b.name}{b.label ? <span className="ml-1.5 text-neutral-500">{b.label}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
