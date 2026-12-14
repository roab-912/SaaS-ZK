import { test, expect } from 'vitest';
import { verifyRoyaltyProofSource } from '../../shared/royalties-proof.mjs';
import { royaltyFixture } from '../helpers/royalties.mjs';
test('requires a current approved signing source', async () => {
  const { circuit, lot, issuers } = await royaltyFixture({ mode: 'signed' });
  const m = lot.manifest;
  const envelope = {
    circuit,
    royaltyManifest: m,
    publicInputs: [0, 1, 0, 0, m.documentCount, m.lineCount, m.commitment, m.companyHash],
  };
  expect((await verifyRoyaltyProofSource(envelope, issuers)).valid).toBe(true);
  expect((await verifyRoyaltyProofSource(envelope, [])).valid).toBe(false);
  expect((await verifyRoyaltyProofSource(envelope, issuers, Date.parse(m.expiresAt))).valid).toBe(
    false,
  );
});
