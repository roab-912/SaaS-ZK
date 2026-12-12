import { test, expect } from 'vitest';
import {
  createDeclaredRoyaltyLot,
  createRoyaltyDraft,
  royaltyManifestSchema,
  royaltyDraftFromLot,
  royaltySummary,
  signRoyaltyLot,
  verifyRoyaltyLot,
  verifyRoyaltySignature,
} from '../../shared/royalties.mjs';
import { vatHex, vatTextField } from '../../shared/vat.mjs';

const baseLines = [
  {
    documentId: 'invoice-1',
    lineId: '1',
    kind: 'sale',
    date: '2026-09-01',
    productReference: 'SKU-A',
    netCents: 1200000,
  },
  {
    documentId: 'invoice-1',
    lineId: '2',
    kind: 'sale',
    date: '2026-09-01',
    productReference: 'SKU-B',
    netCents: 500000,
  },
  {
    documentId: 'credit-1',
    lineId: '1',
    kind: 'credit',
    date: '2026-09-30',
    productReference: 'SKU-A',
    netCents: 200000,
    creditReference: 'invoice-1',
  },
];
function draft(lines = baseLines) {
  return createRoyaltyDraft({
    companyId: 'FR12345678901',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    lines,
  });
}
async function keys() {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  );
  const privateKey = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const exported = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
  return { privateKey, jwk, source: { id: 'ledger-source', name: 'Source comptable', jwk, approved: true } };
}
async function engagement(value = 123n) {
  return {
    commitment: vatHex(value),
    companyHash: await vatTextField('clair-royalty-company/1:FR12345678901'),
    blinding: vatHex(456n),
  };
}

test('normalized lots preserve product references, inclusive dates and linked credit notes', () => {
  const result = royaltySummary(draft());
  expect(result).toMatchObject({ documentCount: 2, lineCount: 3, salesCents: 1700000, creditCents: 200000 });
  expect(result.products).toEqual([
    { reference: 'SKU-A', salesCents: 1200000, creditCents: 200000, netCents: 1000000 },
    { reference: 'SKU-B', salesCents: 500000, creditCents: 0, netCents: 500000 },
  ]);
  expect(royaltySummary(draft([baseLines[0]])).lineCount).toBe(1);
});

test('invalid lines, dates, duplicates, unlinked or cross-product credits are refused', () => {
  expect(() => royaltySummary(draft([baseLines[0], { ...baseLines[0] }]))).toThrow(/plusieurs fois/);
  expect(() => royaltySummary(draft([{ ...baseLines[0], date: '2026-10-01' }]))).toThrow(/hors période/);
  expect(() => royaltySummary(draft([{ ...baseLines[2], creditReference: undefined }]))).toThrow();
  expect(() =>
    royaltySummary(
      draft([
        ...baseLines,
        { ...baseLines[2], documentId: 'credit-2', lineId: '9', productReference: 'SKU-C' },
      ]),
    ),
  ).toThrow(/même produit/);
  expect(() => createDeclaredRoyaltyLot(draft([]), { confirmed: true })).toThrow(/Aucune ligne/);
  expect(() => createDeclaredRoyaltyLot(draft(), { confirmed: false })).toThrow(/Confirmez/);
});

test('declared lots state their provenance without a source signature', () => {
  const lot = createDeclaredRoyaltyLot(draft(), { confirmed: true, now: Date.parse('2026-10-01') });
  expect(lot).toMatchObject({
    format: 'clair-royalty-lot/1',
    mode: 'declared',
    declarationComplete: true,
  });
  expect(royaltyDraftFromLot(lot)).toEqual(draft());
});

test('signed manifests bind the whole lot metadata and chain corrected revisions', async () => {
  const { privateKey, source } = await keys();
  const now = Date.parse('2026-10-01T00:00:00.000Z');
  const first = await signRoyaltyLot({
    draft: draft(),
    commitment: await engagement(123n),
    source,
    privateKey,
    now,
    confirmedComplete: true,
  });
  expect(first.manifest).toMatchObject({ revision: 1, documentCount: 2, lineCount: 3 });
  expect(() => royaltyManifestSchema.parse({ ...first.manifest, previousCommitment: vatHex(789n) })).toThrow();
  expect(() => royaltyManifestSchema.parse({ ...first.manifest, revision: 2 })).toThrow();
  expect(await verifyRoyaltySignature(first.manifest, source.jwk)).toBe(true);
  expect(
    (await verifyRoyaltyLot(first, [source], now + 1000, async () => true)).valid,
  ).toBe(true);
  expect(
    (await verifyRoyaltyLot(first, [source], now + 1000)).valid,
  ).toBe(false);

  const corrected = draft(baseLines.map((line) =>
    line.documentId === 'credit-1' ? { ...line, netCents: 210000 } : line,
  ));
  const next = await signRoyaltyLot({
    draft: corrected,
    commitment: await engagement(789n),
    source,
    privateKey,
    previousManifest: first.manifest,
    now: now + 60_000,
    confirmedComplete: true,
  });
  expect(next.manifest).toMatchObject({
    revision: 2,
    previousCommitment: first.manifest.commitment,
  });
  const tampered = { ...next.manifest, lineCount: 2 };
  expect(await verifyRoyaltySignature(tampered, source.jwk)).toBe(false);
});

test('zero-line close is accepted only as an explicit signed statement', async () => {
  const { privateKey, source } = await keys();
  const empty = draft([]);
  await expect(
    signRoyaltyLot({
      draft: empty,
      commitment: await engagement(),
      source,
      privateKey,
      now: Date.parse('2026-10-01T00:00:00.000Z'),
      confirmedComplete: true,
    }),
  ).rejects.toThrow(/clôture vide/);
  const lot = await signRoyaltyLot({
    draft: empty,
    commitment: await engagement(),
    source,
    privateKey,
    now: Date.parse('2026-10-01T00:00:00.000Z'),
    confirmedComplete: true,
    confirmedEmpty: true,
  });
  expect(lot.manifest).toMatchObject({ documentCount: 0, lineCount: 0 });
  expect(await verifyRoyaltySignature(lot.manifest, source.jwk)).toBe(true);
});
