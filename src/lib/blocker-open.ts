export const BLOCKER_OPEN_MESSAGE = 'deck-open-blockers';
export const BLOCKER_OPEN_PARAM = 'blockers';

const listeners = new Set<() => void>();
let pending = false;

export function requestBlockersOpen(): void {
  pending = !listeners.size;
  for (const open of listeners) open();
}

export function onBlockersOpen(open: () => void): () => void {
  listeners.add(open);
  if (pending) { pending = false; open(); }
  return () => { listeners.delete(open); };
}

function captureFromLocation(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(BLOCKER_OPEN_PARAM)) return;
  url.searchParams.delete(BLOCKER_OPEN_PARAM);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  requestBlockersOpen();
}

if (typeof window !== 'undefined') {
  captureFromLocation();
  const worker = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
  worker?.addEventListener('message', (e) => { if (e.data?.type === BLOCKER_OPEN_MESSAGE) requestBlockersOpen(); });
  worker?.startMessages?.();
}
