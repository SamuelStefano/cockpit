import { BoxPowerSwitch } from '../../components/power/BoxPowerSwitch';
import type { PlantBox } from './world/world-plant';

export function PlantCard({ plant, onClose }: { plant: PlantBox; onClose: () => void }) {
  return (
    <div role="dialog" aria-label={`Usina de ${plant.name}`} className="absolute inset-x-2 bottom-2 z-10 mx-auto flex max-w-xs flex-col gap-2 rounded-xl border border-white/10 bg-neutral-950/95 p-3 text-xs text-neutral-200">
      <div className="flex items-center justify-between gap-2">
        <h2 className="min-w-0 truncate text-sm font-semibold">Usina de {plant.name}</h2>
        <button type="button" aria-label="Fechar usina" className="rounded-md border border-white/10 px-2 py-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11" onClick={onClose}>×</button>
      </div>
      <BoxPowerSwitch
        name={plant.name} power={plant.power} inFlight={plant.inFlight}
        onPauseHeavy={plant.onPauseHeavy} onDeckOff={plant.onDeckOff} onDismissInFlight={plant.onDismissInFlight}
      />
    </div>
  );
}
