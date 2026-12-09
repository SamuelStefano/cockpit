import type { DeckPowerInfo } from '../../shared/protocol';

export const WSLCONFIG_SNIPPET = `[wsl2]
memory=4GB

[experimental]
autoMemoryReclaim=gradual`;

const block = 'mt-1 select-all overflow-x-auto whitespace-pre-wrap wrap-anywhere rounded-lg bg-neutral-950 p-2 font-mono text-[12px] text-neutral-200';

export function DeckOffHelp({ power }: { power: DeckPowerInfo }) {
  return (
    <div className="flex flex-col gap-3 text-[12px] text-neutral-500">
      <div>
        Ligar de novo (no {power.platform === 'wsl' ? 'PowerShell do Windows' : 'PowerShell desta máquina'}):
        <pre className={block}>{power.onCommand}</pre>
      </div>
      {power.platform === 'wsl' && (
        <div>
          Depois de desligar, rode <code className="font-mono text-neutral-300">wsl --shutdown</code> para liberar a memória. Sugestão para
          o arquivo <code className="font-mono text-neutral-300">%UserProfile%\.wslconfig</code> (o Deck não altera esse arquivo; ajuste
          a memória para 4GB ou 1/4 da RAM do PC):
          <pre className={block}>{WSLCONFIG_SNIPPET}</pre>
        </div>
      )}
    </div>
  );
}
