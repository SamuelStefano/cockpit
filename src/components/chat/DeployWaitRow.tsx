import { Button } from '../primitives';

export function DeployWaitRow({ label, open }: { label: string; open?: () => void }) {
  return (
    <li className="flex min-w-0">
      {open
        ? <Button size="xs" variant="ghost" icon="message" onClick={open}>{label}</Button>
        : <span className="min-w-0 truncate px-2.5 py-1.5">{label}</span>}
    </li>
  );
}
