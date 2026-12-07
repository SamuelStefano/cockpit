import type { SkillMeta, TeamBot } from '../../../shared/protocol';
import { EmptyState } from '../../components/primitives';
import { SkillRow } from './SkillRow';

interface Props { skills: SkillMeta[]; bots: TeamBot[]; onOpen: (id: string) => void }

export function InstalledView({ skills, bots, onOpen }: Props) {
  if (skills.length === 0) return <EmptyState size="sm" icon="search" title="Nada com esses filtros" description="Tire um filtro ou mude a busca." />;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {skills.map((s) => <SkillRow key={s.id} s={s} bots={bots} onOpen={onOpen} />)}
    </div>
  );
}
