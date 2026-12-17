# Output VAT proof prototype

## Requester-funded verification in 2.0

The [two-organization acceptance test](recette-2.0/README.md) uses funded VAT circuit version 2, program 3. The manufacturer responds with a free account and a signed batch. Check the period, VAT charged after credit notes and source identity. The result cannot substitute for a tax return. Existing standalone programs keep their formats.

## Requester-funded VAT since version 1.7

The organization selects **TVA facturée** and an approved source. The partner accepts the invitation and imports the signed UBL batch for the closed period or prepares it with the authorized source. The [workflow and matching checks](PARCOURS-1.7.md) explain what information the parties share.

## Personal use

After installing this version, restart the server with `demarrer.cmd` and reload the browser. The module adds a dedicated Noir program. Older circuits and proof formats remain compatible.

1. An administrator approves the platform’s P-256 public key under **Sources de confiance**. The issuer keeps the private key.
2. Open **Sources de confiance → Certifier des factures** or **Mes circuits → TVA collectée → Importer mes factures XML**.
3. The certifying authority enters the period in DD/MM/YYYY format and imports 1 to 500 UBL XML invoices and credit notes. For a demo, download the UBL examples, extract the ZIP and select the XML files. Clair identifies the supplier from the documents.
4. After checking the documents, the authority explicitly confirms completeness for the company and closed period and signs with its private key. The form clears the key afterward. The statement is valid for 90 days in this demo tool.
5. In the guided workflow, **Continuer vers ma preuve** passes the signed batch directly through local memory. For external delivery or backup, download the month’s signed batch, for example **janvier.originaux.clair**. This file contains private invoices, the blinding value and the signed public statement. Keep it for potential inspection. Do not send it to the public verifier.
6. The company continues directly to proof generation or imports a batch it received using **J’ai déjà un lot signé**. It confirms the VAT amount after credit notes and generates a proof on its device.
7. The company can download originals before, during and after computation in the same tab. Share **TVA.preuve.clair**. Anyone can import it in **Vérifier une preuve** without an account. The company can also archive the proof in **Mes preuves**.

Signing a batch requires no paid account. Subscription quotas apply to generation and archiving. Opening the template or certifying the batch saves no circuit. Clair saves the program when generation starts and reuses an existing program of the same capacity. It automatically selects a capacity of 10, 50, 100, 250 or 500 documents based on the invoice count.

## Calculation scope

- Only sales invoices and credit notes in euros qualify. The result equals sales VAT minus credit note VAT.
- The program supports rates of 20%, 10%, 5.5% and 2.1%. Foreign suppliers qualify when their data uses these rates. An item without VAT requires a reason certified by the authority. UBL categories AE (reverse charge) and G (export) contribute zero to the seller’s VAT charged.
- Each invoice can have up to five groups, one aggregate taxable base before tax per supported rate, including the group without VAT. The bases reflect discounts already applied by the issuer.
- Amounts use **whole cents**. For each invoice and rate, expected VAT is `(baseHTCentimes × tauxPointsDeBase + 5000) / 10000` using integer division. This multiplies the base in cents by the rate in basis points and rounds to the nearest cent, with half cents rounded up. Credit notes use the same calculation on positive values and are subtracted from the total.
- Invoice and credit note dates must fall within the inclusive period. The authority can sign only after the final day of the period ends in UTC.
- A credit note references a separate invoice, possibly from an earlier period. IDs must be unique within the certified statement. The prototype does not recompute the historical balance of an invoice referenced across periods.
- The base per rate is limited to €1,000,000.00. Sales VAT and credit note VAT each have a limit of €42,949,672.95. The balance can be negative. This analytical result does not tell you how to fill in a tax return.
- A batch contains 1 to 500 documents. Clair rejects duplicates, incorrect taxes, unsupported rates, invalid dates and documents outside the period.

The proof of concept fixes these rounding and period rules. The authority certifies how goods are classified. The program does not select the legally applicable rate by type of goods or calculate VAT due from the buyer under reverse charge. It excludes cash basis VAT, input VAT deductions, other intra-EU regimes, foreign currencies, special regimes in Corsica and overseas territories, and completion of the CA3 return.

