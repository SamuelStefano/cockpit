import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Written by scripts/deck-power.{sh,ps1}. Node builtins only: agent.ts loads this at boot.
export const turnedOff = (agentDir: string): boolean => existsSync(join(agentDir, 'off'));
