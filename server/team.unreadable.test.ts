import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const file = join(mkdtempSync(join(tmpdir(), 'deck-team-bad-')), 'team.json');
process.env.COCKPIT_TEAM = file;
vi.mock('./ws/incidents', () => ({ recordIncident: vi.fn() }));

import { getTeamSync } from './team';
import { recordIncident } from './ws/incidents';

describe('getTeamSync', () => {
  it('stays silent when missing and reports a corrupt file once per hour, without its content', () => {
    vi.useFakeTimers();
    expect(getTeamSync()).toEqual([]);
    expect(recordIncident).not.toHaveBeenCalled();
    writeFileSync(file, 'secret{');
    expect(getTeamSync()).toEqual([]);
    getTeamSync();
    expect(vi.mocked(recordIncident).mock.calls).toEqual([[{ kind: 'team-unreadable', sessionKey: '-', detail: 'team.json: invalid-json' }]]);
    vi.advanceTimersByTime(3600_000);
    writeFileSync(file, '{}');
    getTeamSync();
    expect(recordIncident).toHaveBeenLastCalledWith(expect.objectContaining({ detail: 'team.json: not-a-list' }));
    vi.useRealTimers();
  });
});
