import { z } from 'zod';
import { canonical } from './circuit-model.mjs';
import { policySchema } from './attestations.mjs';
import { vatCircuit } from './vat.mjs';
import { ROYALTY_LOT_FORMAT } from './royalties.mjs';

const identifier = z
  .string()
  .min(1)
  .max(128)
  .refine((value) => value === value.trim());
const sourcePolicy = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('declared') }),
  z.strictObject({
    mode: z.literal('signed'),
    issuerId: policySchema.shape.issuerId,
    keyHash: policySchema.shape.keyHash,
    ownerId: identifier,
    independentRequired: z.boolean(),
  }),
]);

const context = z.strictObject({
  requestId: identifier,
  revision: z.number().int().positive(),
  organizationId: identifier,
  partnerId: identifier,
  moduleId: identifier,
  moduleVersion: z.number().int().positive(),
  periodStart: z.iso.date(),
  periodEnd: z.iso.date(),
  dueDate: z.iso.date(),
  source: sourcePolicy,
  parameters: z.unknown(),
});

export const VAT_CONTROL = Object.freeze({
  id: 'vat',
  version: 1,
  title: 'TVA collectée',
  question: 'Quel est le montant de TVA facturée sur la période ?',
  importGuide: 'Importez le relevé de factures et d’avoirs signé par la source convenue.',
  privateFormat: 'clair-vat-batch/2',
  resultKind: 'amount',
  publicFields: Object.freeze([
    'period_start',
    'period_end',
    'invoice_count',
    'sales_vat',
    'credit_vat',
  ]),
  sourceModes: Object.freeze(['signed']),
  parameters: z.strictObject({ currency: z.literal('EUR') }),
  // Existing standalone circuit. It does not bind a funded request to the proof.
  standaloneCircuit: vatCircuit,
  requestCircuit: null,
});

const royaltiesV1 = Object.freeze({
  id: 'royalties',
  version: 1,
  title: 'Redevances sur ventes',
  question: 'Quel montant de redevances est dû pour cette référence sur la période ?',
  importGuide: 'Préparez les ventes et les avoirs par référence pour la période demandée.',
  privateFormat: 'clair-royalty-lines/1',
  resultKind: 'amount',
  publicFields: Object.freeze(['currency', 'netRoyaltyCents']),
  sourceModes: Object.freeze(['declared', 'signed']),
  parameters: z.strictObject({
    currency: z.literal('EUR'),
    contractId: identifier,
    contractVersion: identifier,
    productReference: identifier,
    rateBps: z.number().int().min(0).max(10000),
  }),
  requestCircuit: null,
});
const royaltiesV2 = Object.freeze({
  ...royaltiesV1,
  version: 2,
  importGuide:
    'Importez vos factures UBL 2.1, avec la référence vendeur sur chaque ligne. Les fichiers sont vérifiés sur votre appareil.',
  privateFormat: ROYALTY_LOT_FORMAT,
});

// Only application-owned definitions are registered. Files never supply modules or keys.
export function createControlCatalog(definitions) {
  const entries = new Map();
  for (const definition of definitions) {
    const key = canonical([definition.id, definition.version]);
    if (entries.has(key)) throw Error('Version de contrôle déjà enregistrée.');
    entries.set(key, definition);
  }
  return (id, version) => {
    const definition = entries.get(canonical([id, version]));
    if (!definition) throw Error('Version de contrôle inconnue.');
    return definition;
  };
}

export const getControl = createControlCatalog([VAT_CONTROL, royaltiesV1, royaltiesV2]);

export async function controlContextHash(raw, lookup = getControl) {
  const parsed = context.parse(raw);
  const definition = lookup(parsed.moduleId, parsed.moduleVersion);
  if (!definition.sourceModes.includes(parsed.source.mode)) throw Error('Origine non acceptée.');
  if (parsed.periodStart > parsed.periodEnd) throw Error('Période inversée.');
  parsed.parameters = definition.parameters.parse(parsed.parameters);
  const input = canonical(['clair-control-context/1', parsed]);
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}
