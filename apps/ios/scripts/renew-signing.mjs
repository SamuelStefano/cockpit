#!/usr/bin/env node
// Creates a new iOS distribution certificate and an App Store provisioning profile through the
// App Store Connect API, with the release key the workflow already holds. Output (in OUT_DIR):
// dist.p12, dist.p12.password, profile.mobileprovision. The workflow encrypts them to a recipient
// certificate before they leave the runner; nothing here is printed.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASC_BASE, createTokenSource, es256Signer } from './asc-store.mjs';

const BUNDLE_ID = 'com.tainanfidelis.deck';

export function profileName(nowMs) {
  return `Deck App Store ${new Date(nowMs).toISOString().slice(0, 10)}`;
}

async function main(env = process.env) {
  const out = env.OUT_DIR;
  if (!out) throw new Error('OUT_DIR is required');
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const token = createTokenSource({
    keyId: env.ASC_API_KEY_ID,
    issuer: env.ASC_API_ISSUER_ID,
    sign: es256Signer(readFileSync(env.ASC_API_KEY_PATH, 'utf8')),
  });
  const api = async (path, init = {}) => {
    const res = await fetch(`${ASC_BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = body?.errors?.map((e) => `${e.code}: ${e.detail}`).join('; ') ?? '';
      throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${detail}`);
    }
    return body;
  };

  const key = join(out, 'dist.key');
  const csr = join(out, 'dist.csr');
  execFileSync('openssl', ['req', '-new', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', csr, '-subj', '/CN=Deck Distribution/C=BR']);
  const csrContent = readFileSync(csr, 'utf8').replace(/-----[^-]+-----|\s/g, '');

  const cert = await api('/certificates', {
    method: 'POST',
    body: JSON.stringify({ data: { type: 'certificates', attributes: { certificateType: 'IOS_DISTRIBUTION', csrContent } } }),
  });
  const certId = cert.data.id;
  const der = Buffer.from(cert.data.attributes.certificateContent, 'base64');
  writeFileSync(join(out, 'dist.cer'), der);
  execFileSync('openssl', ['x509', '-inform', 'DER', '-in', join(out, 'dist.cer'), '-out', join(out, 'dist.pem')]);
  console.log(`certificate ${certId} serial ${cert.data.attributes.serialNumber} expires ${cert.data.attributes.expirationDate}`);

  const password = randomBytes(18).toString('base64url');
  writeFileSync(join(out, 'dist.p12.password'), password, { mode: 0o600 });
  execFileSync('openssl', [
    'pkcs12', '-export', '-legacy', '-inkey', key, '-in', join(out, 'dist.pem'),
    '-out', join(out, 'dist.p12'), '-passout', `pass:${password}`,
  ]);

  const bundles = await api(`/bundleIds?filter[identifier]=${encodeURIComponent(BUNDLE_ID)}&filter[platform]=IOS`);
  const bundle = bundles.data.find((b) => b.attributes.identifier === BUNDLE_ID);
  if (!bundle) throw new Error(`bundle id ${BUNDLE_ID} not found`);

  const profile = await api('/profiles', {
    method: 'POST',
    body: JSON.stringify({
      data: {
        type: 'profiles',
        attributes: { name: profileName(Date.now()), profileType: 'IOS_APP_STORE' },
        relationships: {
          bundleId: { data: { type: 'bundleIds', id: bundle.id } },
          certificates: { data: [{ type: 'certificates', id: certId }] },
        },
      },
    }),
  });
  writeFileSync(join(out, 'profile.mobileprovision'), Buffer.from(profile.data.attributes.profileContent, 'base64'));
  console.log(`profile ${profile.data.id} expires ${profile.data.attributes.expirationDate}`);
}

await main();
