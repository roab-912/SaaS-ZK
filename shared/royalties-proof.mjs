import { royaltyManifestSchema, verifyRoyaltySignature } from './royalties.mjs';
import { royaltyCircuitConfigSchema } from './royalties-circuit.mjs';
import { vatTextField } from './vat.mjs';

export async function verifyRoyaltyProofSource(envelope, issuers = [], now = Date.now()) {
  const config = royaltyCircuitConfigSchema.parse(envelope.circuit.royalties);
  if (config.sourceMode === 'declared') return null;

  const manifest = royaltyManifestSchema.parse(envelope.royaltyManifest);
  const source = issuers.find((issuer) => issuer.id === config.issuerId);
  let reason = '';
  try {
    if (!source || source.approved === false) throw Error('Source non approuvée ou révoquée.');
    if (
      manifest.issuerId !== config.issuerId ||
      manifest.keyHash !== config.issuerKeyHash ||
      manifest.periodStart !== config.periodStart ||
      manifest.periodEnd !== config.periodEnd
    )
      throw Error('Le manifeste ne correspond pas à la source ou à la période de la demande.');
    if (
      BigInt(manifest.commitment) !== BigInt(envelope.publicInputs.at(-2)) ||
      BigInt(manifest.companyHash) !== BigInt(envelope.publicInputs.at(-1)) ||
      manifest.documentCount !== Number(envelope.publicInputs[4]) ||
      manifest.lineCount !== Number(envelope.publicInputs[5])
    )
      throw Error('Le manifeste ne correspond pas aux données prouvées.');
    if (
      manifest.companyHash !== (await vatTextField('clair-royalty-company/1:' + manifest.companyId))
    )
      throw Error('L’identifiant de l’entreprise ne correspond pas à son empreinte.');
    const closesAt = Date.parse(manifest.periodEnd + 'T23:59:59.999Z');
    if (
      Date.parse(manifest.issuedAt) < closesAt ||
      Date.parse(manifest.issuedAt) > now ||
      Date.parse(manifest.expiresAt) <= now
    )
      throw Error('Le manifeste signé est expiré ou sa période n’était pas clôturée.');
    if (!(await verifyRoyaltySignature(manifest, source.jwk)))
      throw Error('La signature du lot est invalide pour la clé approuvée.');
  } catch (error) {
    reason = error.message || 'Provenance du lot signée invalide.';
  }

  return {
    inputId: 'royalty_lot',
    issuerId: manifest.issuerId,
    issuerName: source?.name ?? manifest.issuerId,
    keyHash: manifest.keyHash,
    expiresAt: manifest.expiresAt,
    valid: !reason,
    certified: !reason,
    reason: reason || 'Signature valide · source approuvée',
  };
}
