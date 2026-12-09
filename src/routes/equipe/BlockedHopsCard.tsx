import type { CarrierModel } from './world/world-panel';

export function BlockedHopsCard({ carrier, onClose }: { carrier: CarrierModel; onClose: () => void }) {
  return (
    <div role="dialog" aria-label="Recados retidos" className="absolute inset-x-2 bottom-2 z-10 mx-auto flex max-h-[60%] max-w-md flex-col rounded-xl border border-amber-400/30 bg-neutral-950/95 p-3 text-xs text-neutral-200">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Recados retidos nas últimas 24 h ({carrier.count})</h2>
        <button type="button" aria-label="Fechar recados retidos" className="rounded-md border border-white/10 px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={onClose}>×</button>
      </div>
      <ul className="scroll-thin min-h-0 space-y-1.5 overflow-y-auto">
        {carrier.rows.map((r) => (
          <li key={r.key} className="rounded-md bg-white/5 px-2 py-1.5">
            <div className="font-medium">De {r.from} para {r.to}</div>
            <div className="text-neutral-400">{r.cause} · {r.time}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
