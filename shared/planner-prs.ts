import type { PlannerTask } from './planner';
import type { PrState } from './prs';

// Keys are lowercase "owner/repo#number"; server and client derive them with the same parser.
export type PlannerPrStates = Record<string, PrState>;

export const PR_KEY_RE = /^([a-z0-9][a-z0-9-]{0,38})\/(?!\.{1,2}#)([a-z0-9_.-]{1,100})#([1-9]\d{0,6})$/;

const DECK_REPO = 'samuelstefano/cockpit';
const URL_RE = /https?:\/\/[^\s<>()[\]"'`]+/g;
const PR_LINK_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?![\w-])/i;
const SHORT_RE = /(?<![\w./#-])(?:([A-Za-z0-9][A-Za-z0-9-]{0,38})\/)?([\w.-]{1,100})#([1-9]\d{0,6})(?!\w)/g;
const BARE_RE = /\bPR\s+#([1-9]\d{0,6})(?!\w)/gi;

export function taskPrRefs(task: Pick<PlannerTask, 'title' | 'description' | 'links' | 'tag'>): string[] {
  const out = new Set<string>();
  const add = (repo: string, number: string) => {
    const key = `${repo}#${number}`.toLowerCase();
    if (PR_KEY_RE.test(key)) out.add(key);
  };
  const fromUrl = (url: string) => {
    const m = PR_LINK_RE.exec(url);
    if (m) add(`${m[1]}/${m[2]}`, m[3]);
  };
  for (const l of task.links) fromUrl(l.url);
  const text = `${task.title}\n${task.description}`;
  for (const [url] of text.matchAll(URL_RE)) fromUrl(url);
  const prose = text.replace(URL_RE, ' ');
  for (const [, owner, repo, n] of prose.matchAll(SHORT_RE)) {
    if (owner) add(`${owner}/${repo}`, n);
    else if (repo.toLowerCase() === 'cockpit') add(DECK_REPO, n);
  }
  if (task.tag?.toLowerCase() === 'deck') for (const [, n] of prose.matchAll(BARE_RE)) add(DECK_REPO, n);
  return [...out];
}

// Unknown refs stay silent: "merged" is only claimed when every linked PR is known to be.
export function taskPrState(task: Parameters<typeof taskPrRefs>[0], states: PlannerPrStates): PrState | null {
  const found = taskPrRefs(task).map((k) => states[k]);
  if (!found.length) return null;
  if (found.includes('open')) return 'open';
  if (found.some((s) => !s)) return null;
  return found.includes('closed') ? 'closed' : 'merged';
}
