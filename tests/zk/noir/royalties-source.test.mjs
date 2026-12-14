import { expect, test } from 'vitest';
import { buildRoyaltyCircuit } from '../../../shared/royalties-circuit.mjs';
import { controlContextHash } from '../../../shared/control-catalog.mjs';
import { royaltyNoirSource } from '../../../zk/noir/royalties-source.mjs';

const config = async (sourceMode) => {
  const requestContext = {
    requestId: 'request-1',
    revision: 1,
    organizationId: 'payer-org',
    partnerId: 'Maison Rive',
    moduleId: 'royalties',
    moduleVersion: 2,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    dueDate: '2026-10-10',
    source:
      sourceMode === 'signed'
        ? {
            mode: 'signed',
            issuerId: 'approved-source',
            keyHash: 'b'.repeat(64),
            ownerId: 'Maison Rive',
            independentRequired: false,
          }
        : { mode: 'declared' },
    parameters: {
      currency: 'EUR',
      contractId: 'C-1',
      contractVersion: '1',
      productReference: 'SKU-A',
      rateBps: 300,
    },
  };
  return buildRoyaltyCircuit({
    capacity: 10,
    requestId: 'request-1',
    revision: 1,
    requestContextHash: await controlContextHash(requestContext),
    requestContext,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    contractId: 'C-1',
    contractVersion: '1',
    productReference: 'SKU-A',
    rateBps: 300,
    sourceMode,
    ...(sourceMode === 'signed'
      ? { issuerId: 'approved-source', issuerKeyHash: 'b'.repeat(64) }
      : {}),
  });
};

test('Noir source binds the complete variable-length Poseidon lot and fixed public request context', async () => {
  const circuit = await config('declared');
  const source = royaltyNoirSource(circuit, 'a'.repeat(64));
  expect(source).toContain('fn poseidon_hash<let N: u32>');
  expect(source).toContain('for block in 0..((N+2)/3)');
  expect(source).toContain('assert(context==');
  expect(source).toContain('assert(in_7==false)');
  expect(source).toContain('assert(chain==commitment)');
  expect(source).toContain('assert(in_6==(negative&(amount!=0)))');
  expect(source).toContain('if candidate_meta[0]==meta[3]');
  expect(source).toContain('meta[2]==');
});

test('signed circuit mode is fixed in the Noir constraints', async () => {
  const circuit = await config('signed');
  expect(royaltyNoirSource(circuit, 'a'.repeat(64))).toContain('assert(in_7==true)');
});
