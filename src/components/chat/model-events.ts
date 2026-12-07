// Fired by the ⌘. shortcut (useChatInput) to open the model sheet from the keyboard.
export const OPEN_MODEL_EVENT = 'deck:open-model';

// Fired by /usage and /cost. A listener that can show the usage popover calls preventDefault;
// unhandled (e.g. inside the desktop shell, with no header ring) the chat falls back to the settings page.
export const OPEN_USAGE_EVENT = 'deck:open-usage';
export function requestUsage(): boolean {
  const e = new Event(OPEN_USAGE_EVENT, { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}
export function onUsageRequest(open: () => void): () => void {
  const h = (e: Event) => { e.preventDefault(); open(); };
  window.addEventListener(OPEN_USAGE_EVENT, h);
  return () => window.removeEventListener(OPEN_USAGE_EVENT, h);
}
