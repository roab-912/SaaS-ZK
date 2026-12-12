import { z } from 'zod';
import { keyFingerprint, publicKeySchema } from './attestations.mjs';
import { VAT_FIELD, vatTextField } from './vat.mjs';

export const ROYALTY_LOT_FORMAT = 'clair-royalty-lot/1';
export const ROYALTY_DRAFT_FORMAT = 'clair-royalty-draft/1';
export const ROYALTY_LIMITS = Object.freeze({
  documents: 500,
  lines: 25000,
  lineCents: 1000000000000,
});
export const ROYALTY_DOMAIN = 0x52594c31;

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(
    (value) =>
      ![...value].some((character) => {
        const codePoint = character.codePointAt(0);
        return codePoint < 32 || codePoint === 127;
      }),
    'Identifiant invalide.',
  );
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });
const royaltyLineSchema = z
  .strictObject({
    documentId: identifier,
    lineId: identifier,
    kind: z.enum(['sale', 'credit']),
    date,
    productReference: identifier,
    netCents: z.number().int().min(0).max(ROYALTY_LIMITS.lineCents),
    creditReference: identifier.optional(),
  })
  .superRefine((line, ctx) => {
    if (
      line.kind === 'credit' &&
      (!line.creditReference || line.creditReference === line.documentId)
    )
      ctx.addIssue({ code: 'custom', message: 'Un avoir doit référencer une vente distincte.' });
    if (line.kind === 'sale' && line.creditReference)
      ctx.addIssue({ code: 'custom', message: 'Une vente ne doit pas référencer un avoir.' });
  });

const dataFields = {
  companyId: identifier,
  periodStart: date,
  periodEnd: date,
  currency: z.literal('EUR'),
  lines: z.array(royaltyLineSchema).max(ROYALTY_LIMITS.lines),
};
const dataSchema = z.strictObject(dataFields);
export const royaltyDraftSchema = z.strictObject({
  format: z.literal(ROYALTY_DRAFT_FORMAT),
  ...dataFields,
});

const field = z
  .string()
  .regex(/^0x[0-9a-f]{64}$/)
  .refine((value) => BigInt(value) > 0n && BigInt(value) < VAT_FIELD);
const manifestPayloadShape = {
  format: z.literal('clair-royalty-manifest/1'),
  issuerId: z.string().regex(/^[a-z0-9-]{1,40}$/),
  keyHash: z.string().regex(/^[a-f0-9]{64}$/),
  companyId: identifier,
  companyHash: field,
  periodStart: date,
  periodEnd: date,
  currency: z.literal('EUR'),
  scope: z.literal('sales-and-credit-notes/invoice-date'),
  complete: z.literal(true),
  revision: z.number().int().min(1).max(1000000),
  documentCount: z.number().int().min(0).max(ROYALTY_LIMITS.documents),
  lineCount: z.number().int().min(0).max(ROYALTY_LIMITS.lines),
  previousCommitment: field.optional(),
  commitment: field,
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
};
const manifestPayloadSchema = z.strictObject(manifestPayloadShape);
function manifestRefinement(manifest, ctx) {
  if (manifest.periodStart > manifest.periodEnd)
    ctx.addIssue({ code: 'custom', message: 'La période est inversée.' });
  if ((manifest.lineCount === 0) !== (manifest.documentCount === 0))
    ctx.addIssue({ code: 'custom', message: 'Une clôture vide ne doit compter aucune pièce.' });
  if ((manifest.revision === 1) === Boolean(manifest.previousCommitment))
    ctx.addIssue({
      code: 'custom',
      message: 'Le lien de révision ne correspond pas au numéro de révision.',
    });
}
export const royaltyManifestSchema = z
  .strictObject({
    ...manifestPayloadShape,
    signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
  })
  .superRefine(manifestRefinement);

