import { z } from 'zod';
import { ENGINE } from './engines.mjs';
import { royaltyDraftFromLot, royaltySummary } from './royalties.mjs';
import { vatTextField } from './vat.mjs';
import {
  hashControlContext as controlContextHash,
  controlContextSchema,
} from './control-context.mjs';

export const ROYALTY_CIRCUIT_CAPACITIES = Object.freeze([10, 25, 50]);
export const ROYALTY_AMOUNT_MAX = 4294967295;

const identifier = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine((value) => ![...value].some((character) => character.charCodeAt(0) < 32));
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  });
const commonConfig = {
  format: z.literal('clair-royalty-circuit/1'),
  requestId: identifier,
  revision: z.number().int().min(1).max(1000000),
  requestContextHash: z.string().regex(/^[a-f0-9]{64}$/),
  requestContext: controlContextSchema.extend({
    parameters: z.strictObject({
      currency: z.literal('EUR'),
      contractId: identifier,
      contractVersion: identifier,
      productReference: identifier,
      rateBps: z.number().int().min(0).max(10000),
    }),
  }),
  capacity: z
    .number()
    .int()
    .refine((value) => ROYALTY_CIRCUIT_CAPACITIES.includes(value)),
  periodStart: date,
  periodEnd: date,
  contractId: identifier,
  contractVersion: identifier,
  productReference: identifier,
  productHash: z.string().regex(/^0x[0-9a-f]{64}$/),
  rateBps: z.number().int().min(0).max(10000),
};
export const royaltyCircuitConfigSchema = z.discriminatedUnion('sourceMode', [
  z.strictObject({ ...commonConfig, sourceMode: z.literal('declared') }),
  z.strictObject({
    ...commonConfig,
    sourceMode: z.literal('signed'),
    issuerId: z.string().regex(/^[a-z0-9-]{1,40}$/),
    issuerKeyHash: z.string().regex(/^[a-f0-9]{64}$/),
  }),
]);

export const royaltyCircuitInputs = () =>
  [
    { id: 'period_start', label: 'Début de période', type: 'date' },
    { id: 'period_end', label: 'Fin de période', type: 'date' },
    { id: 'document_count', label: 'Nombre de pièces', type: 'number' },
    { id: 'line_count', label: 'Nombre de lignes', type: 'number' },
    { id: 'rate_bps', label: 'Taux de redevance en points de base', type: 'number' },
    { id: 'royalty_amount_cents', label: 'Montant de redevance en centimes', type: 'number' },
    { id: 'royalty_negative', label: 'Régularisation négative', type: 'boolean' },
    { id: 'source_signed', label: 'Source signataire vérifiée', type: 'boolean' },
  ].map((input) => ({ ...input, visibility: 'public', source: 'declared' }));

export async function buildRoyaltyCircuit({
  capacity,
  productReference,
  requestContext,
  ...request
}) {
  const parsedContext = controlContextSchema.parse(requestContext);
  const requestContextHash = await controlContextHash(parsedContext);
  if (request.requestContextHash !== requestContextHash)
    throw Error('L’empreinte ne correspond pas au contexte figé de la demande.');
  const productHash = await vatTextField('clair-royalty-product/1:' + productReference);
  const config = royaltyCircuitConfigSchema.parse({
    ...request,
    format: 'clair-royalty-circuit/1',
    capacity,
    productReference,
    requestContext: parsedContext,
    productHash,
  });
  validateRequestContext(config);
  if (config.periodStart > config.periodEnd) throw Error('La période de la demande est inversée.');
  const name = 'Redevances par produit · ' + config.capacity + ' lignes maximum';
  const description =
    'Prouve le montant par produit en centimes sur les dates de facture inclusives, à partir de toutes les ventes et de tous les avoirs du lot.';
  return {
    version: 2,
    engine: ENGINE,
    name,
    description,
    inputs: royaltyCircuitInputs(),
    root: { kind: 'constant', type: 'boolean', value: true },
    royalties: config,
  };
}

