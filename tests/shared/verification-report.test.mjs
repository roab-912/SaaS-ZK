import { test, expect } from 'vitest';
import { royaltyFixture } from '../helpers/royalties.mjs';
import {
  controlVerdict,
  expectedContextFile,
  expectedContextSchema,
  unsupportedVersion,
} from '../../shared/verification-report.mjs';
import {
  createTrustSnapshot,
  validateTrustSnapshot,
  SNAPSHOT_MAX_AGE,
} from '../../shared/trust-snapshot.mjs';

const origin = 'https://clair.example';
const success = { valid: true, proofValid: true, sources: [{ valid: true }] };
function publicFile(fixture) {
  return {
    format: 'clair-proof/royalty-1',
    engine: fixture.circuit.engine,
    circuit: fixture.circuit,
    publicData: Object.entries(fixture.values).map(([id, value]) => ({ id, value })),
    royaltyManifest: fixture.lot.manifest ?? null,
  };
}
test('same royalty amount, separate provenance, calculation and independent comparison', async () => {
  for (const mode of ['declared', 'signed']) {
    const fixture = await royaltyFixture({ mode });
    const envelope = publicFile(fixture);
    const snapshot = await createTrustSnapshot(fixture.issuers, origin);
    const report = await controlVerdict(envelope, success, snapshot);
    expect(report).toMatchObject({
      valid: true,
      proofValid: true,
      cents: 30000,
      currency: 'EUR',
      context: 'unchecked',
      trust: mode === 'signed' ? 'approved' : 'declared',
      period: '01/09/2026 au 30/09/2026',
    });
    expect(report.comparison).toContain('non évaluée');
    expect(report.observation).not.toContain('undefined');
    expect(JSON.stringify(report)).not.toContain('inv-1');
    const reference = expectedContextFile(fixture.circuit.royalties.requestContextHash);
    expect((await controlVerdict(envelope, success, snapshot, reference)).context).toBe('match');
    expect(
      await controlVerdict(envelope, success, snapshot, expectedContextFile('a'.repeat(64))),
    ).toMatchObject({ context: 'different', proofValid: true, valid: false });
    expect(
      await controlVerdict(envelope, { ...success, proofValid: false }, snapshot, reference),
    ).toMatchObject({ context: 'unverified', valid: false });
    expect(
      expectedContextSchema.safeParse({ ...reference, issuers: fixture.issuers }).success,
    ).toBe(false);
    expect(unsupportedVersion(envelope)).toBe(false);
    expect(unsupportedVersion({ ...envelope, format: 'clair-proof/royalty-9' })).toBe(true);
    expect(unsupportedVersion({ ...envelope, engine: 'unknown' })).toBe(true);
    envelope.circuit.royalties.requestContext.moduleVersion++;
    expect(unsupportedVersion(envelope)).toBe(true);
  }
});
test('a signed calculation cannot confer trust on its own key, or revive a revoked, rotated or stale source', async () => {
  const fixture = await royaltyFixture({ mode: 'signed' });
  const envelope = publicFile(fixture);
  const now = Date.now();
  const active = await createTrustSnapshot(fixture.issuers, origin, now);
  const revoked = await createTrustSnapshot([{ ...fixture.issuer, approved: false }], origin, now);
  const other = await royaltyFixture({ mode: 'signed' });
  expect(JSON.stringify(revoked)).not.toContain(fixture.issuer.id);
  for (const [trust, snapshot, result = success, when = now] of [
    ['unknown', await createTrustSnapshot([], origin, now)],
    ['unavailable', null],
    ['revoked', revoked],
    ['rotated', await createTrustSnapshot(other.issuers, origin, now)],
    ['expired', active, success, Date.parse(envelope.royaltyManifest.expiresAt)],
    ['stale', await createTrustSnapshot(fixture.issuers, origin, now - SNAPSHOT_MAX_AGE - 1)],
    ['future', await createTrustSnapshot(fixture.issuers, origin, now + 300001)],
    ['invalid', active, { proofValid: true, valid: false, sources: [{ valid: false }] }],
  ]) {
    expect(await controlVerdict(envelope, result, snapshot, null, when)).toMatchObject({
      trust,
      valid: false,
      proofValid: true,
    });
  }
  expect(await controlVerdict(envelope, success, active, null, now)).toMatchObject({
    valid: true,
    trust: 'approved',
  });
  const old = {
    format: 'clair-trust/1',
    issuers: active.issuers,
    exportedAt: active.exportedAt,
    origin,
  };
  expect(await validateTrustSnapshot(old)).toEqual(old);
  await expect(validateTrustSnapshot({ ...active, revoked: revoked.revoked })).rejects.toThrow(
    /contradictoire/,
  );
  const tampered = structuredClone(active);
  tampered.programs[0][3]++;
  await expect(validateTrustSnapshot(tampered)).rejects.toThrow();
});
