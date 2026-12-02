import { fixture } from './monitor-modal-fixture';

export function useBotMonitor() {
  return fixture(new URLSearchParams(location.search).get('view') ?? 'open');
}
