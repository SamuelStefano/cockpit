export const PASSEIO_STORAGE_KEY = 'deck.vila.passeio';

export const parsePasseio = (raw: string | null | undefined): boolean => raw === '1';

export const serializePasseio = (on: boolean): string => (on ? '1' : '0');

export function loadPasseio(): boolean {
  try { return parsePasseio(localStorage.getItem(PASSEIO_STORAGE_KEY)); } catch { return false; }
}

export function savePasseio(on: boolean): void {
  try { localStorage.setItem(PASSEIO_STORAGE_KEY, serializePasseio(on)); } catch { return; }
}
