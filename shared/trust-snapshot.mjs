import { z } from 'zod';
import { publicKeySchema, keyFingerprint, policySchema } from './attestations.mjs';
import { ENGINE } from './engines.mjs';

// This list is part of the verifier. A file cannot register its own programs.
export const verificationPrograms = Object.freeze(
  [
    ['vat', 2, 'clair-proof/vat-2', 3, ENGINE],
    ['royalties', 2, 'clair-proof/royalty-1', 1, ENGINE],
  ].map(Object.freeze),
);
export const SNAPSHOT_MAX_AGE = 7 * 86400000;
export function snapshotAge(snapshot, now = Date.now()) {
  const age = now - Date.parse(snapshot.exportedAt);
  if (!Number.isFinite(age) || age < -300000) return 'future';
  return age > SNAPSHOT_MAX_AGE ? 'stale' : 'current';
}
export async function revocationFingerprint(issuerId, keyHash) {
  const data = new TextEncoder().encode(JSON.stringify(['clair-revoked/1', issuerId, keyHash]));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
const original = z
  .object({
    format: z.literal('clair-trust/1'),
    exportedAt: z.string().datetime(),
    origin: z.string().url(),
    issuers: z
      .array(
        z
          .object({
            id: policySchema.shape.issuerId,
            name: z.string().min(1).max(80),
            jwk: publicKeySchema,
            keyHash: policySchema.shape.keyHash,
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
export const trustSnapshotSchema = z.discriminatedUnion('format', [
  original,
  original.extend({
    format: z.literal('clair-trust/2'),
    programs: z.tuple([
      z.tuple(verificationPrograms[0].map((v) => z.literal(v))),
      z.tuple(verificationPrograms[1].map((v) => z.literal(v))),
    ]),
    revoked: z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(1000),
  }),
]);
export async function createTrustSnapshot(rows, origin, now = Date.now()) {
  return validateTrustSnapshot({
    format: 'clair-trust/2',
    programs: verificationPrograms,
    revoked: await Promise.all(
      rows
        .filter((i) => i.approved === false)
        .map(async (i) => revocationFingerprint(i.id, await keyFingerprint(i.jwk))),
    ),
    exportedAt: new Date(now).toISOString(),
    origin,
    issuers: await Promise.all(
      rows
        .filter((i) => i.approved !== false)
        .map(async (i) => ({
          id: i.id,
          name: i.name,
          jwk: publicKeySchema.parse(i.jwk),
          keyHash: await keyFingerprint(i.jwk),
        })),
    ),
  });
}
export async function validateTrustSnapshot(raw) {
  const s = trustSnapshotSchema.parse(raw);
  if (new Set(s.issuers.map((i) => i.id)).size !== s.issuers.length)
    throw Error('Sources dupliquées.');
  const revoked = new Set(s.revoked ?? []);
  if (revoked.size !== (s.revoked?.length ?? 0)) throw Error('Révocations dupliquées.');
  for (const i of s.issuers) {
    if ((await keyFingerprint(i.jwk)) !== i.keyHash)
      throw Error('Empreinte de clé du registre incorrecte.');
    if (revoked.size && revoked.has(await revocationFingerprint(i.id, i.keyHash)))
      throw Error('Approbation contradictoire du registre.');
  }
  return s;
}
