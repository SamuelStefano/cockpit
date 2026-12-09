import { useLayoutEffect, useMemo, useRef } from 'react';
import { htmlRunDoc } from './html-run-doc';

// Hands the file to the host frame once it says it is ready. Messages are matched
// by `source` (an opaque origin has no usable `origin`) and trigger nothing else:
// the file itself runs one frame deeper and is never listened to.
export function useHtmlRunFrame(html: string) {
  const ref = useRef<HTMLIFrameElement>(null);
  const doc = useMemo(() => htmlRunDoc(html), [html]);
  useLayoutEffect(() => {
    function onMessage(e: MessageEvent) {
      const host = ref.current?.contentWindow;
      if (!host || e.source !== host || e.data?.type !== 'deck:html-host-ready') return;
      host.postMessage({ type: 'deck:html-doc', html: doc }, '*');
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [doc]);
  return ref;
}
