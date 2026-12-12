import { expect, test } from 'vitest';
import { z } from 'zod';
import {
  controlContextHash,
  createControlCatalog,
  getControl,
} from '../../shared/control-catalog.mjs';
import { controlUsage, nextControlState } from '../../shared/control-lifecycle.mjs';

const request = {
  moduleId: 'royalties',
  moduleVersion: 1,
  requestId: 'req-1',
  revision: 1,
  organizationId: 'org-A',
  partnerId: 'supplier-B',
  periodStart: '2026-01-01',
  periodEnd: '2026-03-31',
  dueDate: '2026-04-15',
  source: { mode: 'declared' },
  parameters: {
    currency: 'EUR',
    contractId: 'C',
    contractVersion: 'v1',
    productReference: 'A',
    rateBps: 300,
  },
};
const signed = {
  mode: 'signed',
  issuerId: 'erp',
  keyHash: 'a'.repeat(64),
  ownerId: 'supplier-B',
  independentRequired: false,
};

test('fixed context vector is independent of object insertion order', async () => {
  const reversed = Object.fromEntries(Object.entries(request.parameters).reverse());
  expect(await controlContextHash({ ...request, parameters: reversed })).toBe(
    '35e2579c484b0ec823397c06b74c8a111241559ad911a975ee1c45657fa0a939',
  );
});

test('the hash binds both businesses, the dossier, dates, terms and source policy', async () => {
  const baseline = await controlContextHash(request);
  for (const patch of [
    { organizationId: 'other' },
    { partnerId: 'other' },
    { requestId: 'other' },
    { revision: 2 },
    { periodStart: '2025-12-31' },
    { periodEnd: '2026-03-30' },
    { dueDate: '2026-04-16' },
    { source: signed },
    ...Object.entries({
      contractId: 'D',
      contractVersion: 'v2',
      productReference: 'B',
      rateBps: 301,
    }).map(([key, value]) => ({ parameters: { ...request.parameters, [key]: value } })),
  ])
    expect(await controlContextHash({ ...request, ...patch })).not.toBe(baseline);
  const signedHash = await controlContextHash({ ...request, source: signed });
  for (const patch of [
    { issuerId: 'erp-2' },
    { keyHash: 'b'.repeat(64) },
    { ownerId: 'third-party' },
    { independentRequired: true },
  ])
    expect(await controlContextHash({ ...request, source: { ...signed, ...patch } })).not.toBe(
      signedHash,
    );
});

test('unknown versions, unsigned VAT, private extras and invalid terms are refused', async () => {
  const vat = { ...request, moduleId: 'vat', parameters: { currency: 'EUR' } };
  await expect(controlContextHash({ ...vat, source: signed })).resolves.toMatch(/^[a-f0-9]{64}$/);
  for (const invalid of [
    vat,
    { ...request, moduleId: 'other' },
    { ...request, moduleVersion: 3 },
    { ...request, invitationSecret: 'private' },
    { ...request, periodStart: '2026-04-01' },
    { ...request, periodStart: '2026-02-31' },
    ...[{ rateBps: 10001 }, { rateBps: -1 }, { currency: 'USD' }, { invoices: [] }].map(
      (patch) => ({ ...request, parameters: { ...request.parameters, ...patch } }),
    ),
  ])
    await expect(controlContextHash(invalid)).rejects.toThrow();
});

test('royalty lot v1.4 has its own control version and private file contract', async () => {
  expect(getControl('royalties', 1).privateFormat).toBe('clair-royalty-lines/1');
  expect(getControl('royalties', 2)).toMatchObject({
    privateFormat: 'clair-royalty-lot/1',
    version: 2,
    sourceModes: ['declared', 'signed'],
  });
  expect(await controlContextHash({ ...request, moduleVersion: 2 })).not.toBe(
    await controlContextHash(request),
  );
});

test('two local module definitions share one invitation and usage lifecycle', async () => {
  const amount = getControl('royalties', 1);
  const verdict = {
    ...amount,
    id: 'attendance-test',
    resultKind: 'verdict',
    parameters: z.strictObject({ site: z.string() }),
  };
  const registry = createControlCatalog([amount, verdict]);
  expect(() => createControlCatalog([amount, amount])).toThrow();
  for (const [definition, parameters] of [
    [amount, request.parameters],
    [verdict, { site: 'Depot A' }],
  ]) {
    await expect(
      controlContextHash({ ...request, moduleId: definition.id, parameters }, registry),
    ).resolves.toHaveLength(64);
    expect(
      controlUsage(
        ['sent', 'accepted', 'delivered', 'verificationSucceeded'].reduce(
          nextControlState,
          'draft',
        ),
      ),
    ).toBe('consumed');
  }
  expect(getControl('vat', 1).requestCircuit).toBeNull();
  expect(amount.requestCircuit).toBeNull();
});
