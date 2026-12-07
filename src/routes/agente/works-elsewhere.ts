import type { TeamBot } from '../../../shared/protocol';

// Only an admin turn of a full-profile agent leaves the workspace folder (server/engine/claude.ts: agent clone, opts.cwd or CONFIG.workdir).
// Students are forced to the restricted profile (server/ws/student-team.ts), which stays inside it.
export const worksElsewhere = (bot: Pick<TeamBot, 'profile'>, isAdmin: boolean): boolean => isAdmin && bot.profile === 'full';
