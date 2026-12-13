import { Icon } from '../primitives';
import { useDeployHold } from './deploy-hold';

export function DeployHoldLine({ until }: { until?: number }) {
  const label = useDeployHold(until);
  if (!label) return null;
  return (
    <div className="mx-auto flex w-full max-w-3xl items-center gap-1.5 px-4 pb-1.5 text-[12px] text-neutral-500" role="status" aria-live="polite">
      <Icon name="rotate" size={12} />
      <span>{label}</span>
    </div>
  );
}
