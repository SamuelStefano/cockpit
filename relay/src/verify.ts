import { createPublicKey, verify as edVerify, randomBytes } from 'node:crypto';
import { jwtVerify, createRemoteJWKSet } from 'jose';
import { roleFromIdentity, type AccountRole } from '../../shared/identity';

// Verificação de identidade do relay (DR-023). Dois caminhos SEPARADOS (não estende
// o token binário): browser = JWT Supabase via JWKS; agente = assinatura Ed25519 de
// um challenge. O relay só guarda material PÚBLICO (JWKS + pubkeys). Nada aqui spawna.

export interface Identity {
  accountId: string;     // = sub do JWT (server-side, red line #1)
  email: string;
  role: AccountRole;
  // JWT expiry (ms epoch). The browser socket is closed at this instant: a login
  // checked only at open kept a stolen/expired/signed-out token's channel alive.
  expMs?: number;
  // Role held back because the e-mail could not be confirmed. Grants nothing; it only
  // keeps protections such as "root cannot be deleted" in force.
  withheld?: AccountRole;
}

// Valida os claims já decodificados de um JWT Supabase. PURA (sem rede): checa
// issuer exato, audience 'authenticated', expiração, e extrai sub/email. Devolve
// null em qualquer falha → o chamador trata como identidade falha → fellow.
export function validateClaims(
  claims: Record<string, unknown> | null | undefined,
  opts: { iss: string; nowSec: number; rootEmails: ReadonlySet<string>; rootUserIds?: ReadonlySet<string>; isAdmin: boolean; emailConfirmed: boolean },
): Identity | null {
  if (!claims) return null;
  const { iss, sub, email, aud, exp } = claims as {
    iss?: string; sub?: string; email?: string; aud?: string | string[]; exp?: number;
  };
  if (iss !== opts.iss) return null;
  const auds = Array.isArray(aud) ? aud : [aud];
  if (!auds.includes('authenticated')) return null;
  if (typeof exp !== 'number' || exp <= opts.nowSec) return null;
  if (!sub || !email) return null;
  // Root also pinned by id: a fresh sign-up with a root e-mail has a different sub, so
  // with the id list set it gets no root and falls through to admin/fellow.
  const pinned = !opts.rootUserIds || opts.rootUserIds.size === 0 || opts.rootUserIds.has(sub);
  const role = roleFromIdentity(email, opts.isAdmin, pinned ? opts.rootEmails : new Set(), opts.emailConfirmed);
  return { accountId: sub, email, role, expMs: exp * 1000 };
}

// No JWT claim proves the e-mail: `user_metadata.email_verified` is writable by the user.
// The proof is auth.users.email_confirmed_at, read by the server (Admin API).
const STALE_OK_MS = 10 * 60_000;

// Network failure, timeout or 5xx: the only case where an earlier confirmation still counts.
export class TransientLookupError extends Error {}

// `lookup` returns the confirmed address or null for "not confirmed". A transient failure
// falls back to the last confirmation; any other error denies and forgets it.
export function makeEmailGate(lookup: ((accountId: string) => Promise<string | null>) | undefined, nowMs: () => number) {
  const known = new Map<string, { email: string; at: number }>();
  return async (accountId: string, email: string): Promise<boolean> => {
    const wanted = email.trim().toLowerCase();
    if (!lookup) return false;
    try {
      const confirmed = (await lookup(accountId))?.trim().toLowerCase() ?? null;
      if (confirmed === wanted) {
        known.set(accountId, { email: wanted, at: nowMs() });
        return true;
      }
      known.delete(accountId);
      return false;
    } catch (e) {
      console.error('[relay] e-mail confirmation lookup failed:', e instanceof Error ? e.message : e);
      if (!(e instanceof TransientLookupError)) {
        known.delete(accountId);
        return false;
      }
      const last = known.get(accountId);
      return !!last && last.email === wanted && nowMs() - last.at < STALE_OK_MS;
    }
  };
}

// Wrapper com jose: verifica assinatura do JWT contra o JWKS (cacheado) e devolve os
// claims crus, pra passar a validateClaims. Algoritmos fixados (anti-downgrade).
export type JwksFn = ReturnType<typeof createRemoteJWKSet>;
export function makeJwks(jwksUrl: string): JwksFn {
  return createRemoteJWKSet(new URL(jwksUrl));
}
export async function verifyJwtSignature(token: string, jwks: JwksFn, iss: string): Promise<Record<string, unknown> | null> {
  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: iss,
      audience: 'authenticated',
      algorithms: ['ES256', 'RS256'],
      clockTolerance: 5,
    });
    return payload as Record<string, unknown>;
  } catch {
    return null;
  }
}

// Challenge aleatório que o relay manda ao agente reconectar; o agente assina com a
// privada (que nasceu e ficou na VPS dele). 32 bytes base64url.
export function makeChallenge(): string {
  return randomBytes(32).toString('base64url');
}

// The pairing frame's publicKey must be an Ed25519 SPKI (DER, base64), the only
// thing verifyAgentSignature can check later. Anything else used to pair fine and
// then fail every reconnect with a generic "bad sig".
export function isEd25519Spki(publicKeyB64: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

// Verifica a assinatura Ed25519 do agente sobre o challenge. publicKeyB64 = SPKI DER
// em base64 (o que o agente registrou no pairing). PURA (node:crypto), sem rede.
// Qualquer erro → false (default-deny).
export function verifyAgentSignature(publicKeyB64: string, challenge: string, signatureB64: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), format: 'der', type: 'spki' });
    return edVerify(null, Buffer.from(challenge), key, Buffer.from(signatureB64, 'base64'));
  } catch {
    return false;
  }
}
