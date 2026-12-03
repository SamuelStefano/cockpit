import { ACHIEVEMENTS } from './world/fishing-achievements';
import { FishIcon } from './FishIcon';
import { FISH } from './world/fishing-logic';
import { useFishing } from './world/useFishing';

const panel = 'rounded-lg border border-white/10 bg-neutral-950/90 text-xs text-neutral-200 backdrop-blur';

export function FishingHud({ chipClass }: { chipClass: string }) {
  const { progress, popup, open, toggle } = useFishing();
  return (
    <>
      <div className="absolute bottom-10 left-2 flex flex-col-reverse items-start gap-1.5 max-sm:bottom-2">
        <button type="button" className={chipClass} aria-expanded={open} onClick={toggle}>Pesca {progress.unlocked.length}/{ACHIEVEMENTS.length}</button>
        {open && (
          <div className={`${panel} w-60 p-2`}>
            <p className="mb-1 font-medium text-emerald-300">Conquistas</p>
            <ul>
              {ACHIEVEMENTS.map((a) => (
                <li key={a.id} className={progress.unlocked.includes(a.id) ? 'text-amber-200' : 'text-neutral-500'}>{progress.unlocked.includes(a.id) ? '★' : '☆'} {a.title} · {a.hint}</li>
              ))}
            </ul>
            <p className="mb-1 mt-2 font-medium text-emerald-300">Peixes</p>
            <ul>
              {FISH.map((f) => (
                <li key={f.id} className="flex items-center gap-1.5">
                  <FishIcon frame={f.frame} hidden={!progress.caught[f.id]} />
                  <span>{progress.caught[f.id] ? `${f.name} × ${progress.caught[f.id]}` : '???'}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {popup && (
        <div role="status" className="pointer-events-none absolute inset-x-0 top-24 flex flex-col items-center gap-2">
          <div className={`${panel} flex items-center gap-2 px-3 py-2`}>
            {popup.fish && <FishIcon frame={popup.fish.frame} />}
            <span>{popup.fish ? `Você pescou: ${popup.fish.name} (${popup.fish.rarity})` : popup.note}</span>
          </div>
          {popup.fresh.map((a) => (
            <div key={a.id} className="rounded-lg border border-amber-400/50 bg-neutral-950/90 px-3 py-2 text-xs font-medium text-amber-200">★ Conquista desbloqueada: {a.title}</div>
          ))}
        </div>
      )}
    </>
  );
}
