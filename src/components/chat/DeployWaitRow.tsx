import { Icon } from '../primitives';
import { tokens } from '../primitives/tokens';

export function DeployWaitRow({ label, open }: { label: string; open?: () => void }) {
  const body = (
    <>
      <Icon name="message" size={16} className="shrink-0 text-neutral-400" />
      <span className={`min-w-0 flex-1 truncate ${tokens.text.primary}`}>{label}</span>
    </>
  );
  const row = 'flex min-h-11 w-full min-w-0 items-center gap-2';
  return (
    <li className="flex min-w-0">
      {open ? (
        <button type="button" onClick={open} className={`${row} rounded-md text-left focus-visible:ring-inset ${tokens.focusRing}`}>
          {body}
          <Icon name="chevronRight" size={16} className="shrink-0 text-neutral-400" />
        </button>
      ) : <div className={row}>{body}</div>}
    </li>
  );
}
