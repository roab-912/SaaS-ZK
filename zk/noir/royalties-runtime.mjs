import { BarretenbergSync, Fr } from '@aztec/bb.js';
import { VAT_FIELD, vatHex, vatTextField } from '../../shared/vat.mjs';
import {
  ROYALTY_DOMAIN,
  royaltyDraftFromLot,
  royaltySummary,
  royaltyLotSchema,
} from '../../shared/royalties.mjs';

let initialized;
async function hasher() {
  const api = await (initialized ??= BarretenbergSync.initSingleton().catch((error) => {
    initialized = undefined;
    throw error;
  }));
  return (values) =>
    vatHex(BigInt(api.poseidon2Hash(values.map((value) => new Fr(BigInt(value)))).toString()));
}

function makeBlinding() {
  const random = crypto.getRandomValues(new Uint8Array(32));
  return vatHex(
    (BigInt('0x' + Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('')) %
      (VAT_FIELD - 1n)) +
      1n,
  );
}

function validBlinding(blinding) {
  if (
    !/^0x[0-9a-f]{64}$/.test(blinding) ||
    BigInt(blinding) <= 0n ||
    BigInt(blinding) >= VAT_FIELD
  )
    throw Error('Masque de confidentialité invalide.');
}

async function entries(draft) {
  return Promise.all(
    draft.lines.map(async (line) => ({
      row: [
        Number(line.date.replaceAll('-', '')),
        line.kind === 'credit' ? 1 : 0,
        line.netCents,
      ],
      metadata: [
        await vatTextField('clair-royalty-document/1:' + line.documentId),
        await vatTextField('clair-royalty-line/1:' + line.lineId),
        await vatTextField('clair-royalty-product/1:' + line.productReference),
        line.creditReference
          ? await vatTextField('clair-royalty-document/1:' + line.creditReference)
          : '0x0',
      ],
    })),
  );
}

async function commit(draft, items, blinding) {
  blinding ??= makeBlinding();
  validBlinding(blinding);
  const hash = await hasher();
  const companyHash = await vatTextField('clair-royalty-company/1:' + draft.companyId);
  let chain = hash([
    ROYALTY_DOMAIN,
    companyHash,
    Number(draft.periodStart.replaceAll('-', '')),
    Number(draft.periodEnd.replaceAll('-', '')),
    draft.lines.length,
    blinding,
  ]);
  for (const [index, item] of items.entries()) {
    const leaf = hash([...item.metadata, ...item.row]);
    chain = hash([chain, leaf, index + 1]);
  }
  return { commitment: chain, companyHash, blinding };
}

export async function prepareRoyaltyDraft(raw, blinding) {
  const { draft, documentCount, lineCount } = royaltySummary(raw, { allowEmpty: true });
  return { ...(await commit(draft, await entries(draft), blinding)), documentCount, lineCount };
}

export async function royaltyWitness(raw, capacity) {
  const lot = royaltyLotSchema.parse(raw);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 25000)
    throw Error('Capacité de lot hors limites.');
  const summary = royaltySummary(royaltyDraftFromLot(lot), { allowEmpty: lot.mode === 'signed' });
  if (summary.lineCount > capacity) throw Error('La capacité du circuit est dépassée.');
  const items = await entries(summary.draft);
  const committed = await commit(
    summary.draft,
    items,
    lot.mode === 'signed' ? lot.blinding : undefined,
  );
  if (
    lot.mode === 'signed' &&
    (committed.commitment !== lot.manifest.commitment ||
      committed.companyHash !== lot.manifest.companyHash ||
      summary.documentCount !== lot.manifest.documentCount ||
      summary.lineCount !== lot.manifest.lineCount)
  )
    throw Error('Une ligne manque, a été ajoutée ou modifiée depuis la signature.');
  return {
    mode: lot.mode === 'signed' ? '1' : '0',
    commitment: committed.commitment,
    company_hash: committed.companyHash,
    blinding: committed.blinding,
    line_count: String(summary.lineCount),
    rows: Array.from({ length: capacity }, (_, index) => items[index]?.row.map(String) ?? ['0', '0', '0']),
    metadata: Array.from(
      { length: capacity },
      (_, index) => items[index]?.metadata ?? ['0x0', '0x0', '0x0', '0x0'],
    ),
  };
}
