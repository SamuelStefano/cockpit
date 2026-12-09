import { Button, SkeletonCards } from '../../components/primitives';
import { DELIVERABLES_KEY } from '../../cockpit/useDeliverables';
import { BotFileRow } from '../equipe/BotFileRow';
import { FilePreviewBody } from '../equipe/FilePreviewBody';
import type { BotFilesApi } from '../equipe/equipe-props';
import { useBotFilesTab } from '../equipe/useBotFilesTab';

export function Deliverables({ api, connected }: { api: BotFilesApi; connected: boolean }) {
  const t = useBotFilesTab(DELIVERABLES_KEY, api, connected);
  const files = t.groups.flatMap((g) => g.items);
  return (
    <section aria-label="~/entregas" className="mt-6 overflow-hidden rounded-2xl border border-(--border) bg-neutral-900/60">
      <div className="flex items-center gap-2 border-b border-(--border) px-3 py-2.5">
        <h2 className="font-mono text-[13px] font-medium text-(--text-strong)">~/entregas</h2>
        <span className="min-w-0 flex-1 text-[12px] text-(--text-muted)">somente leitura</span>
        <Button variant="ghost" size="xs" icon="rotate" onClick={t.refresh} disabled={!connected}>Atualizar</Button>
      </div>
      {t.error && <p role="alert" className="px-3 pt-2 text-[13px] text-red-400/90">{t.error}</p>}
      {!t.loaded ? <div className="p-3"><SkeletonCards /></div>
        : !files.length ? (!t.error && <p className="p-4 text-[13px] text-(--text-muted)">Nenhum arquivo em ~/entregas.</p>)
        : <div className="scroll-thin max-h-[40vh] overflow-y-auto p-2">{files.map((f) => <BotFileRow key={f.path} file={f} onOpen={t.open} />)}</div>}
      {t.openPath && (
        <div className="border-t border-(--border)">
          <div className="flex items-center gap-1 px-3 py-2.5">
            <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-(--text-strong)" title={t.openPath}>{t.openPath}</span>
            <Button variant="ghost" size="sm" onClick={t.close}>Fechar</Button>
          </div>
          <div className="p-3 pt-0"><FilePreviewBody path={t.openPath} data={t.openData} /></div>
        </div>
      )}
    </section>
  );
}
