export const AUTO_RELOAD_KEY = 'cockpit.autoReload';
export const QUIET_MS = 10_000;

export interface UnsentWork {
  drafts: Record<string, string>;
  attachments: number;
}

// What a reload would destroy: an upload in flight lives only in memory, and `new-…` drafts are never restored (see persistableDrafts).
export function reloadLoses({ drafts, attachments }: UnsentWork): boolean {
  return attachments > 0 || Object.entries(drafts).some(([k, v]) => k.startsWith('new-') && !!v.trim());
}

export function hasUnsent(work: UnsentWork): boolean {
  return reloadLoses(work) || Object.values(work.drafts).some((v) => !!v.trim());
}

// Forms outside the composer keep their text only in the DOM and component
// state, so anything filled in or an open dialog holds the automatic reload.
export function domHoldsWork(doc: Document = document): boolean {
  if (doc.querySelector('[role="dialog"], [aria-modal="true"]')) return true;
  const fields = doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea, input:not([type]), input[type="text"], input[type="password"], input[type="email"], input[type="url"], input[type="number"]');
  if ([...fields].some((f) => !f.readOnly && !f.disabled && !!f.value.trim())) return true;
  return [...doc.querySelectorAll('[contenteditable="true"]')].some((el) => !!el.textContent?.trim());
}

// Once per served entry: if the reload lands on the old bundle again (rollout in
// progress, stale proxy) the tab must not loop.
export function claimAutoReload(entry: string, store: Pick<Storage, 'getItem' | 'setItem'>): boolean {
  try {
    if (store.getItem(AUTO_RELOAD_KEY) === entry) return false;
    store.setItem(AUTO_RELOAD_KEY, entry);
    return true;
  } catch {
    return false;
  }
}
