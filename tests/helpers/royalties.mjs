import { generateKeyPairSync } from 'node:crypto';
import {
  buildRoyaltyCircuit,
  royaltyCapacity,
  royaltyCircuitValues,
} from '../../shared/royalties-circuit.mjs';
import {
  createDeclaredRoyaltyLot,
  createRoyaltyDraft,
  signRoyaltyLot,
} from '../../shared/royalties.mjs';
import { keyFingerprint } from '../../shared/attestations.mjs';
import { controlContextHash } from '../../shared/control-catalog.mjs';
import { prepareRoyaltyDraft } from '../../zk/noir/royalties-runtime.mjs';

export const royaltyTestLines = [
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

export async function royaltyFixture({
  mode = 'declared',
  lines = royaltyTestLines,
  productReference = 'SKU-A',
  rateBps = 300,
} = {}) {
  const draft = createRoyaltyDraft({
    companyId: 'FR12345678901',
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    lines,
  });
  let lot;
  let issuer;
  if (mode === 'signed') {
    const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const privateKey = pair.privateKey.export({ format: 'jwk' });
    const exported = pair.publicKey.export({ format: 'jwk' });
    const jwk = { kty: exported.kty, crv: exported.crv, x: exported.x, y: exported.y };
    issuer = { id: 'royalty-source', name: 'Source de test', jwk, approved: true };
    const commitment = await prepareRoyaltyDraft(draft, '0x' + '1'.repeat(64));
    lot = await signRoyaltyLot({
      draft,
      commitment,
      source: issuer,
      privateKey,
      now: Date.now(),
      confirmedComplete: true,
      confirmedEmpty: lines.length === 0,
    });
  } else {
    lot = createDeclaredRoyaltyLot(draft, {
      confirmed: true,
      now: Date.now(),
    });
  }
  const issuerKeyHash = issuer ? await keyFingerprint(issuer.jwk) : undefined;
  const requestContext = {
    requestId: 'royalty-request-id',
    revision: 1,
    organizationId: 'payer-organization',
    partnerId: 'FR12345678901',
    moduleId: 'royalties',
    moduleVersion: 2,
    periodStart: draft.periodStart,
    periodEnd: draft.periodEnd,
    dueDate: '2026-10-10',
    source: issuer
      ? {
          mode: 'signed',
          issuerId: issuer.id,
          keyHash: issuerKeyHash,
          ownerId: 'FR12345678901',
          independentRequired: false,
        }
      : { mode: 'declared' },
    parameters: {
      currency: 'EUR',
      contractId: 'C-1',
      contractVersion: '1',
      productReference,
      rateBps,
    },
  };
  const circuit = await buildRoyaltyCircuit({
    capacity: royaltyCapacity(lines.length),
    requestId: 'royalty-request-id',
    revision: 1,
    requestContextHash: await controlContextHash(requestContext),
    requestContext,
    periodStart: draft.periodStart,
    periodEnd: draft.periodEnd,
    contractId: 'C-1',
    contractVersion: '1',
    productReference,
    rateBps,
    sourceMode: mode,
    ...(issuer ? { issuerId: issuer.id, issuerKeyHash } : {}),
  });
  return {
    draft,
    lot,
    circuit,
    values: royaltyCircuitValues(lot, circuit.royalties),
    issuers: issuer ? [issuer] : [],
    issuer,
  };
}
