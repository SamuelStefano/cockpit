import { Conexoes } from './lazyRoutes';
import type { SettingsPages } from '../routes/Configuracoes';
import type { useCockpit } from '../useCockpit';
import { ManageProviders, ManageTools } from '../routes/conexoes/Manage';
import { VaultPanel } from '../components/vault/VaultPanel';
import { navigateTo } from '../lib/route-nav';

interface Args {
  cockpit: ReturnType<typeof useCockpit>;
  connected: boolean;
  isAdmin: boolean;
  isRoot: boolean;
  onOpenAgentChat: (model: string) => void;
}

// Conexões stays admin-only: settingsSections already hides it from a student.
export function settingsPages({ cockpit: c, connected, isAdmin, isRoot, onOpenAgentChat }: Args): SettingsPages {
  const manage = { agents: c.agents, onMcpsGet: c.onMcpsGet, term: c.term, models: c.models, isRoot, onOpenAgentChat };
  return {
    conexoes: isAdmin ? (
      <Conexoes connected={connected} items={c.connections} loaded={c.connectionsLoaded} bots={c.bots}
        mcpsState={c.mcps} mcpsBusy={c.mcpsBusy} onGet={c.onConnectionsGet} onGo={navigateTo}
        probe={{ probeResult: c.probeResult, probeBusy: c.probeBusy, onProviderProbe: c.onProviderProbe, onProviderProbeReset: c.onProviderProbeReset }}
        manage={{ provedores: <ManageProviders {...manage} />, ferramentas: <ManageTools {...manage} />, chaves: isRoot ? <VaultPanel api={c} /> : undefined }} />
    ) : undefined,
  };
}
