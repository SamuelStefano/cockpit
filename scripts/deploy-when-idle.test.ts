import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs a COPY of the script against a scratch git repo, a scratch HOME and stub
// busy/redeploy scripts: the real checkout, the real ~/.cockpit and the real Deck
// are never touched.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), 'deploy-when-idle.sh');

let root = '';
let home = '';
let repo = '';
const cockpit = () => join(home, '.cockpit');
const holdFile = () => join(cockpit(), 'deploy-hold.json');
const waitFile = () => join(cockpit(), 'deploy-wait');
const logText = () => (existsSync(join(cockpit(), 'deploy-when-idle.log')) ? readFileSync(join(cockpit(), 'deploy-when-idle.log'), 'utf8') : '');
const git = (...args: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim();
const busy = (on: boolean) => (on ? writeFileSync(join(root, 'busy'), '1') : rmSync(join(root, 'busy'), { force: true }));
const nowS = () => Math.floor(Date.now() / 1000);

function commit(msg: string): void {
  writeFileSync(join(repo, 'f.txt'), msg);
  git('add', '.');
  git('commit', '-qm', msg);
}

function run(env: Record<string, string> = {}): Promise<number> {
  const c = spawn('bash', [join(root, 'deploy-when-idle.sh')], {
    env: {
      PATH: process.env.PATH!, HOME: home,
      DEPLOY_REPO: repo, DEPLOY_LOCK: join(root, 'lock'),
      BOX_BUSY: join(root, 'busy.sh'), REDEPLOY: join(root, 'redeploy.sh'),
      STEP: '1', MAX_WAIT: '2', HOLD_AFTER: '900', HOLD_MAX: '600', HOLD_COOLDOWN: '1800',
      ...env,
    },
    stdio: 'ignore',
  });
  return new Promise((ok) => c.on('exit', (code) => ok(code ?? -1)));
}

const waitFor = async (cond: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('deploy-when-idle.sh · deploy hold', { timeout: 20_000 }, () => {
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'deck-dwi-')));
    home = join(root, 'home');
    repo = join(root, 'repo');
    mkdirSync(cockpit(), { recursive: true });
    mkdirSync(repo);
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    commit('v1');
    copyFileSync(SRC, join(root, 'deploy-when-idle.sh'));
    writeFileSync(join(root, 'busy.sh'), `[ -e "${join(root, 'busy')}" ] && echo "claude -p pid 1"\nexit 0\n`);
    writeFileSync(join(root, 'redeploy.sh'), `echo "check=$REDEPLOY_BUSY_CHECK" > "${join(root, 'redeployed')}"\ngit -C "${repo}" rev-parse HEAD > "${join(cockpit(), 'running-commit')}"\n`);
    writeFileSync(join(cockpit(), 'running-commit'), 'old-version\n');
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('holds once the version waited long enough, redeploys when the turns drain, then releases', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    busy(true);
    const done = run();
    await waitFor(() => existsSync(holdFile()));
    const until = JSON.parse(readFileSync(holdFile(), 'utf8')).until as number;
    expect(until - Date.now()).toBeGreaterThan(590_000);
    expect(until - Date.now()).toBeLessThanOrEqual(600_000);
    busy(false);
    expect(await done).toBe(0);
    expect(existsSync(holdFile())).toBe(false);
    expect(readFileSync(join(root, 'redeployed'), 'utf8')).toContain(`check=${join(root, 'busy.sh')}`);
    const log = logText();
    expect(log).toMatch(/armado em \w+; esperando a box ficar ociosa \(teto 2s\)/);
    expect(log).toMatch(/segurando bots e crons por até 600s; \w+ espera há 10\d\ds/);
    expect(log).toMatch(/box ociosa aos \d+s; redeployando \w+/);
    expect(log).toContain('liberando bots e crons: redeploy de');
  });

  it('a window that fails releases at its deadline and does not hold again for the cooldown', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    busy(true);
    expect(await run({ HOLD_MAX: '2', MAX_WAIT: '1' })).toBe(0);
    expect(existsSync(holdFile())).toBe(false);
    expect(logText()).toContain('liberando bots e crons: janela de 2s fechou com turno em voo; sem nova espera por 1800s');
    const [, , cool] = readFileSync(waitFile(), 'utf8').trim().split(' ');
    expect(Number(cool)).toBeGreaterThanOrEqual(nowS() + 1790);

    await run({ HOLD_MAX: '2', MAX_WAIT: '2' });
    expect(logText().match(/segurando/g)).toHaveLength(1);
  });

  it('a hold left by a dead run is released by the next one and starts the cooldown', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    writeFileSync(holdFile(), JSON.stringify({ until: Date.now() - 5_000, since: Date.now() - 605_000, target: 'abc' }));
    busy(true);
    await run({ MAX_WAIT: '1' });
    expect(existsSync(holdFile())).toBe(false);
    expect(logText()).toContain('fechou com turno em voo');
    expect(logText()).not.toContain('segurando');
  });

  it('a newer commit keeps the waiting clock; a deploy resets it', async () => {
    busy(true);
    await run({ MAX_WAIT: '1' });
    const since = readFileSync(waitFile(), 'utf8').split(' ')[1];
    await new Promise((r) => setTimeout(r, 1100));
    commit('v2');
    await run({ MAX_WAIT: '1' });
    expect(readFileSync(waitFile(), 'utf8').split(' ')[1]).toBe(since);

    writeFileSync(join(cockpit(), 'running-commit'), `${git('rev-parse', 'HEAD~1')}\n`);
    await run({ MAX_WAIT: '1' });
    expect(Number(readFileSync(waitFile(), 'utf8').split(' ')[1])).toBeGreaterThan(Number(since));
  });

  it('never holds when switched off or when nothing is pending', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    busy(true);
    await run({ DECK_DEPLOY_HOLD: '0', MAX_WAIT: '2' });
    expect(logText()).not.toContain('segurando');

    writeFileSync(join(cockpit(), 'running-commit'), `${git('rev-parse', 'HEAD')}\n`);
    writeFileSync(waitFile(), `${git('rev-parse', 'HEAD')} ${nowS() - 1000} 0\n`);
    await run({ MAX_WAIT: '2' });
    expect(logText()).not.toContain('segurando');
  });

  it('does not hold while the tree is dirty', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    writeFileSync(join(repo, 'f.txt'), 'editing');
    busy(true);
    await run({ MAX_WAIT: '2' });
    expect(logText()).not.toContain('segurando');
  });

  it.each([
    ['missing', (): void => rmSync(join(root, 'busy.sh'))],
    ['failing without output', (): void => writeFileSync(join(root, 'busy.sh'), 'exit 1\n')],
  ])('a %s busy check never redeploys nor holds', async (_name, breakCheck) => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    breakCheck();
    expect(await run({ MAX_WAIT: '2' })).toBe(0);
    expect(existsSync(join(root, 'redeployed'))).toBe(false);
    expect(existsSync(holdFile())).toBe(false);
    expect(logText().match(/checagem de ocupado falhou/g)).toHaveLength(1);
    expect(logText()).not.toContain('box ociosa');
  });

  it('a 75 from redeploy keeps waiting instead of finishing', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    writeFileSync(join(root, 'redeploy.sh'), `printf x >> "${join(root, 'tries')}"\nexit 75\n`);
    expect(await run({ MAX_WAIT: '2' })).toBe(0);
    expect(logText()).toContain('restart adiado, seguindo em espera');
    expect(logText()).not.toContain('redeploy terminou');
  });

  it('DECK_DEPLOY_HOLD is read in any case, like the backend', async () => {
    writeFileSync(waitFile(), `old-version ${nowS() - 1000} 0\n`);
    busy(true);
    await run({ DECK_DEPLOY_HOLD: ' OFF ', MAX_WAIT: '2' });
    expect(logText()).not.toContain('segurando');
  });
});
