import type { Route } from '../../useRoute';
import type { IconName } from '../primitives';
import type { Caps } from '../../../shared/protocol';

// The account role as far as navigation goes. Default-deny: no caps yet = student.
export type NavRole = 'root' | 'admin' | 'student';

export function navRole(role: Caps['role'] | undefined): NavRole {
  if (role === 'root') return 'root';
  if (role === 'admin') return 'admin';
  return 'student';
}

// `student`: what a non-admin is shown. The chat (with the default agent) is their home; the rest
// is either refused by the server (STUDENT_ALLOWED) or useless without a terminal.
// `root`: the owner only — the server refuses its frames to anyone else
// (shared/root-frames.ts).
export interface NavItem {
  to: Route;
  label: string;
  icon: IconName;
  student?: true;
  root?: true;
  // Listed in the account menu, in this order (the rest stays reachable by ⌘K and by URL); `tile` is the coloured square behind the icon.
  side?: true;
  // Listed in the account menu for root only, while any admin still opens the route by URL.
  sideRoot?: true;
  tile?: string;
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Chat', icon: 'message', student: true },
  { to: '/equipe', label: 'Pedidos', icon: 'users' },
  { to: '/canvas', label: 'Canvas', icon: 'grip' },
  { to: '/base', label: 'Base', icon: 'layers' },
  { to: '/prs', label: 'Pull requests', icon: 'gitPullRequest', student: true, side: true, tile: 'bg-orange-500/20 text-orange-300' },
  { to: '/pontos', label: 'Pontos', icon: 'star', root: true, side: true, tile: 'bg-green-500/20 text-green-300' },
  { to: '/graph', label: 'Graph', icon: 'globe', side: true, sideRoot: true, tile: 'bg-cyan-500/20 text-cyan-300' },
  { to: '/agentes', label: 'Agentes', icon: 'users', student: true },
  { to: '/agentes/loja', label: 'Loja', icon: 'tag' },
  { to: '/equipe/rotinas', label: 'Rotinas', icon: 'clock' },
  { to: '/equipe/memoria', label: 'Memória', icon: 'brain' },
  { to: '/equipe/mundo', label: 'Vila', icon: 'globe' },
  { to: '/equipe/conversas', label: 'Conversas', icon: 'message' },
  { to: '/biblioteca', label: 'Biblioteca', icon: 'book' },
  { to: '/configuracoes', label: 'Configurações', icon: 'sliders', student: true },
];

// Page title for a route: the exact entry, else the longest entry it lives under.
export function navLabel(route: Route): string | undefined {
  const hit = NAV.find((n) => n.to === route)
    ?? NAV.filter((n) => n.to !== '/' && route.startsWith(`${n.to}/`)).sort((a, b) => b.to.length - a.to.length)[0];
  return hit?.label;
}

export function navFor(role: NavRole) {
  if (role === 'root') return NAV;
  if (role === 'admin') return NAV.filter((n) => !n.root);
  return NAV.filter((n) => n.student);
}

// Where root/admin land when the app opens on the bare URL.
export const TEAM_HOME: Route = '/equipe';

export const STUDENT_HOME: Route = '/';

// Where a non-admin lands: the home chat. A route outside their menu always goes there. null = stay.
export function studentRedirect(route: Route): Route | null {
  return NAV.some((n) => n.to === route && n.student) ? null : STUDENT_HOME;
}

// Where a role that opened a URL outside its menu goes. Root is never moved; /ds
// (the design-system gallery) stays reachable by URL for admins.
export function roleRedirect(role: NavRole, route: Route): Route | null {
  if (role === 'student') return studentRedirect(route);
  if (role === 'admin' && NAV.some((n) => n.to === route && n.root)) return '/';
  return null;
}
