import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkDeckOff, powerArgv, powerInfo, turnDeckOff, type PowerHost } from './deck-power';

const linux: PowerHost = { windows: false, env: {}, kernel: '6.8.0-generic', wslInterop: false, root: '/r' };
const wsl: PowerHost = { ...linux, kernel: '5.15.1-microsoft-standard-WSL2' };
const windows: PowerHost = { ...linux, windows: true };

describe('powerInfo', () => {
  it('is absent on a plain Linux box', () => expect(powerInfo(linux)).toBeUndefined());
  it('detects WSL from the kernel and names the distro when known', () => {
    expect(powerInfo(wsl)).toEqual({ platform: 'wsl', onCommand: 'wsl -- bash "/r/scripts/deck-power.sh" on' });
    expect(powerInfo({ ...wsl, env: { WSL_DISTRO_NAME: 'Ubuntu' } })?.onCommand).toContain('wsl -d Ubuntu --');
  });
  it('points native Windows at the PowerShell script', () => {
    expect(powerInfo(windows)).toMatchObject({ platform: 'windows' });
    expect(powerArgv('on', windows)[1]).toContain(join('/r', 'scripts', 'deck-power.ps1'));
  });
});

describe('checkDeckOff', () => {
  const info = powerInfo(wsl);
  it('refuses outside Windows/WSL', () => expect(checkDeckOff(0, true, undefined).ok).toBe(false));
  it('refuses with turns in flight unless confirmed', () => {
    expect(checkDeckOff(2, false, info).ok).toBe(false);
    expect(checkDeckOff(2, true, info).ok).toBe(true);
    expect(checkDeckOff(0, false, info).message).toContain(info!.onCommand);
  });
});

describe('turnDeckOff', () => {
  it('launches the script detached', () => {
    const dir = mkdtempSync(join(tmpdir(), 'deck-power-'));
    const child = { on: vi.fn(), unref: vi.fn() };
    const launch = vi.fn(() => child);
    turnDeckOff(wsl, launch as never, join(dir, 'power.log'));
    expect(launch).toHaveBeenCalledWith('bash', ['/r/scripts/deck-power.sh', 'off'], expect.objectContaining({ detached: true }));
    turnDeckOff(windows, launch as never, join(dir, 'power.log'));
    expect(launch).toHaveBeenLastCalledWith('conhost.exe', expect.arrayContaining(['--headless', 'off', '-Log']), expect.objectContaining({ detached: true, stdio: 'ignore' }));
    expect(child.unref).toHaveBeenCalledTimes(2);
    rmSync(dir, { recursive: true, force: true });
  });
});
