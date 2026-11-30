import { Button, Segmented } from '../../../primitives';
import { formatSize } from '../../../../routes/equipe/file-groups';
import { NumberedText } from '../../../../routes/equipe/NumberedText';
import { HtmlRunFrame } from './HtmlRunFrame';
import { useHtmlFileView, type HtmlView } from './useHtmlFileView';

const VIEWS: { id: HtmlView; label: string }[] = [{ id: 'preview', label: 'Prévia' }, { id: 'code', label: 'Código' }];

interface HtmlFileViewProps {
  name: string;
  text: string;
  size: number;
  truncated?: boolean;
  line?: number;
}

export function HtmlFileView({ name, text, size, truncated = false, line }: HtmlFileViewProps) {
  const v = useHtmlFileView(text, line);
  const code = <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-3"><NumberedText text={text} line={line} /></div>;
  if (truncated) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <p role="status" className="px-4 pt-3 text-[13px] text-amber-300/90">
          Arquivo grande ({formatSize(size)}): só o começo chegou, então a prévia não roda. Abaixo, o código.
        </p>
        {code}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-1.5">
        <Segmented items={VIEWS} value={v.view} onChange={v.show} label="Modo do arquivo" />
        <span className="flex-1" />
        {v.running && <Button variant="ghost" size="xs" icon="square" onClick={v.stop}>Parar</Button>}
      </div>
      {v.view === 'preview' && (v.scan.blocked.length > 0 || v.scan.externalLinks) && (
        <div className="border-b border-neutral-800 px-3 py-1.5 text-[12px] text-neutral-400">
          {v.scan.blocked.length > 0 && <p className="text-amber-300/90">A prévia bloqueia: {v.scan.blocked.join(', ')}. A página pode aparecer incompleta; o Código continua disponível.</p>}
          {v.scan.externalLinks && <p>Links pra fora do arquivo não abrem na prévia. O endereço está no Código.</p>}
        </div>
      )}
      {v.view === 'code' ? code : v.nativeShell ? (
        <p role="status" className="p-6 text-center text-[13px] text-neutral-400">
          No app do iPhone a prévia fica desligada por segurança. Abra o Deck no navegador pra rodar, ou veja o Código.
        </p>
      ) : v.running ? <HtmlRunFrame html={text} title={`Prévia de ${name}`} /> : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
          <p className="max-w-sm text-[13px] text-neutral-400">
            O arquivo roda isolado, sem acesso aos dados do Deck. O bloqueio de rede não é total: rode só arquivo em que você confia.
          </p>
          <Button size="sm" icon="play" onClick={v.run}>Rodar</Button>
          <p className="max-w-sm text-[12px] text-neutral-500">Se travar, feche a aba e abra o Deck de novo: ele não roda sozinho.</p>
        </div>
      )}
    </div>
  );
}
