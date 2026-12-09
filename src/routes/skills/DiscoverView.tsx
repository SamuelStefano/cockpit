import { Button, EmptyState } from '../../components/primitives';
import type { RegistryRef, RegistrySkill } from '../../../shared/protocol';
import { skillAuthor } from '../../lib/skill-packs';

interface Props {
  skills: RegistrySkill[];
  installing: ReadonlySet<string>;
  onInstall: (key: string, items: RegistryRef[]) => void;
}

export function DiscoverView({ skills, installing, onInstall }: Props) {
  if (skills.length === 0) {
    return <EmptyState size="sm" icon="check" title="Nada novo por aqui" description="Você já tem tudo do catálogo que bate com a busca." />;
  }
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {skills.map((s) => {
        const key = `skill:${s.source}/${s.slug}`;
        return (
          <div key={key} className="flex min-h-28 flex-col gap-3 rounded-xl border border-neutral-800 bg-neutral-900/60 p-4">
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-medium text-neutral-100">{s.name || s.slug}</span>
              <small className="mt-1 line-clamp-2 block text-[13px] leading-snug text-neutral-400">{s.description || '—'}</small>
            </span>
            <span className="mt-auto flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-[13px] text-neutral-500">{skillAuthor(s)}</span>
              <Button size="sm" variant="secondary" icon="download" loading={installing.has(key)} aria-label={`Instalar ${s.slug}`}
                onClick={() => onInstall(key, [{ source: s.source, slug: s.slug }])}>Instalar</Button>
            </span>
          </div>
        );
      })}
    </div>
  );
}
