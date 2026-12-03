import { agentDir, checkBootAfterUpdate, realBootDeps, realFs } from './self-update-boot';
import { noteBoot } from './agent-diag';
import { ensureHome } from './platform';
import { turnedOff } from './deck-off-marker';

// Entry point of the relay agent (`tsx server/agent.ts`, the path installed units
// run). Kept free of app imports: ESM links the whole static graph before running
// any of it, so a self-update that broke any module must still find this check
// running first. The agent itself lives in agent-main.ts.

const LOCAL_ONLY = /^--(pair(=|$)|enroll-device$|devices$|revoke-device=|git-credential$)/;

if (process.argv[1]?.endsWith('agent.ts')) {
  ensureHome();
  const local = process.argv.slice(2).some((a) => LOCAL_ONLY.test(a));
  if (!local && turnedOff(agentDir())) {
    console.error('[agent] this machine was turned off (deck-power on turns it back on)');
    process.exit(0);
  }
  if (!local) {
    noteBoot(realFs, agentDir(), checkBootAfterUpdate(realBootDeps(process.cwd()), agentDir()));
  }
  import('./agent-main')
    .then((m) => m.main())
    .catch((e) => { console.error('[agent] failed to load:', e); process.exit(1); });
}
