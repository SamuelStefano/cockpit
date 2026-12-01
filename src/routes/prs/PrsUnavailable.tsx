import { Button } from '../../components/primitives/Button';
import { EmptyState } from '../../components/primitives/EmptyState';
import { PRS_UNAVAILABLE_MESSAGE, type PrsUnavailable as Kind } from './prs-bus';

interface PrsUnavailableProps {
  kind: Kind;
  loading: boolean;
  onRetry: () => void;
}

export function PrsUnavailable({ kind, loading, onRetry }: PrsUnavailableProps) {
  return (
    <EmptyState icon="alertTriangle" size="sm" title="PRs indisponíveis nesta máquina" description={PRS_UNAVAILABLE_MESSAGE[kind]}>
      <Button variant="secondary" size="sm" icon="rotate" loading={loading} onClick={onRetry}>Tentar de novo</Button>
    </EmptyState>
  );
}
