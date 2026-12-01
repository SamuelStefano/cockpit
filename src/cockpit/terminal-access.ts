import type { Caps } from '../../shared/protocol';

// The box says whether it serves this account a terminal; an older box or relay
// does not, and then only an owner/admin account had one.
export function canUseTerminal(caps: Caps | null | undefined): boolean {
  if (!caps) return false;
  if (typeof caps.canTerminal === 'boolean') return caps.canTerminal;
  return caps.role === 'root' || caps.role === 'admin';
}
