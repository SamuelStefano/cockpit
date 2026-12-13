import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import { spawn, spawnSync, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync, copyFileSync, realpathSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Este script manda SIGKILL. O teste roda SEMPRE em REDEPLOY_DRY_RUN: ele lista os
// alvos e sai, então nem o backend real do Samuel nem os iscas morrem aqui.
// The script runs from a COPY in a temp checkout, never from this repo: its ROOT
// is the directory above the script, and from the live checkout the real Deck
// backend is a valid target — only the DRY_RUN guards stood between `npm test`
// and a SIGKILL. From the copy, ROOT is the temp dir and nothing live can match.
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), 'redeploy.sh');
const ROOT = realpathSync(mkdtempSync(`${tmpdir()}/redeploy-root-`));
mkdirSync(`${ROOT}/scripts`);
copyFileSync(SRC, `${ROOT}/scripts/redeploy.sh`);
const SCRIPT = `${ROOT}/scripts/redeploy.sh`;
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

const kids: ChildProcess[] = [];
afterEach(() => { for (const k of kids.splice(0)) k.kill('SIGKILL'); });

// Isca viva com argv/cwd controlados, pra o filtro ter o que aceitar e recusar.
// `sh -c cmd nome` põe `nome` no argv como ARGUMENTO INTEIRO ($0) — é a forma do
// inner real (`tsx server/index.ts`).
function iscaArgumento(script: string, cwd: string): number {
  const c = spawn('sh', ['-c', 'sleep 30', script], { cwd, stdio: 'ignore' });
  kids.push(c);
  return c.pid!;
}

// Aqui o caminho vive DENTRO de um argumento maior — como num `git commit -m` ou
// num turno do agente que cita o arquivo.
function iscaMencao(script: string, cwd: string): number {
  const c = spawn('sh', ['-c', `sleep 30 # blá ${script} blá`], { cwd, stdio: 'ignore' });
  kids.push(c);
  return c.pid!;
}

const alvos = (): string => execFileSync('bash', [SCRIPT], {
  env: { ...process.env, REDEPLOY_DRY_RUN: '1' }, encoding: 'utf8',
});

describe('redeploy: escolha de alvos', () => {
  it('mata o inner deste checkout', () => {
    const pid = iscaArgumento('server/index.ts', ROOT);
    expect(alvos()).toContain(String(pid));
  });

  // Todos os oito worktrees rodam `tsx server/index.ts` — argv relativo e IDÊNTICO.
  // O cwd é o único discriminador; sem ele um redeploy aqui derrubava os vizinhos.
  it('preserva um inner de outro checkout', () => {
    const outro = mkdtempSync(`${tmpdir()}/cockpit-wt-`);
    try {
      const pid = iscaArgumento('server/index.ts', outro);
      expect(alvos()).not.toContain(String(pid));
    } finally {
      rmSync(outro, { recursive: true, force: true });
    }
  });

  // `pgrep -f` casa a linha INTEIRA: um `git commit -m "fix server/index.ts"` ou um
  // turno do agente com esse texto no prompt entrava na lista e levava SIGKILL.
  it('preserva processo que só MENCIONA o caminho dentro de um argumento maior', () => {
    const pid = iscaMencao('server/index.ts', ROOT);
    expect(alvos()).not.toContain(String(pid));
  });

  it('preserva o agente ao mirar o backend e vice-versa', () => {
    const backend = iscaArgumento('server/index.ts', ROOT);
    const agente = iscaArgumento('server/agent.ts', ROOT);
    const out = alvos();
    const linha = (label: string) => out.split('\n').find((l) => l.includes(`${label}:`)) ?? '';
    expect(linha('backend')).toContain(String(backend));
    expect(linha('backend')).not.toContain(String(agente));
    expect(linha('agente')).toContain(String(agente));
    expect(linha('agente')).not.toContain(String(backend));
  });

  it('não se mata: o próprio redeploy tem o padrão no argv', () => {
    expect(alvos()).not.toMatch(/DRY RUN, mataria:.*\b0\b/);
    expect(() => alvos()).not.toThrow();
  });
});

