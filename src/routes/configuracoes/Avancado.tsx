import { Button, ListRow } from '../../components/primitives';
import { AdminConfirm } from '../AdminConfirm';
import { useDeckUpdate } from '../useDeckUpdate';
import type { Caps } from '../../../shared/protocol';
import { SwitchRow } from './SwitchRow';
import { SettingsCard } from './SettingsCard';
import { useAdminOpToast } from './useAdminOpToast';
import { navigateTo } from '../../lib/route-nav';
import { AGENT_EXECUTOR, agentPath } from '../../useRoute';

interface AvancadoProps {
  caps: Caps | null | undefined;
  bypass: boolean;
  setBypass: (b: boolean) => void;
  isRoot: boolean;
  isMobile: boolean;
  adminOp: { ok: boolean; message: string } | null;
  onCliUpdate: () => void;
  onDeckRestart: (mode: 'idle' | 'now') => void;
  onOpenTerminal: () => void;
}

export function Avancado({ caps, bypass, setBypass, isRoot, isMobile, adminOp, onCliUpdate, onDeckRestart, onOpenTerminal }: AvancadoProps) {
  useAdminOpToast(adminOp);
  const u = useDeckUpdate(adminOp, onCliUpdate, onDeckRestart);
  return (
    <>
      <SettingsCard tone="danger" flush>
        {caps?.canBypass && (
          <SwitchRow
            danger label="Pular aprovações" checked={bypass} onChange={() => setBypass(!bypass)}
            hint="O agente roda qualquer comando sem perguntar. Só nesta máquina e só pra administradores."
          />
        )}
        {!isMobile && (
          <ListRow
            label="Terminal" hint="Abre um terminal da máquina dentro do Deck"
            trailing={<Button variant="ghost" size="sm" icon="terminal" onClick={onOpenTerminal}>Abrir</Button>}
          />
        )}
        <ListRow
          label="Executor" hint="Status e fila de jobs pesados"
          trailing={<Button variant="ghost" size="sm" icon="cpu" aria-label="Abrir o Executor" onClick={() => navigateTo(agentPath(AGENT_EXECUTOR))}>Abrir</Button>}
        />
        {isRoot && (
          <ListRow
            label="Reiniciar o Deck"
            trailing={<Button variant="danger" size="sm" loading={u.busy === 'restart'} disabled={u.busy !== null} onClick={u.askRestartNow}>Reiniciar</Button>}
          />
        )}
      </SettingsCard>
      {u.confirmNow && (
        <AdminConfirm
          heading="Reiniciar o Deck agora?" icon="zap" tone="danger" cta="Reiniciar"
          body="Backend e agente caem por alguns segundos e todas as abas reconectam. Turnos em voo são interrompidos e retomados no boot."
          onConfirm={u.restartNow} onCancel={u.cancelRestartNow}
        />
      )}
    </>
  );
}
