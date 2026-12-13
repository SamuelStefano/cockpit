import { Fragment, memo } from 'react';
import type { ShToken } from '../../components/primitives/useShikiTokens';
import { splitAtRange, type CharRange, type DiffRow, type FileThreads } from './diff-parse';
import { EdgeScroll } from './EdgeScroll';
import { PrThreadNote } from './PrThreadNote';

const ROW: Record<DiffRow['t'], string> = {
  add: 'bg-emerald-500/10',
  del: 'bg-red-500/10',
  ctx: '',
  hunk: 'bg-sky-500/8 text-sky-300/80',
};
const GUTTER: Record<DiffRow['t'], string> = {
  add: 'text-emerald-300/60',
  del: 'text-red-300/60',
  ctx: 'text-neutral-600',
  hunk: 'text-sky-300/50',
};
const GUTTER_STICKY: Partial<Record<DiffRow['t'], string>> = { add: 'text-emerald-300/85', del: 'text-red-300/85' };
const SIGN: Record<DiffRow['t'], string> = { add: '+', del: '−', ctx: '', hunk: '' };
const PLAIN: Record<DiffRow['t'], string> = { add: 'text-emerald-200', del: 'text-red-200', ctx: 'text-neutral-400', hunk: '' };

const num = 'w-11 shrink-0 select-none px-1.5 text-right tabular-nums';

const PIN_BG: Record<DiffRow['t'], string> = { add: 'bg-[#081913]', del: 'bg-[#1e0d0d]', ctx: 'bg-[#070707]', hunk: 'bg-[#081319]' };
const pin = (on: boolean, t: DiffRow['t'], col: 0 | 1) => (on ? `sticky z-1 ${col ? 'left-0 sm:left-11' : 'left-0 max-sm:hidden'} ${PIN_BG[t]}` : '');

const pinSign = (on: boolean, t: DiffRow['t']) => (on ? `sticky z-1 left-11 sm:left-22 ${PIN_BG[t]}` : '');

const MARK: Partial<Record<DiffRow['t'], string>> = { add: 'rounded-[3px] bg-emerald-400/30', del: 'rounded-[3px] bg-red-400/30' };

function Code({ row, tokens, range }: { row: DiffRow; tokens?: ShToken[]; range?: CharRange }) {
  const plain = !tokens?.length;
  const pieces = splitAtRange(plain ? [{ content: row.text || ' ' }] : tokens, range);
  return (
    <span className={plain ? PLAIN[row.t] : undefined}>
      {pieces.map((p, i) => (
        <span key={i} className={p.mark ? MARK[row.t] : undefined} style={p.color || p.italic ? { color: p.color, fontStyle: p.italic ? 'italic' : undefined } : undefined}>{p.content}</span>
      ))}
    </span>
  );
}

interface PrDiffRowsProps { rows: DiffRow[]; tokens: ShToken[][] | null; wrap: boolean; threads: FileThreads; marks: Map<number, CharRange>; sticky?: boolean }

export const PrDiffRows = memo(function PrDiffRows({ rows, tokens, wrap, threads, marks, sticky = false }: PrDiffRowsProps) {
  const inner = (
      <div className={wrap ? '' : 'w-max min-w-full'}>
        {rows.map((r, i) => {
          const notes = [...(r.t !== 'add' && r.oldLn ? threads.byOld.get(r.oldLn) ?? [] : []), ...(r.t !== 'del' && r.newLn ? threads.byNew.get(r.newLn) ?? [] : [])];
          return (
            <Fragment key={i}>
              {r.t === 'hunk' ? (
                <div className={`flex ${ROW.hunk} ${i ? 'mt-1 border-t border-neutral-800/80' : ''}`}>
                  <span className={`${num} ${GUTTER.hunk} ${sticky ? pin(true, 'hunk', 0) : 'bg-sky-500/8'}`}>⋯</span>
                  <span className={`${num} ${GUTTER.hunk} ${sticky ? pin(true, 'hunk', 1) : 'bg-sky-500/8'}`}>⋯</span>
                  <span className="truncate px-3 py-0.5 text-[11px]">{r.text || ' '}</span>
                </div>
              ) : (
                <div className={`flex ${ROW[r.t]}`}>
                  <span className={`${num} ${(sticky && GUTTER_STICKY[r.t]) || GUTTER[r.t]} ${pin(sticky, r.t, 0)}`}>{r.oldLn || ''}</span>
                  <span className={`${num} ${(sticky && GUTTER_STICKY[r.t]) || GUTTER[r.t]} ${pin(sticky, r.t, 1)}`}>{sticky ? <><span className="sm:hidden">{r.newLn || r.oldLn || ''}</span><span className="max-sm:hidden">{r.newLn || ''}</span></> : r.newLn || ''}</span>
                  <span aria-hidden className={`w-5 shrink-0 select-none text-center ${r.t === 'add' ? 'text-emerald-400' : 'text-red-400'} ${pinSign(sticky, r.t)}`}>{SIGN[r.t]}</span>
                  <span className={`min-w-0 flex-1 pr-4 ${wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'}`}><Code row={r} tokens={tokens?.[i]} range={marks.get(i)} /></span>
                </div>
              )}
              {notes.map((t, n) => <PrThreadNote key={n} thread={t} inline />)}
            </Fragment>
          );
        })}
      </div>
  );
  const cls = `scroll-thin bg-[#070707] font-mono text-[12px] leading-[1.55] ${wrap ? '' : 'overflow-x-auto'}`;
  return sticky && !wrap ? <EdgeScroll fadeFrom="from-[#070707]" className={cls}>{inner}</EdgeScroll> : <div className={cls}>{inner}</div>;
});
