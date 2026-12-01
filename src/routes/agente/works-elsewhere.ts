import type { TeamBot } from '../../../shared/protocol';

export const worksElsewhere = (bot: Pick<TeamBot, 'profile'>): boolean => bot.profile === 'full';
