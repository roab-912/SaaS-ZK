import { z } from 'zod';
import { getControl } from './control-catalog.mjs';
import { snapshotAge, revocationFingerprint, verificationPrograms } from './trust-snapshot.mjs';
import { ZK_ENGINES } from './engines.mjs';
import { vatMoney } from './vat.mjs';

export const expectedContextSchema = z.strictObject({
  format: z.literal('clair-expected/1'),
  requestContextHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export const expectedContextFile = (hash) =>
  expectedContextSchema.parse({ format: 'clair-expected/1', requestContextHash: hash });
export const unsupportedMessage =
  'Version de preuve, de règle ou de moteur non prise en charge. Actualisez le vérificateur.';
export function unsupportedVersion(raw) {
  const circuit = raw?.circuit;
  if (!circuit) return false;
  const config = circuit.royalties ?? circuit.vat;
  const context = config?.requestContext;
  if (
    typeof raw.format === 'string' &&
    raw.format.startsWith('clair-proof/') &&
    !/^clair-proof\/(?:[1-4]|vat-[12]|royalty-1)$/.test(raw.format)
  )
    return true;
  if (raw.engine && !ZK_ENGINES.some((e) => e.id === raw.engine)) return true;
  if (circuit.version && ![1, 2].includes(circuit.version)) return true;
  if (circuit.vat?.programVersion !== undefined && ![2, 3].includes(circuit.vat.programVersion))
    return true;
  if (circuit.royalties && circuit.royalties.format !== 'clair-royalty-circuit/1') return true;
  return (
    !!context &&
    !verificationPrograms.some(
      ([module, version]) => context.moduleId === module && context.moduleVersion === version,
    )
  );
}
const day = (s) => s.split('-').reverse().join('/');
const stamp = (iso) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'UTC' }) + ' UTC';
export function summarizePublicControl(envelope) {
  const config = envelope.circuit.vat ?? envelope.circuit.royalties;
  const ctx = config?.requestContext;
  if (!ctx) return null;
  const fields = Object.fromEntries(envelope.publicData.map((f) => [f.id, f.value]));
  const vat = ctx.moduleId === 'vat';
  const module = getControl(ctx.moduleId, ctx.moduleVersion);
  const cents = vat
    ? fields.sales_vat - fields.credit_vat
    : (fields.royalty_negative ? -1 : 1) * fields.royalty_amount_cents;
  const direction =
    cents === 0
      ? 'Solde nul'
      : vat
        ? cents < 0
          ? 'Avoirs supérieurs aux ventes'
          : 'TVA facturée après avoirs'
        : cents < 0
          ? 'Régularisation en faveur du licencié'
          : 'Redevances dues au donneur de licence';
  const description = vat
    ? fields.invoice_count +
      ' pièces · TVA des ventes ' +
      vatMoney(fields.sales_vat) +
      ' · TVA des avoirs ' +
      vatMoney(fields.credit_vat)
    : 'Contrat ' +
      ctx.parameters.contractId +
      ' v' +
      ctx.parameters.contractVersion +
      ' · Produit ' +
      ctx.parameters.productReference +
      ' · Taux ' +
      (ctx.parameters.rateBps / 100).toLocaleString('fr-FR') +
      ' % · ' +
      fields.document_count +
      ' pièces · ' +
      fields.line_count +
      ' lignes';
  return {
    question: module.question,
    rule: module.title + ' · version ' + ctx.moduleVersion,
    version: envelope.format,
    period: day(ctx.periodStart) + ' au ' + day(ctx.periodEnd),
    partner: ctx.partnerId,
    cents,
    amount: vatMoney(cents),
    currency: 'EUR',
    direction,
    description,
    sourceMode: ctx.source.mode,
    issuer: ctx.source.issuerId ?? null,
    owner: ctx.source.ownerId ?? null,
    company: (envelope.vatManifest ?? envelope.royaltyManifest)?.companyId ?? null,
    limit: vat
      ? 'La signature porte sur la clôture du lot. Elle ne vaut pas validation fiscale.'
      : ctx.source.mode === 'declared'
        ? 'Le répondant déclare le lot complet. Aucune source ne certifie les ventes.'
        : 'La source signe la clôture du lot. Le calcul ne détecte pas les ventes omises avant la signature.',
  };
}
const provenance = {
  declared: 'Données déclarées · origine non certifiée',
  approved: 'Signature valide · clé approuvée',
  revoked: 'Source révoquée dans ce registre',
  unknown: 'Source inconnue de ce registre',
  rotated: 'Clé remplacée ou différente de celle attendue',
  expired: 'Signature expirée',
  futureSignature: 'Signature datée dans le futur',
  invalid: 'Signature ou rattachement du lot invalide',
  stale: 'Registre périmé · actualisez les sources',
  future: 'Registre daté dans le futur · vérifiez l’horloge',
  unavailable: 'Registre indisponible · confiance non évaluée',
};
const comparison = {
  unchecked: 'Concordance non évaluée · aucune demande indépendante fournie',
  match: 'La preuve correspond à la demande attendue.',
  different: 'La preuve ne correspond pas à la demande attendue.',
  unverified: 'Concordance non établie · calcul invalide',
};
// The caller supplies the issuer registry separately from the parsed public proof.
export async function controlVerdict(
  envelope,
  result,
  snapshot,
  expected = null,
  now = Date.now(),
) {
  const summary = summarizePublicControl(envelope);
  if (!summary) return null;
  const hash = (envelope.circuit.vat ?? envelope.circuit.royalties).requestContextHash;
  const proofValid = result.proofValid ?? result.valid;
  const context = !expected
    ? 'unchecked'
    : expectedContextSchema.parse(expected).requestContextHash !== hash
      ? 'different'
      : proofValid
        ? 'match'
        : 'unverified';
  const m = envelope.vatManifest ?? envelope.royaltyManifest;
  let trust = 'declared',
    observation = '';
  if (summary.sourceMode === 'signed') {
    const registered = snapshot?.issuers.find((i) => i.id === m.issuerId);
    const age = snapshot ? snapshotAge(snapshot, now) : 'unavailable';
    const revoked =
      snapshot?.revoked?.length &&
      snapshot.revoked.includes(await revocationFingerprint(m.issuerId, m.keyHash));
    if (!snapshot) trust = 'unavailable';
    else if (revoked) trust = 'revoked';
    else if (!registered) trust = 'unknown';
    else if (registered.keyHash !== m.keyHash) trust = 'rotated';
    else if (Date.parse(m.expiresAt) <= now) trust = 'expired';
    else if (Date.parse(m.issuedAt) > now) trust = 'futureSignature';
    else if (!result.sources?.[0]?.valid) trust = 'invalid';
    else trust = age === 'current' ? 'approved' : age;
    const source = registered?.name ?? m.issuerId;
    observation =
      'Source ' +
      source +
      ' (' +
      m.issuerId +
      ') · Responsable indiqué dans la demande · ' +
      summary.owner +
      ' · Entreprise du lot · ' +
      m.companyId +
      '.';
    if (registered?.keyHash === m.keyHash)
      observation += ' Clé approuvée selon le registre du ' + stamp(snapshot.exportedAt) + '.';
    else if (snapshot) observation += ' Registre consulté au ' + stamp(snapshot.exportedAt) + '.';
  }
  return {
    ...summary,
    proofValid,
    trust,
    context,
    valid:
      !!result.valid &&
      !!proofValid &&
      ['approved', 'declared'].includes(trust) &&
      context !== 'different',
    calculation: proofValid ? 'Calcul vérifié' : 'Calcul invalide',
    provenance: provenance[trust],
    observation,
    comparison: comparison[context],
  };
}