const declaredLotSchema = z.strictObject({
  format: z.literal(ROYALTY_LOT_FORMAT),
  mode: z.literal('declared'),
  revision: z.number().int().min(1).max(1000000),
  declaredAt: z.string().datetime(),
  declarationComplete: z.literal(true),
  ...dataFields,
});
const signedLotSchema = z.strictObject({
  format: z.literal(ROYALTY_LOT_FORMAT),
  mode: z.literal('signed'),
  manifest: royaltyManifestSchema,
  blinding: field,
  ...dataFields,
});
export const royaltyLotSchema = z.discriminatedUnion('mode', [declaredLotSchema, signedLotSchema]);

export function createRoyaltyDraft(raw) {
  return royaltyDraftSchema.parse({ format: ROYALTY_DRAFT_FORMAT, currency: 'EUR', ...raw });
}

function royaltyData(draft) {
  return {
    companyId: draft.companyId,
    periodStart: draft.periodStart,
    periodEnd: draft.periodEnd,
    currency: draft.currency,
    lines: draft.lines,
  };
}

export function royaltyDraftFromLot(raw) {
  const lot = royaltyLotSchema.parse(raw);
  return createRoyaltyDraft({
    companyId: lot.companyId,
    periodStart: lot.periodStart,
    periodEnd: lot.periodEnd,
    currency: lot.currency,
    lines: lot.lines,
  });
}

export function royaltySummary(raw, { allowEmpty = false } = {}) {
  const draft = royaltyDraftSchema.parse(raw);
  if (draft.periodStart > draft.periodEnd) throw Error('La période est inversée.');
  if (!draft.lines.length && !allowEmpty)
    throw Error('Aucune ligne trouvée : importez des ventes ou demandez une clôture signée vide.');

  const ids = new Set();
  const documents = new Map();
  for (const line of draft.lines) {
    if (line.date < draft.periodStart || line.date > draft.periodEnd)
      throw Error('Une ligne de vente ou d’avoir est hors période.');
    const identity = JSON.stringify([line.documentId, line.lineId]);
    if (ids.has(identity)) throw Error('Numéro de ligne présent plusieurs fois dans le lot.');
    ids.add(identity);
    const previous = documents.get(line.documentId);
    if (
      previous &&
      (previous.kind !== line.kind ||
        previous.date !== line.date ||
        previous.creditReference !== line.creditReference)
    )
      throw Error('Les informations d’une même pièce sont incohérentes.');
    if (previous) previous.products.add(line.productReference);
    else
      documents.set(line.documentId, {
        kind: line.kind,
        date: line.date,
        creditReference: line.creditReference,
        products: new Set([line.productReference]),
      });
  }
  if (documents.size > ROYALTY_LIMITS.documents)
    throw Error('Le lot dépasse la limite de 500 pièces.');

  const salesByProduct = new Map();
  const creditsByProduct = new Map();
  let sales = 0;
  let credits = 0;
  for (const line of draft.lines) {
    const related = line.creditReference ? documents.get(line.creditReference) : null;
    if (related && (related.kind !== 'sale' || !related.products.has(line.productReference)))
      throw Error('La référence de l’avoir ne correspond pas à une vente du même produit.');
    const destination = line.kind === 'sale' ? salesByProduct : creditsByProduct;
    destination.set(
      line.productReference,
      (destination.get(line.productReference) ?? 0) + line.netCents,
    );
    if (line.kind === 'sale') sales += line.netCents;
    else credits += line.netCents;
  }
  if (
    ![
      sales,
      credits,
      sales - credits,
      ...salesByProduct.values(),
      ...creditsByProduct.values(),
    ].every(Number.isSafeInteger)
  )
    throw Error('Le total du lot dépasse la limite de calcul exacte.');
  const products = [...new Set([...salesByProduct.keys(), ...creditsByProduct.keys()])].sort();
  return {
    draft,
    documentCount: documents.size,
    lineCount: draft.lines.length,
    salesCents: sales,
    creditCents: credits,
    netCents: sales - credits,
    products: products.map((reference) => ({
      reference,
      salesCents: salesByProduct.get(reference) ?? 0,
      creditCents: creditsByProduct.get(reference) ?? 0,
      netCents: (salesByProduct.get(reference) ?? 0) - (creditsByProduct.get(reference) ?? 0),
    })),
  };
}

