import { test, expect } from 'vitest';
import { createRoyaltyDraft, signRoyaltyLot } from '../../../shared/royalties.mjs';
import { prepareRoyaltyDraft, royaltyWitness } from '../../../zk/noir/royalties-runtime.mjs';

const lines = [
  {
    documentId: 'inv-1',
    lineId: '1',
    kind: 'sale',
    date: '2026-09-01',
    productReference: 'SKU-A',
    netCents: 1200000,
  },
  {
    documentId: 'inv-1',
    lineId: '2',
    kind: 'sale',
    date: '2026-09-01',
    productReference: 'SKU-B',
    netCents: 500000,
  },
  {
    documentId: 'cn-1',
    lineId: '1',
    kind: 'credit',
    date: '2026-09-30',
    productReference: 'SKU-A',
    netCents: 200000,
    creditReference: 'inv-1',
  },
];
const draft = (values = lines) =>
  createRoyaltyDraft({
    companyId: 'FR12345678901',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    lines: values,
  });
async function keys() {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
  return { privateKey, source: { id: 'ledger-source', jwk } };
}

test('Poseidon engagement binds line order, company, period and privacy mask', async () => {
  const data = draft();
  const first = await prepareRoyaltyDraft(data, '0x' + '1'.repeat(64));
  expect((await prepareRoyaltyDraft(data, '0x' + '1'.repeat(64))).commitment).toBe(first.commitment);
  expect((await prepareRoyaltyDraft(draft([...lines].reverse()), '0x' + '1'.repeat(64))).commitment).not.toBe(
    first.commitment,
  );
  expect((await prepareRoyaltyDraft(data)).commitment).not.toBe(first.commitment);
  expect(first).toMatchObject({ documentCount: 2, lineCount: 3 });
});

test('signed witness preserves all lines, pads locally, and refuses edits or small capacities', async () => {
  const data = draft();
  const commitment = await prepareRoyaltyDraft(data);
  const { privateKey, source } = await keys();
  const lot = await signRoyaltyLot({
    draft: data,
    commitment,
    source,
    privateKey,
    now: Date.parse('2026-10-01T00:00:00.000Z'),
    confirmedComplete: true,
  });
  const witness = await royaltyWitness(lot, 5);
  expect(witness).toMatchObject({ mode: '1', line_count: '3', commitment: lot.manifest.commitment });
  expect(witness.rows).toHaveLength(5);
  expect(witness.metadata).toHaveLength(5);
  expect(witness.rows[3]).toEqual(['0', '0', '0']);
  expect(witness.metadata[3]).toEqual(['0x0', '0x0', '0x0', '0x0']);
  await expect(royaltyWitness(lot, 2)).rejects.toThrow(/capacité/);
  await expect(
    royaltyWitness({ ...lot, lines: lot.lines.map((line, index) => index ? line : { ...line, netCents: line.netCents + 1 }) }, 5),
  ).rejects.toThrow(/engagement|modifiée/);
});

test('a signed empty close has a nonzero commitment and one zero-padded witness row', async () => {
  const data = draft([]);
  const commitment = await prepareRoyaltyDraft(data);
  const { privateKey, source } = await keys();
  const lot = await signRoyaltyLot({
    draft: data,
    commitment,
    source,
    privateKey,
    now: Date.parse('2026-10-01T00:00:00.000Z'),
    confirmedComplete: true,
    confirmedEmpty: true,
  });
  const witness = await royaltyWitness(lot, 1);
  expect(witness.line_count).toBe('0');
  expect(witness.rows).toEqual([['0', '0', '0']]);
});
