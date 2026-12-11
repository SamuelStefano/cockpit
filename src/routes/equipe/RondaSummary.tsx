import { Button } from '../../components/primitives';
import type { SinceSummary } from './world/since-last-seen';

export function RondaSummary({ summary, onDismiss }: { summary: SinceSummary; onDismiss?: () => void }) {
  return (
    <div role="region" aria-label="Enquanto você dormia" className="mb-2 rounded-lg border border-white/10 bg-white/5 p-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Enquanto você dormia</h3>
        <Button variant="ghost" size="xs" icon="x" aria-label="Dispensar resumo" className="pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={onDismiss} />
      </div>
      <p className="mt-1 text-neutral-300">{summary.lines[0]}</p>
      <ul className="mt-1 space-y-0.5 text-neutral-400">{summary.lines.slice(1).map((l) => <li key={l}>{l}</li>)}</ul>
    </div>
  );
}
