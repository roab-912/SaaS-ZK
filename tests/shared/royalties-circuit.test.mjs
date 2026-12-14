import { expect, test } from 'vitest';
import { createDeclaredRoyaltyLot, createRoyaltyDraft } from '../../shared/royalties.mjs';
import { controlContextHash } from '../../shared/control-catalog.mjs';
import {
  buildRoyaltyCircuit,
  royaltyCapacity,
  royaltyCircuitValues,
  validateRoyaltyCircuit,
  validateRoyaltyCircuitBinding,
} from '../../shared/royalties-circuit.mjs';

const config = async (overrides = {}) => {
  const values = {
    capacity: 10,
    requestId: 'request-1',
    revision: 1,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    contractId: 'C-1',
    contractVersion: '1',
    productReference: 'SKU-A',
    rateBps: 300,
    sourceMode: 'declared',
    ...overrides,
  };
  const requestContext = {
    requestId: values.requestId,
    revision: values.revision,
    organizationId: 'payer-org',
    partnerId: 'FR12345678901',
    moduleId: 'royalties',
    moduleVersion: 2,
    periodStart: values.periodStart,
    periodEnd: values.periodEnd,
    dueDate: '2026-10-10',
    source:
      values.sourceMode === 'signed'
        ? {
            mode: 'signed',
            issuerId: values.issuerId,
            keyHash: values.issuerKeyHash,
            ownerId: 'FR12345678901',
            independentRequired: false,
          }
        : { mode: 'declared' },
    parameters: {
      currency: 'EUR',
      contractId: values.contractId,
      contractVersion: values.contractVersion,
      productReference: values.productReference,
      rateBps: values.rateBps,
    },
  };
  return buildRoyaltyCircuit({
    ...values,
    requestContext,
    requestContextHash: await controlContextHash(requestContext),
  });
};

function lot(lines) {
  const draft = createRoyaltyDraft({
    companyId: 'FR12345678901',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    lines,
  });
  return createDeclaredRoyaltyLot(draft, {
    confirmed: true,
    now: Date.parse('2026-10-05T00:00:00.000Z'),
  });
}

const sale = (documentId, productReference, netCents, lineId = '1') => ({
  documentId,
  lineId,
  kind: 'sale',
  date: '2026-09-01',
  productReference,
  netCents,
});
const credit = (documentId, productReference, netCents, creditReference = 'inv') => ({
  documentId,
  lineId: '1',
  kind: 'credit',
  date: '2026-09-30',
  productReference,
  netCents,
  creditReference,
});

test('computes a 300 EUR royalty from all target product sales and credits', async () => {
  const circuit = await config();
  const batch = lot([
    sale('inv', 'SKU-A', 1200000),
    sale('inv', 'SKU-B', 500000, '2'),
    credit('cn', 'SKU-A', 200000),
  ]);
  expect(royaltyCircuitValues(batch, circuit.royalties)).toMatchObject({
    document_count: 2,
    line_count: 3,
    rate_bps: 300,
    royalty_amount_cents: 30000,
    royalty_negative: false,
  });
  expect(validateRoyaltyCircuit(circuit)).toBe(circuit);
});

test.each([
  [
    'credit on another product is excluded',
    [sale('inv', 'SKU-A', 10000), sale('inv', 'SKU-B', 5000, '2'), credit('cn', 'SKU-B', 2500)],
    300,
    false,
  ],
  ['another product alone gives zero', [sale('inv', 'SKU-B', 10000)], 0, false],
  [
    'a credit on the target product is a negative regularization',
    [credit('cn', 'SKU-A', 10000)],
    300,
    true,
  ],
  ['a 0.50 EUR sale rounds half-cent away from zero', [sale('inv', 'SKU-A', 50)], 2, false],
  ['a 0.50 EUR credit rounds half-cent away from zero', [credit('cn', 'SKU-A', 50)], 2, true],
  [
    'rounding happens once after period aggregation',
    [sale('inv-1', 'SKU-A', 50), sale('inv-2', 'SKU-A', 50)],
    3,
    false,
  ],
])('rounds royalty cents correctly: %s', async (_label, lines, cents, negative) => {
  const circuit = await config();
  expect(royaltyCircuitValues(lot(lines), circuit.royalties)).toMatchObject({
    royalty_amount_cents: cents,
    royalty_negative: negative,
  });
});

test('supports zero and 100 percent rates while enforcing the pilot capacity and amount bound', async () => {
  const lines = [sale('inv', 'SKU-A', 10000)];
  const zero = await config({ rateBps: 0 });
  const full = await config({ rateBps: 10000 });
  expect(royaltyCircuitValues(lot(lines), zero.royalties).royalty_amount_cents).toBe(0);
  expect(royaltyCircuitValues(lot(lines), full.royalties).royalty_amount_cents).toBe(10000);
  expect(royaltyCapacity(0)).toBe(10);
  expect(royaltyCapacity(50)).toBe(50);
  expect(() => royaltyCapacity(51)).toThrow(/50 lignes/);
  const tooLarge = await config({ rateBps: 10000 });
  expect(() =>
    royaltyCircuitValues(lot([sale('inv', 'SKU-A', 1000000000000)]), tooLarge.royalties),
  ).toThrow(/borne publique/);
});

test('rejects duplicate line identities and a lot whose dates or provenance mode differ from its request', async () => {
  const circuit = await config();
  expect(() => lot([sale('inv', 'SKU-A', 10000), sale('inv', 'SKU-A', 2500)])).toThrow(
    /Numéro de ligne/,
  );
  expect(() =>
    royaltyCircuitValues(
      lot([{ ...sale('inv', 'SKU-A', 10000), date: '2026-08-31' }]),
      circuit.royalties,
    ),
  ).toThrow(/hors période/);
  const signedConfig = await config({
    sourceMode: 'signed',
    issuerId: 'approved-source',
    issuerKeyHash: 'b'.repeat(64),
  });
  expect(() =>
    royaltyCircuitValues(lot([sale('inv', 'SKU-A', 10000)]), signedConfig.royalties),
  ).toThrow(/ne correspond pas/);
});

test('fixes the public circuit descriptor and request-specific parameters', async () => {
  const circuit = await config();
  expect(() => validateRoyaltyCircuit({ ...circuit, description: 'modified' })).toThrow(
    /descripteur/,
  );
  await expect(config({ rateBps: 10001 })).rejects.toThrow();
  await expect(config({ periodStart: '2026-09-31' })).rejects.toThrow();
});

test('binds the product and every royalty parameter to the independently hashed request context', async () => {
  const circuit = await config();
  expect(() =>
    validateRoyaltyCircuit({
      ...circuit,
      royalties: { ...circuit.royalties, productReference: 'SKU-B' },
    }),
  ).toThrow(/contexte de la demande/);
  await expect(
    validateRoyaltyCircuitBinding({
      ...circuit,
      royalties: { ...circuit.royalties, productHash: '0x' + '0'.repeat(64) },
    }),
  ).rejects.toThrow(/empreinte du produit/);
  await expect(
    validateRoyaltyCircuitBinding({
      ...circuit,
      royalties: { ...circuit.royalties, requestContextHash: 'c'.repeat(64) },
    }),
  ).rejects.toThrow(/contexte figé/);
});
