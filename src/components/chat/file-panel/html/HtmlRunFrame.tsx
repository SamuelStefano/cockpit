import { HTML_RUN_ALLOW, HTML_RUN_SANDBOX, HTML_RUN_SRC } from './html-run-doc';
import { useHtmlRunFrame } from './useHtmlRunFrame';

export function HtmlRunFrame({ html, title }: { html: string; title: string }) {
  const ref = useHtmlRunFrame(html);
  return (
    <iframe ref={ref} title={title} src={HTML_RUN_SRC} sandbox={HTML_RUN_SANDBOX} allow={HTML_RUN_ALLOW}
      referrerPolicy="no-referrer" className="block h-full min-h-0 w-full flex-1 border-0 bg-white" />
  );
}
