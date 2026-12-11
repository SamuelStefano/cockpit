import { useState } from 'react';
import { Button } from '../../components/primitives';

export function RondaAssign({ bots, onAssign }: { bots: readonly { id: string; name: string }[]; onAssign: (botId: string) => void }) {
  const [botId, setBotId] = useState(bots[0]?.id ?? '');
  if (!bots.length) return null;
  return (
    <div className="mt-1.5 flex gap-1">
      <select aria-label="Dono da tarefa" value={botId} onChange={(e) => setBotId(e.target.value)} className="min-w-0 flex-1 rounded-md border border-white/10 bg-neutral-900 px-2 text-xs pointer-coarse:min-h-11">
        {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
      <Button size="xs" variant="secondary" className="pointer-coarse:min-h-11" disabled={!botId} onClick={() => onAssign(botId)}>Atribuir</Button>
    </div>
  );
}
