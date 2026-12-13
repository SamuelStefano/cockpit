import { useEffect } from 'react';
import { Button, IconButton } from '../../components/primitives';
import { VpsMeters } from '../../components/chrome/sidebar/VpsMeters';
import { TopBarAction } from '../../components/chrome/sidebar/TopBarSlot';
import { AdminHostOps } from '../AdminHostOps';
import { AdminDeckUpdate } from '../AdminDeckUpdate';
import { AdminDeckOff } from '../AdminDeckOff';
import { AdminInventory } from '../AdminInventory';
import { Collapsible } from '../Collapsible';
import { ClaudeAccountCard } from './ClaudeAccountCard';
import type { AdminHealth, ClaudeAccount, ClaudeLoginView, IncidentSummary, SysStats } from '../../../shared/protocol';
import { useAdminOpToast } from './useAdminOpToast';
import { SettingsCard } from './SettingsCard';
import { Incidents } from './Incidents';

interface MaquinaProps {
  stats: SysStats | null;
  health: AdminHealth | null;
  onHealthList: () => void;
  isRoot: boolean;
  incidents: IncidentSummary | null;
  onIncidentsGet: () => void;
  adminOp: { ok: boolean; message: string } | null;
  onEnvSet: (name: string, value: string) => boolean;
  onEnvUnset: (name: string) => void;
  onMcpAdd: (name: string, opts: { command?: string; url?: string }) => void;
  onMcpRemove: (name: string) => void;
  onCliInstall: (name: string) => void;
  onCliUpdate: () => void;
  onDeckRestart: (mode: 'idle' | 'now') => void;
  onDeckOff: (force: boolean) => void;
  claudeAccount: ClaudeAccount | null;
  claudeLogin: ClaudeLoginView;
  onClaudeAccountGet: () => void;
  onClaudeLogout: () => void;
  onClaudeLoginStart: () => void;
  onClaudeLoginCode: (code: string) => void;
  onClaudeLoginCancel: () => void;
}

export function Maquina(p: MaquinaProps) {
  const { onHealthList } = p;
  useAdminOpToast(p.adminOp);
  // Health spawns probes server-side: poll only while the tab is visible.
  useEffect(() => {
    onHealthList();
    const id = setInterval(() => { if (!document.hidden) onHealthList(); }, 10_000);
    const onVisible = () => { if (!document.hidden) onHealthList(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [onHealthList]);

  return (
    <>
      <div className="flex justify-end max-lg:hidden">
        <Button variant="secondary" size="sm" icon="rotate" title="Atualizar agora" onClick={onHealthList}>Atualizar</Button>
      </div>
      <TopBarAction>
        <IconButton icon="rotate" label="Atualizar agora" side="bottom" onClick={onHealthList} className="pointer-coarse:h-11 pointer-coarse:w-11" />
      </TopBarAction>
      <SettingsCard flush className="[&>div]:border-t-0">
        <VpsMeters stats={p.stats} />
      </SettingsCard>
      {p.health && <Collapsible title="Inventário"><AdminInventory health={p.health} /></Collapsible>}
      {p.isRoot && (
        <>
          <Incidents summary={p.incidents} onGet={p.onIncidentsGet} />
          <ClaudeAccountCard
            account={p.claudeAccount} login={p.claudeLogin} onGet={p.onClaudeAccountGet} onLogout={p.onClaudeLogout}
            onLoginStart={p.onClaudeLoginStart} onLoginCode={p.onClaudeLoginCode} onLoginCancel={p.onClaudeLoginCancel}
          />
          <AdminDeckUpdate health={p.health} adminOp={p.adminOp} onCliUpdate={p.onCliUpdate} onDeckRestart={p.onDeckRestart} />
          <AdminDeckOff deck={p.health?.deck} onDeckOff={p.onDeckOff} />
          <AdminHostOps health={p.health} adminOp={p.adminOp} onEnvSet={p.onEnvSet} onEnvUnset={p.onEnvUnset} onMcpAdd={p.onMcpAdd} onMcpRemove={p.onMcpRemove} onCliInstall={p.onCliInstall} />
        </>
      )}
    </>
  );
}