For context, see [VAT rates in France](https://www.economie.gouv.fr/entreprises/gerer-sa-fiscalite-et-ses-impots/autres-impots-et-taxes/entreprises-ce-que-vous-devez-savoir-sur-la-tva) and [tax treatment of credit notes](https://www.impots.gouv.fr/professionnel/questions/comment-traiter-une-facture-davoir-sur-ma-declaration-de-tva). The rounding convention above is specific to this prototype. Other invoicing practices may differ.

## What the proof establishes

The public file combines two checks.

1. **P-256 signature on the statement.** The approved authority certifies the company, closed period, scope of sales and credit notes, currency, rounding convention, document count and commitment to the complete batch. Each verification rechecks the signature, current registry key and validity dates.
2. **Noir / UltraHonk proof.** The private documents reproduce the signed commitment exactly. Their dates and taxes satisfy the program and their totals match the public amounts.

The circuit checks that unused slots contain zeros. Adding, removing, replacing, duplicating or reordering a document relative to the signed statement changes the commitment or certified count and prevents proof generation. Issuer checks reject duplicate IDs before signing. VAT program v2 also requires distinct ID fingerprints for all active documents in Noir. Even a commitment recomputed to include a duplicate cannot make that duplicate valid. Two invoices with distinct IDs may have identical amounts.

The commitment is a chain of Poseidon2 hashes using Noir’s native primitive and the same Barretenberg encoding on the issuer’s side. It binds the company, period, document count, document order and metadata, tax bases and taxes. A secret random blinding value protects low-entropy batches. IDs, credit note references and reasons enter the commitment as SHA-256 digests mapped into the scalar field. The general logic tree program retains its limits. Only the fixed VAT program has a 500-document matrix. In the JSON descriptor, the presence of `vat` requires this specialized program and its capacity. The reserved `root` field alone cannot express these constraints. Compilation and verification must use the dedicated program. All five capacities of each of the two allowed versions have fixed descriptors, including name and description, to bound public compilation costs.

A single signature on the commitment authenticates every document in the batch. This version does not verify 500 independent ECDSA signatures inside the circuit. A real connector will need to check invoices in its own system, build a complete statement and sign it under this contract.

**Trust boundary.** The proof establishes that every document in the signed statement is present. The authority certifies that the statement includes all of the company’s documents for the period. Cryptography cannot detect an invoice the authority overlooked or deliberately omitted before signing. It also cannot prove that no newer statement exists. A registry of closed periods and revisions is a possible future addition.

**Trust model.** The authority is trusted to certify 100% of in-scope invoices and credit notes. The company receiving the batch and anyone forwarding the proof may be dishonest. Even if the generation software is modified, the system enforces preservation of the entire batch, date conditions and calculation. The VAT page explains this guarantee at the start of the workflow, with details on operation, checks, privacy and tax scope. Recipients must compare the company, period and calculation convention with their request.

The public information includes the company, period, document count, two subtotals and their difference, authority, statement dates and signature, commitment and circuit. Individual document details, IDs and the blinding value remain private. The server receives only the public circuit and, if archiving is requested, the public proof.

## Reusable formats

Incoming invoices use native **UBL XML** (.xml). Import and export of draft .clair invoices are no longer available. Normalized circuit data uses an internal format in cents.

The certified `clair-vat-batch/2` batch uses the .clair extension and contains `manifest`, `blinding`, `invoices` (normalized data) and `documents` (private UBL originals). This envelope carries the authority’s certification. UBL remains the invoice format.

The public `clair-vat-manifest/2` statement binds the company, period, document count, normalized data commitment, original XML commitment, validation versions, issuer and signature. See `shared/vat.mjs` and `shared/vat-documents.mjs` for the exact contracts. The batch never includes the signer’s private key.

Creating a proof requires a version 2 batch with its UBL originals. Previously issued proofs with older statements remain verifiable. Factur-X, CII and invoicing platform API connectors are still pending. See [UBL.md](UBL.md) for the UBL contract.

A `clair-proof/vat-1` proof contains the VAT circuit, public parameters, readable values, signed statement and UltraHonk proof. Standard envelopes clair-proof/1 through clair-proof/4 remain unchanged. Each version’s rules must stay fixed. Changes require explicit versioning to preserve the meaning of existing proofs.

New circuits carry `vat: { capacity, programVersion: 2 }`. An absent `programVersion` identifies the original program and preserves its exact Noir source, descriptor and fingerprint. Version 2 adds in-circuit uniqueness without changing public inputs or batch encoding. It adds an auxiliary ordering to the private witness. Existing proof envelopes and signed statements remain reusable. The versioned descriptor changes the circuit fingerprint and public context. Removing the version from a v2 proof cannot turn it into a legacy proof. The verifier displays the uniqueness check for the version actually presented. Older verifiers need an update to accept the new descriptor.

The browser proposes a private ordering of positions. For N active documents, the circuit checks N indices in the range 0 to N−1 and requires strictly increasing IDs in that order (`Field.lt` on the full fingerprints). Repeating an index would repeat the same ID. The N indices are therefore distinct and cover all N documents. Unused positions keep their initial index. The commitment always uses the signed order.

The portable verifier can reconstruct this program and check the statement against its bundled registry. Rebuild the distribution with `npm run build:offline` to include this feature. Offline trust and revocation reflect the downloaded snapshot, as described in OFFLINE.md.

## Validation

Tests cover business rules, signing and revocation, dates, amounts, duplicates and omissions, request privacy, quotas and archiving.

- `tests/zk/noir/vat-source.test.mjs` runs Noir with altered witnesses covering dates, taxes, missing or duplicate documents and nonzero padding. Recomputed commitments isolate business constraints from signed batch protection. Hashes pin the sources of the five legacy programs to preserve existing proofs.
- `tests/vat-crypto.test.mjs` generates and verifies a 500-document proof. It checks rejection of an altered public amount, an incorrect signature and a source removed from the registry.
- `tests/vat.spec.mjs` covers the browser workflow from issuer signing to anonymous verification. The scenario in `tests/ubl.spec.mjs` imports and certifies 500 UBL documents before generating a proof.

For the 500-capacity circuit (251 to 500 documents), the browser can use up to four threads to generate and verify the proof before download. The engine uses one thread when shared memory is unavailable. The v2 measurements detail the time saved on the same signed batch. [500-document comparison from November 20, 2026](demo-tva/MESURES-TVA-500-2026-11-20.md)

For the 500-capacity VAT v2 program, the browser also bundles the public UltraKeccakZKHonk verification key. Before using it, the browser compares the circuit ID and SHA-256 digest of the decompressed bytecode. For other programs the engine derives the key as before. Verification covers the entire generated proof and its public inputs. The portable verifier can independently derive the key and verify the proof. [Measurements with and without precomputation](demo-tva/MESURES-TVA-500-2026-11-24.md)

To reproduce the bundled key, run `node scripts/build-vat-verification-key.mjs <répertoire-du-CRS>` with the project dependencies and public parameters `bn254_g1.dat` and `bn254_g2.dat`. Replace the placeholder with your CRS directory. The script recompiles the circuit and writes `zk/noir/vat-500-v2-vk.json` using only the public program and its cryptographic parameters.

A historical single-threaded Node run of the original program on 500 demo documents took about 5 s to compile and about 62 s to generate and check the proof. The binary proof was about 16 KB. These figures do not measure v2 performance. Timings on other devices may differ. Separate tests cover the browser workflow.

To test without downloading cryptographic parameters from Node, point `CLAIR_TEST_CRS_PATH` to a directory containing Aztec’s public `bn254_g1.dat` and `bn254_g2.dat` files with enough points for the circuit. This option applies only to the cryptographic test. Production uses its normal workflow.

## Import UBL invoices

The certification workflow now accepts UBL 2.1 EN16931 and Peppol BIS Billing 3.0 XML within the circuit’s scope. A private version 2 batch retains the originals and binds their fingerprints to the signed statement without changing the existing Noir program. Creating a new proof in the interface requires the UBL originals in the batch. Existing proofs remain verifiable. See [UBL.md](UBL.md) for the workflow, profiles, local validation and trust boundary for completeness.