function manifestBytes(manifest) {
  return new TextEncoder().encode(
    JSON.stringify([
      manifest.format,
      manifest.issuerId,
      manifest.keyHash,
      manifest.companyId,
      manifest.companyHash,
      manifest.periodStart,
      manifest.periodEnd,
      manifest.currency,
      manifest.scope,
      manifest.complete,
      manifest.revision,
      manifest.documentCount,
      manifest.lineCount,
      manifest.previousCommitment ?? null,
      manifest.commitment,
      manifest.issuedAt,
      manifest.expiresAt,
    ]),
  );
}
const encode = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const decode = (value) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/') + '=='), (c) =>
    c.charCodeAt(0),
  );

function validateManifestWindow(manifest) {
  const closesAt = Date.parse(manifest.periodEnd + 'T23:59:59.999Z');
  if (
    Date.parse(manifest.issuedAt) < closesAt ||
    Date.parse(manifest.expiresAt) <= Date.parse(manifest.issuedAt)
  )
    throw Error('La source ne peut signer qu’une période clôturée avec une expiration valide.');
}

export async function signRoyaltyLot({
  draft: rawDraft,
  commitment,
  source,
  privateKey,
  revision = 1,
  previousManifest: rawPreviousManifest,
  now = Date.now(),
  confirmedComplete = false,
  confirmedEmpty = false,
}) {
  if (!confirmedComplete) throw Error('Confirmez que le lot est complet avant de le signer.');
  const { draft } = royaltySummary(rawDraft, { allowEmpty: true });
  if (!draft.lines.length && !confirmedEmpty)
    throw Error('Confirmez explicitement la clôture vide à signer.');
  if (now < Date.parse(draft.periodEnd + 'T23:59:59.999Z'))
    throw Error('La période doit être clôturée avant la signature.');
  if (
    !source?.id ||
    !source?.jwk ||
    !commitment?.commitment ||
    !commitment?.companyHash ||
    !commitment?.blinding
  )
    throw Error('Source ou engagement du lot manquant.');
  const companyHash = await vatTextField('clair-royalty-company/1:' + draft.companyId);
  if (companyHash !== commitment.companyHash)
    throw Error('L’entreprise de l’engagement est incohérente.');
  let previousCommitment;
  if (rawPreviousManifest) {
    const previous = royaltyManifestSchema.parse(rawPreviousManifest);
    if (
      previous.issuerId !== source.id ||
      previous.companyId !== draft.companyId ||
      previous.periodStart !== draft.periodStart ||
      previous.periodEnd !== draft.periodEnd ||
      previous.revision >= 1000000 ||
      !(await verifyRoyaltySignature(previous, source.jwk))
    )
      throw Error(
        'La révision précédente ne correspond pas à cette source, entreprise ou période.',
      );
    revision = previous.revision + 1;
    previousCommitment = previous.commitment;
  } else if (revision !== 1) {
    throw Error('Une révision supérieure à 1 doit référencer le lot signé précédent.');
  }
  const issued = new Date(now).toISOString();
  const payload = {
    format: 'clair-royalty-manifest/1',
    issuerId: source.id,
    keyHash: await keyFingerprint(source.jwk),
    companyId: draft.companyId,
    companyHash,
    periodStart: draft.periodStart,
    periodEnd: draft.periodEnd,
    currency: 'EUR',
    scope: 'sales-and-credit-notes/invoice-date',
    complete: true,
    revision,
    documentCount: royaltySummary(draft, { allowEmpty: true }).documentCount,
    lineCount: draft.lines.length,
    ...(previousCommitment ? { previousCommitment } : {}),
    commitment: commitment.commitment,
    issuedAt: issued,
    expiresAt: new Date(now + 90 * 86400000).toISOString(),
  };
  const manifest = { ...manifestPayloadSchema.parse(payload), signature: '' };
  const key = await crypto.subtle.importKey(
    'jwk',
    privateKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  manifest.signature = encode(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, manifestBytes(manifest)),
  );
  const signedManifest = royaltyManifestSchema.parse(manifest);
  if (!(await verifyRoyaltySignature(signedManifest, source.jwk)))
    throw Error('La clé privée ne correspond pas à la source choisie.');
  return royaltyLotSchema.parse({
    format: ROYALTY_LOT_FORMAT,
    mode: 'signed',
    manifest: signedManifest,
    blinding: commitment.blinding,
    ...dataSchema.parse(royaltyData(draft)),
  });
}