// deploy-when-idle saw an idle, clean main before a build that takes a while. The
// guarded path runs from a copy committed in a scratch git repo, with a stub build
// writing into the staging dir and TMPDIR inside the scratch dir: nothing here
// touches this checkout's dist/ or the real Deck.
describe('redeploy: última olhada depois do build', () => {
  let base = '';
  let repo = '';
  const git = (...a: string[]) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
  const dist = () => readFileSync(`${repo}/dist/index.html`, 'utf8');
  const builds = () => (existsSync(`${base}/builds`) ? readFileSync(`${base}/builds`, 'utf8').length : 0);

  beforeEach(() => {
    base = realpathSync(mkdtempSync(`${tmpdir()}/redeploy-guard-`));
    repo = `${base}/repo`;
    mkdirSync(`${repo}/scripts`, { recursive: true });
    mkdirSync(`${base}/tmp`);
    execFileSync('git', ['init', '-q', '-b', 'main', repo]);
    copyFileSync(SRC, `${repo}/scripts/redeploy.sh`);
    writeFileSync(`${repo}/.gitignore`, 'dist/\n');
    git('add', '.');
    git('commit', '-qm', 'v1');
    mkdirSync(`${repo}/dist`);
    writeFileSync(`${repo}/dist/index.html`, 'old');
    writeFileSync(`${base}/during.sh`, '');
    writeFileSync(`${base}/build.sh`, `printf x >> "${base}/builds"\nbash "${base}/during.sh"\necho new > "$1/index.html"\n`);
  });
  afterEach(() => rmSync(base, { recursive: true, force: true }));

  const check = (body: string) => {
    const f = `${base}/busy-${Math.random().toString(36).slice(2)}.sh`;
    writeFileSync(f, body);
    return f;
  };
  const idle = () => check('true\n');
  const during = (body: string) => writeFileSync(`${base}/during.sh`, body);
  const run = (busy: string) => spawnSync('bash', [`${repo}/scripts/redeploy.sh`], {
    env: { ...process.env, TMPDIR: `${base}/tmp`, REDEPLOY_DRY_RUN: '1', REDEPLOY_BUILD: `${base}/build.sh`, REDEPLOY_BUSY_CHECK: busy },
    encoding: 'utf8',
  });
  const bait = () => {
    const c = spawn('sh', ['-c', 'sleep 30', 'server/index.ts'], { cwd: repo, stdio: 'ignore' });
    kids.push(c);
    return c.pid!;
  };

  it('an idle box swaps dist/ and goes on to the restart', () => {
    const pid = bait();
    const r = run(idle());
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(String(pid));
    expect(dist()).toBe('new\n');
  });

  it('a turn that started meanwhile skips the restart with 75 and leaves dist/ alone', () => {
    const pid = bait();
    const r = run(check("echo 'claude -p pid 42'\n"));
    expect(r.status).toBe(75);
    expect(r.stdout).toContain('restart adiado');
    expect(r.stdout).not.toContain(String(pid));
    expect(dist()).toBe('old');
  });

  it('a missing check is busy, not idle', () => {
    const r = run(`${base}/nope.sh`);
    expect(r.status).toBe(75);
    expect(r.stdout).toContain('checagem de ocupado falhou');
    expect(dist()).toBe('old');
  });

  it('a check that fails without output is busy, not idle', () => {
    const r = run(check('exit 1\n'));
    expect(r.status).toBe(75);
    expect(r.stdout).toContain('checagem de ocupado falhou (exit 1');
    expect(dist()).toBe('old');
  });

  it.each([
    ['a branch switch', 'git -C "$R" checkout -qb fix/incidente-x\n', "HEAD em 'fix/incidente-x'"],
    ['a dirty tree', 'echo edit > "$R/f.txt"\n', 'tree sujo depois do build'],
    ['a new HEAD', 'git -C "$R" -c user.name=t -c user.email=t@t commit -q --allow-empty -m v2\n', 'HEAD mudou durante o build'],
  ])('%s during the build skips the restart with 75', (_name, body, why) => {
    const pid = bait();
    during(`R="${repo}"\n${body}`);
    const r = run(idle());
    expect(r.status).toBe(75);
    expect(r.stdout).toContain(why);
    expect(r.stdout).not.toContain(String(pid));
    expect(dist()).toBe('old');
  });

  it('a checkout that is not a clean main is not even built', () => {
    git('checkout', '-qb', 'fix/incidente-y');
    const r = run(idle());
    expect(r.status).toBe(75);
    expect(builds()).toBe(0);
  });

  it('an edit built during a deferred run never reaches dist/ on the retry', () => {
    writeFileSync(`${base}/build.sh`, `printf x >> "${base}/builds"\nbash "${base}/during.sh"\ncat "${repo}/src.txt" > "$1/index.html" 2>/dev/null || echo new > "$1/index.html"\n`);
    during(`echo unreviewed > "${repo}/src.txt"\n`);
    expect(run(check("echo 'claude -p pid 42'\n")).status).toBe(75);
    rmSync(`${repo}/src.txt`);
    during('');
    expect(run(idle()).status).toBe(0);
    expect(builds()).toBe(2);
    expect(dist()).toBe('new\n');
  });

  it('a directory planted under the old predictable name is not used', () => {
    const key = execFileSync('cksum', { input: repo, encoding: 'utf8' }).split(' ')[0];
    const planted = `${base}/tmp/deck-dist-${key}-${git('rev-parse', 'HEAD')}`;
    mkdirSync(planted);
    writeFileSync(`${planted}/index.html`, 'planted');
    expect(run(idle()).status).toBe(0);
    expect(builds()).toBe(1);
    expect(dist()).toBe('new\n');
    // Another run's directory is not ours to delete either.
    expect(readdirSync(`${base}/tmp`)).toEqual([planted.slice(`${base}/tmp/`.length)]);
  });

  it.each([
    ['a swap', '', "true\n", 0],
    ['a deferred restart', '', "echo busy\n", 75],
    ['a failed build', 'exit 1\n', "true\n", 0],
    ['a TERM during the build', 'kill -TERM $PPID\n', "true\n", 143],
  ])('%s leaves no build directory behind', (_name, body, busy, status) => {
    writeFileSync(`${base}/build.sh`, `echo new > "$1/index.html"\n${body}`);
    expect(run(check(busy)).status).toBe(status);
    expect(readdirSync(`${base}/tmp`)).toEqual([]);
  });
});
