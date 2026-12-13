import { Button } from '../primitives';
import { DeployWaitRow } from './DeployWaitRow';
import { useDeployWaitLine, type DeployWaitView } from './useDeployWaitLine';

export function DeployWaitLine({ view }: { view: DeployWaitView }) {
  const line = useDeployWaitLine(view);
  if (!line) return null;
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col items-start px-4 pb-1.5 text-[12px] text-neutral-500">
      <Button size="xs" variant="ghost" icon="rotate" aria-expanded={line.expanded} title={line.summary} onClick={line.toggle}>{line.summary}</Button>
      {line.expanded && (
        <div className="flex w-full min-w-0 flex-col pl-2.5">
          <span className="truncate">{line.subject}</span>
          {line.rows.length > 0 && (
            <ul className="flex max-h-40 min-w-0 flex-col overflow-y-auto">
              {line.rows.map((r) => <DeployWaitRow key={r.key} label={r.label} open={r.open} />)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