export function createDeclaredRoyaltyLot(
  rawDraft,
  { confirmed = false, now = Date.now(), revision = 1 } = {},
) {
  if (!confirmed) throw Error('Confirmez votre déclaration d’exhaustivité.');
  const { draft } = royaltySummary(rawDraft);
  return royaltyLotSchema.parse({
    format: ROYALTY_LOT_FORMAT,
    mode: 'declared',
    revision,
    declaredAt: new Date(now).toISOString(),
    declarationComplete: true,
    ...dataSchema.parse(royaltyData(draft)),
  });
}

export async function verifyRoyaltySignature(rawManifest, rawPublicKey) {
  try {
    const manifest = royaltyManifestSchema.parse(rawManifest);
    const jwk = publicKeySchema.parse(rawPublicKey);
    if (manifest.keyHash !== (await keyFingerprint(jwk))) return false;
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      decode(manifest.signature),
      manifestBytes(manifest),
    );
  } catch {
    return false;
  }
}

export async function verifyRoyaltyLot(raw, issuers = [], now = Date.now(), verifyCommitment) {
  const lot = royaltyLotSchema.parse(raw);
  const summary = royaltySummary(royaltyDraftFromLot(lot), { allowEmpty: lot.mode === 'signed' });
  if (lot.mode === 'declared')
    return {
      valid: true,
      certified: false,
      mode: 'declared',
      summary,
      reason: 'Données déclarées, sans signature de source.',
    };
  const manifest = lot.manifest;
  const source = issuers.find((issuer) => issuer.id === manifest.issuerId);
  let reason = '';
  try {
    validateManifestWindow(manifest);
    if (
      manifest.companyId !== lot.companyId ||
      manifest.periodStart !== lot.periodStart ||
      manifest.periodEnd !== lot.periodEnd ||
      manifest.lineCount !== summary.lineCount ||
      manifest.documentCount !== summary.documentCount ||
      manifest.companyHash !== (await vatTextField('clair-royalty-company/1:' + lot.companyId))
    )
      throw Error('Le manifeste ne correspond pas au lot.');
    if (Date.parse(manifest.issuedAt) > now || Date.parse(manifest.expiresAt) <= now)
      throw Error('Le lot signé est expiré ou pas encore valable.');
    if (!source || source.approved === false) throw Error('Source non approuvée ou révoquée.');
    if (!(await verifyRoyaltySignature(manifest, source.jwk)))
      throw Error('Signature du lot incorrecte.');
    if (typeof verifyCommitment !== 'function')
      throw Error('Recalculez l’engagement du lot sur l’appareil avant toute vérification.');
    if (!(await verifyCommitment(lot)))
      throw Error('Le contenu du lot ne correspond pas à l’engagement signé.');
  } catch (error) {
    reason = error.message;
  }
  return {
    valid: !reason,
    certified: !reason,
    mode: 'signed',
    issuerId: manifest.issuerId,
    issuerName: source?.name ?? manifest.issuerId,
    keyHash: manifest.keyHash,
    expiresAt: manifest.expiresAt,
    summary,
    reason: reason || 'Signature valide · source approuvée',
  };
}
