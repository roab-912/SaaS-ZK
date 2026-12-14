import { test, expect, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Noir } from '@noir-lang/noir_js';
import { createNoirNode } from '../zk/noir/node.mjs';
import { createEngineRegistry } from '../zk/registry.mjs';
import { executeZkOperation } from '../zk/operations.mjs';
import { createCompiler } from '../server/compiler.mjs';
import { controlVerdict, expectedContextSchema } from '../shared/verification-report.mjs';
import { canonical } from '../shared/canonical.mjs';
import { snapshotAge, validateTrustSnapshot, SNAPSHOT_MAX_AGE } from '../shared/trust-snapshot.mjs';
import { expectedRoyalty } from './helpers/royalty-oracle.mjs';
import { royaltyTestLines } from './helpers/royalties.mjs';

const read = async (name) =>
  JSON.parse(await readFile(new URL('../docs/recette-2.0/' + name, import.meta.url), 'utf8'));
// Verify the archived observation at the recorded date. The product always uses the current clock.
test(
  'the published technical acceptance artifacts are reproducible, signed and correspond to the same two receipts',
  { timeout: 150000 },
  async () => {
    const results = await read('mesures.json');
    const snapshot = await validateTrustSnapshot(await read('sources.clair'));
    const historical = Date.parse(results.time);
    expect(snapshotAge(snapshot, historical)).toBe('current');
    expect(snapshotAge(snapshot, historical + SNAPSHOT_MAX_AGE + 1)).toBe('stale');
    expect(results.recovery).toMatchObject({
      guestUnits: 0,
      recoveredProofs: results.requests,
      recoveredReceipts: 2 * results.requests,
    });
    expect(results.privacy.matches).toBe(0);
    const registry = createEngineRegistry(
      [createNoirNode({ Noir, crsPath: process.env.CLAIR_TEST_CRS_PATH })],
      ['verify'],
    );
    for (const name of ['royalties', 'vat']) {
      const envelope = await read(name + '.preuve.clair');
      const reference = expectedContextSchema.parse(await read(name + '.demande.clair'));
      const { report, delivery, verdict } = await read(name + '.recus.json');
      const proofHash = createHash('sha256').update(canonical(envelope)).digest('hex');
      const requestId = (envelope.circuit.royalties ?? envelope.circuit.vat).requestContext
        .requestId;
      for (const [receipt, units] of [
        [delivery, 0],
        [report, 1],
      ]) {
        expect(receipt).toMatchObject({
          proofHash,
          requestId,
          units,
          contextHash: reference.requestContextHash,
          sourceApproved: true,
        });
      }
      const compiled = await createCompiler().compile(envelope.circuit);
      vi.useFakeTimers({ toFake: ['Date'], now: historical });
      try {
        const result = await executeZkOperation(
          { mode: 'verify', envelope, compiled, issuers: snapshot.issuers },
          registry,
        );
        const verified = await controlVerdict(envelope, result, snapshot, reference);
        expect(verified).toMatchObject({
          valid: true,
          proofValid: true,
          context: 'match',
          trust: 'approved',
          cents: report.amountCents,
        });
        expect(verified.cents).toBe(verdict.cents);
        if (name === 'royalties') {
          expect(verified.cents).toBe(expectedRoyalty(royaltyTestLines, 'SKU-A', 300));
          expect(verified.cents).toBe(30000);
        } else expect(verified.cents).toBe(1910);
      } finally {
        vi.useRealTimers();
      }
    }
  },
);
