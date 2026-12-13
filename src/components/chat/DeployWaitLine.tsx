import { Icon } from '../primitives';
import { tokens } from '../primitives/tokens';
import { DeployWaitRow } from './DeployWaitRow';
import { useDeployWaitLine, type DeployWaitView } from './useDeployWaitLine';

export function DeployWaitLine({ view }: { view: DeployWaitView }) {
  const line = useDeployWaitLine(view);
  if (!line) return null;
  return (
    // Shrinks and scrolls on its own when the panel is short, so the composer stays put.
    <div className="mx-auto flex min-h-0 w-full min-w-0 max-w-3xl flex-col overflow-y-auto px-4 pb-1.5 text-[12px] text-neutral-500">
      <button type="button" aria-expanded={line.expanded} onClick={line.toggle} className={`flex min-h-11 w-full min-w-0 shrink-0 items-center gap-2 rounded-md text-left text-neutral-400 focus-visible:ring-inset ${tokens.focusRing}`}>
        <Icon name="rotate" size={16} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate">{line.summary}</span>
        <Icon name={line.expanded ? 'chevronUp' : 'chevronDown'} size={16} className="shrink-0" />
      </button>
      {line.expanded && (
        <>
          <div className="flex min-w-0 shrink-0 gap-1 pl-6 text-neutral-400">
            <span className="truncate">{line.subject}</span>
            <span className="shrink-0">· {line.commit}</span>
          </div>
          {line.rows.length > 0 && (
            <ul className="flex min-w-0 shrink-0 flex-col">
              {line.rows.map((r) => <DeployWaitRow key={r.key} label={r.label} open={r.open} />)}
            </ul>
          )}
          {line.more && <span className="shrink-0 pl-6">{line.more}</span>}
          {line.outcome && <span className="shrink-0 pl-6 pt-1">{line.outcome}</span>}
        </>
      )}
    </div>
  );
}