export function validateRoyaltyCircuit(circuit) {
  if (circuit.version !== 2 || circuit.engine !== ENGINE)
    throw Error('Le circuit Redevances exige Noir et sa version publique actuelle.');
  const config = royaltyCircuitConfigSchema.parse(circuit.royalties);
  validateRequestContext(config);
  if (config.periodStart > config.periodEnd) throw Error('La période de la demande est inversée.');
  const expected = {
    name: 'Redevances par produit · ' + config.capacity + ' lignes maximum',
    description:
      'Prouve le montant par produit en centimes sur les dates de facture inclusives, à partir de toutes les ventes et de tous les avoirs du lot.',
    inputs: royaltyCircuitInputs(),
    root: { kind: 'constant', type: 'boolean', value: true },
  };
  if (
    circuit.name !== expected.name ||
    circuit.description !== expected.description ||
    JSON.stringify(circuit.inputs) !== JSON.stringify(expected.inputs) ||
    JSON.stringify(circuit.root) !== JSON.stringify(expected.root)
  )
    throw Error('Le descripteur du circuit Redevances est fixe.');
  return circuit;
}

function validateRequestContext(config) {
  const context = config.requestContext;
  const parameters = context.parameters;
  if (
    context.requestId !== config.requestId ||
    context.revision !== config.revision ||
    context.moduleId !== 'royalties' ||
    context.moduleVersion !== 2 ||
    context.periodStart !== config.periodStart ||
    context.periodEnd !== config.periodEnd ||
    parameters?.currency !== 'EUR' ||
    parameters?.contractId !== config.contractId ||
    String(parameters?.contractVersion) !== config.contractVersion ||
    parameters?.productReference !== config.productReference ||
    parameters?.rateBps !== config.rateBps ||
    context.source.mode !== config.sourceMode ||
    (config.sourceMode === 'signed' &&
      (context.source.issuerId !== config.issuerId ||
        context.source.keyHash !== config.issuerKeyHash))
  )
    throw Error('Les paramètres du circuit ne correspondent pas au contexte de la demande.');
}

export async function validateRoyaltyCircuitBinding(rawCircuit) {
  const circuit = validateRoyaltyCircuit(rawCircuit);
  const config = circuit.royalties;
  if ((await controlContextHash(config.requestContext)) !== config.requestContextHash)
    throw Error('L’empreinte ne correspond pas au contexte figé de la demande.');
  if (
    (await vatTextField('clair-royalty-product/1:' + config.productReference)) !==
    config.productHash
  )
    throw Error('L’empreinte du produit ne correspond pas à sa référence.');
  return circuit;
}

export function royaltyCapacity(lineCount) {
  if (
    !Number.isInteger(lineCount) ||
    lineCount < 0 ||
    lineCount > ROYALTY_CIRCUIT_CAPACITIES.at(-1)
  )
    throw Error('Ce pilote accepte jusqu’à 50 lignes par lot de preuve.');
  return ROYALTY_CIRCUIT_CAPACITIES.find((capacity) => lineCount <= capacity);
}

export function royaltyCircuitValues(rawLot, rawConfig) {
  const config = royaltyCircuitConfigSchema.parse(rawConfig);
  const { draft, documentCount, lineCount, products } = royaltySummary(
    royaltyDraftFromLot(rawLot),
    { allowEmpty: rawLot.mode === 'signed' },
  );
  if (
    draft.periodStart !== config.periodStart ||
    draft.periodEnd !== config.periodEnd ||
    lineCount > config.capacity ||
    (rawLot.mode === 'signed') !== (config.sourceMode === 'signed')
  )
    throw Error('Le lot ne correspond pas à la demande figée ou dépasse la capacité du circuit.');
  const baseCents =
    products.find((product) => product.reference === config.productReference)?.netCents ?? 0;
  const roundedMagnitude = (BigInt(Math.abs(baseCents)) * BigInt(config.rateBps) + 5000n) / 10000n;
  if (roundedMagnitude > BigInt(ROYALTY_AMOUNT_MAX))
    throw Error('Le montant dépasse la borne publique du circuit (42 949 672,95 €).');
  return {
    period_start: Number(draft.periodStart.replaceAll('-', '')),
    period_end: Number(draft.periodEnd.replaceAll('-', '')),
    document_count: documentCount,
    line_count: lineCount,
    rate_bps: config.rateBps,
    royalty_amount_cents: Number(roundedMagnitude),
    royalty_negative: baseCents < 0 && roundedMagnitude !== 0n,
    source_signed: config.sourceMode === 'signed',
  };
}
