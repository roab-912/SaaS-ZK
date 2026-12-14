import { z } from 'zod';
import { vatCircuit, buildFundedVatCircuit, validateVatBinding } from './vat.mjs';
import { ROYALTY_LOT_FORMAT } from './royalties.mjs';
import { canonical } from './canonical.mjs';
import { buildRoyaltyCircuit, validateRoyaltyCircuitBinding } from './royalties-circuit.mjs';
import { controlContextSchema, identifier, hashControlContext } from './control-context.mjs';
export { controlContextSchema } from './control-context.mjs';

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

// The binding and receipt belong to the approved version, not to the submitted file.
function bound(config, context, hash) {
  return (
    !!config &&
    config.requestContextHash === hash &&
    canonical(config.requestContext) === canonical(context)
  );
}
const fundedVat = Object.freeze({
  ...VAT_CONTROL,
  version: 2,
  title: 'TVA facturée',
  importGuide:
    'Préparez le lot .clair signé par la source convenue ou vos factures et avoirs UBL à faire signer.',
  requestCircuit: buildFundedVatCircuit,
  matchesRequest: (circuit, context, hash) => bound(circuit.vat, context, hash),
  validateBinding: validateVatBinding,
  receiptFields: ({ sales_vat, credit_vat, invoice_count }) => ({
    salesCents: sales_vat,
    creditCents: credit_vat,
    invoiceCount: invoice_count,
    amountCents: sales_vat - credit_vat,
  }),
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
  requestCircuit: buildRoyaltyCircuit,
  matchesRequest: (circuit, context, hash) => bound(circuit.royalties, context, hash),
  validateBinding: validateRoyaltyCircuitBinding,
  receiptFields: ({ royalty_amount_cents, royalty_negative }) => ({
    amountCents: royalty_amount_cents * (royalty_negative ? -1 : 1),
  }),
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

export const fundedControls = Object.freeze([fundedVat, royaltiesV2]);
// This registry is assembled in code at startup. No route accepts definitions.
export function createFundedRegistry(additions = []) {
  const active = [...fundedControls, ...additions];
  const ids = active.map((c) => c.id);
  if (new Set(ids).size !== ids.length) throw Error('Plusieurs versions actives du même contrôle.');
  for (const definition of active) {
    for (const method of ['requestCircuit', 'matchesRequest', 'validateBinding', 'receiptFields']) {
      if (typeof definition[method] !== 'function')
        throw Error('Définition de contrôle incomplète.');
    }
  }
  return Object.freeze({
    ids: Object.freeze(ids),
    getControl: createControlCatalog([VAT_CONTROL, royaltiesV1, ...active]),
    currentControl(id) {
      const control = active.find((item) => item.id === id);
      if (!control) throw Error('Contrôle inconnu.');
      return control;
    },
  });
}
export const controlRegistry = createFundedRegistry();
export const { currentControl, getControl } = controlRegistry;

export async function controlContextHash(raw, lookup = getControl) {
  const parsed = controlContextSchema.parse(raw);
  const definition = lookup(parsed.moduleId, parsed.moduleVersion);
  if (!definition.sourceModes.includes(parsed.source.mode)) throw Error('Origine non acceptée.');
  if (parsed.periodStart > parsed.periodEnd) throw Error('Période inversée.');
  parsed.parameters = definition.parameters.parse(parsed.parameters);
  return hashControlContext(parsed);
}
