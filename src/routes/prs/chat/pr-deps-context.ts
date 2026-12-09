import { createContext } from 'react';
import type { PrActionDeps } from '../usePrActions';

// What the chat header needs to offer PR actions without threading four props
// through Chat. Absent (tests) means no PR button at all. Every role gets it; the PRs
// come from the gh login of the box the account is on. Merge is admin-only (ws/authz.ts).
export interface ChatPrDeps extends PrActionDeps { onAllPrs: () => void; connected: boolean; canMerge: boolean }

export const ChatPrDepsContext = createContext<ChatPrDeps | null>(null);
