import { describe, it, expect, vi } from 'vitest';
import { generateKeyPairSync, sign as edSign } from 'node:crypto';
import { validateClaims, verifyAgentSignature, makeChallenge, makeEmailGate, TransientLookupError, isEd25519Spki } from './verify';
import { parseRootEmails } from '../../shared/identity';

const ISS = 'https://proj.supabase.co/auth/v1';
const NOW = 1_800_000_000;

describe('validateClaims', () => {
  const roots = parseRootEmails('boss@dfl.com');
  // email_verified é pré-requisito dos papéis privilegiados (o cadastro é aberto e o
  // root sai do claim `email`), então a base dos testes já vem verificada.
  const base = { iss: ISS, sub: 'uid-1', email: 'alice@dfl.com', aud: 'authenticated', exp: NOW + 3600 };

  it('accepts a well-formed token and resolves the account role', () => {
    const id = validateClaims(base, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true });
    expect(id).toEqual({ accountId: 'uid-1', email: 'alice@dfl.com', role: 'fellow', expMs: (NOW + 3600) * 1000 });
  });

  it('derives root from the env allowlist', () => {
    const id = validateClaims({ ...base, email: 'boss@dfl.com' }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true });
    expect(id?.role).toBe('root');
  });

  it('rejects a wrong issuer', () => {
    expect(validateClaims({ ...base, iss: 'https://evil/' }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true })).toBeNull();
  });

  it('rejects a missing authenticated audience', () => {
    expect(validateClaims({ ...base, aud: 'anon' }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true })).toBeNull();
  });

  it('rejects an expired token', () => {
    expect(validateClaims({ ...base, exp: NOW - 1 }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true })).toBeNull();
  });

  it('rejects a token missing sub or email', () => {
    expect(validateClaims({ ...base, sub: undefined }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true })).toBeNull();
    expect(validateClaims({ ...base, email: undefined }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true })).toBeNull();
  });

  it('accepts an array audience that includes authenticated', () => {
    const id = validateClaims({ ...base, aud: ['authenticated', 'other'] }, { iss: ISS, nowSec: NOW, rootEmails: roots, isAdmin: false, emailConfirmed: true });
    expect(id?.accountId).toBe('uid-1');
  });
});

describe('verifyAgentSignature (Ed25519)', () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const challenge = makeChallenge();
  const sigB64 = edSign(null, Buffer.from(challenge), privateKey).toString('base64');

  it('accepts a valid signature over the challenge', () => {
    expect(verifyAgentSignature(pubB64, challenge, sigB64)).toBe(true);
  });

  it('rejects a signature over a different challenge', () => {
    expect(verifyAgentSignature(pubB64, makeChallenge(), sigB64)).toBe(false);
  });

  it('rejects a signature from a different key', () => {
    const other = generateKeyPairSync('ed25519');
    const otherSig = edSign(null, Buffer.from(challenge), other.privateKey).toString('base64');
    expect(verifyAgentSignature(pubB64, challenge, otherSig)).toBe(false);
  });

  it('returns false (never throws) on garbage input', () => {
    expect(verifyAgentSignature('not-a-key', challenge, sigB64)).toBe(false);
    expect(verifyAgentSignature(pubB64, challenge, 'not-a-sig')).toBe(false);
  });

  it('makeChallenge yields distinct values', () => {
    expect(makeChallenge()).not.toBe(makeChallenge());
  });
});

describe('privileged roles need the server-side confirmation', () => {
  const base = { iss: ISS, sub: 'uid-1', email: 'boss@dfl.com', aud: 'authenticated', exp: NOW + 3600 };
  const opts = { iss: ISS, nowSec: NOW, rootEmails: parseRootEmails('boss@dfl.com'), isAdmin: true };

  it('ignores every email_verified claim in the token', () => {
    const forged = { ...base, email_verified: true, user_metadata: { email_verified: true } };
    expect(validateClaims(forged, { ...opts, emailConfirmed: false })?.role).toBe('fellow');
    expect(validateClaims(base, { ...opts, emailConfirmed: true })?.role).toBe('root');
  });
});

describe('makeEmailGate', () => {
  const answers = (...list: Array<string | null | Error>) => async () => {
    const next = list.shift();
    if (next instanceof Error) throw next;
    return next ?? null;
  };

  it('accepts only the confirmed address that matches', async () => {
    expect(await makeEmailGate(answers('Boss@dfl.com'), () => 0)('u', 'boss@dfl.com')).toBe(true);
    expect(await makeEmailGate(answers('other@dfl.com'), () => 0)('u', 'boss@dfl.com')).toBe(false);
    expect(await makeEmailGate(answers(null), () => 0)('u', 'boss@dfl.com')).toBe(false);
    expect(await makeEmailGate(undefined, () => 0)('u', 'boss@dfl.com')).toBe(false);
  });

  it('keeps the last confirmation through a failed lookup, for 10 minutes, per account', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let now = 0;
    const down = new TransientLookupError('503');
    const gate = makeEmailGate(answers('a@x', down, down, down), () => now);
    expect(await gate('u', 'a@x')).toBe(true);
    expect(await gate('u', 'a@x')).toBe(true);
    expect(await gate('other', 'a@x')).toBe(false);
    now = 10 * 60_000;
    expect(await gate('u', 'a@x')).toBe(false);
  });

  it('denies and forgets on any other error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const gate = makeEmailGate(answers('a@x', new Error('401'), new TransientLookupError('503')), () => 0);
    expect(await gate('u', 'a@x')).toBe(true);
    expect(await gate('u', 'a@x')).toBe(false);
    expect(await gate('u', 'a@x')).toBe(false);
  });

  it('forgets an account the server says is no longer confirmed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const gate = makeEmailGate(answers('a@x', null, new TransientLookupError('503')), () => 0);
    expect(await gate('u', 'a@x')).toBe(true);
    expect(await gate('u', 'a@x')).toBe(false);
    expect(await gate('u', 'a@x')).toBe(false);
  });
});

describe('isEd25519Spki', () => {
  it('accepts an Ed25519 SPKI and rejects anything else', () => {
    const ed = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
    expect(isEd25519Spki(ed)).toBe(true);
    expect(isEd25519Spki(ec)).toBe(false);
    expect(isEd25519Spki('not-a-key')).toBe(false);
    expect(isEd25519Spki('')).toBe(false);
  });
});

describe('root pinned by user id', () => {
  const base = { iss: ISS, sub: 'uid-root', email: 'boss@dfl.com', aud: 'authenticated', exp: NOW + 3600 };
  const opts = { iss: ISS, nowSec: NOW, rootEmails: parseRootEmails('boss@dfl.com'), isAdmin: false, emailConfirmed: true };

  it('keeps root when sub is listed', () => {
    expect(validateClaims(base, { ...opts, rootUserIds: new Set(['uid-root']) })?.role).toBe('root');
  });
  it('a root e-mail with an unlisted sub falls back to fellow, or admin when flagged', () => {
    const ids = new Set(['uid-root']);
    const imposter = { ...base, sub: 'uid-imposter' };
    expect(validateClaims(imposter, { ...opts, rootUserIds: ids })?.role).toBe('fellow');
    expect(validateClaims(imposter, { ...opts, rootUserIds: ids, isAdmin: true })?.role).toBe('admin');
  });
  it('an empty or absent id set changes nothing', () => {
    expect(validateClaims({ ...base, sub: 'anyone' }, { ...opts, rootUserIds: new Set() })?.role).toBe('root');
    expect(validateClaims({ ...base, sub: 'anyone' }, opts)?.role).toBe('root');
  });
});
