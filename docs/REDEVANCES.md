# Prepare a royalty batch

After accepting a request, the respondent imports documents or loads a prepared batch and selects **Calculer ma réponse**. Clair generates and verifies the proof locally. The respondent reviews the public information and selects **Transmettre ma réponse**. For any positive rate, the public amount and rate let someone estimate the product’s net sales within rounding limits. The private file stays on the respondent’s device. The [requester-funded pilot](PILOTE-REDEVANCES.md) covers receipts, verification and corrections.

## Workflow

1. The invitee accepts a royalty request in **Demandes reçues** and opens **Répondre à la demande**.
2. They export UBL 2.1 type 380 invoices and UBL 2.1 type 381 credit notes for the requested period from their invoicing software.
3. Clair checks the files on the device, reads the line items and seller’s product references, and reconciles the line amounts with the document’s taxable base.
4. The summary shows totals only for the requested product. The commitment to the complete batch still includes other products.
5. If the request allows self-reporting, the respondent confirms completeness and prepares a self-reported batch. If the request requires a source, the agreed source signs the manifest on the device with its P-256 key.

Compilation uses the request’s public parameters, including the product reference to check. Detailed data and private keys remain on the respondent’s computer. Use the private archive to resume the calculation and the file labeled “preuve à transmettre au demandeur” for verification. A signature attests to the source’s commitment to this complete batch. It cannot guarantee the accuracy of the data on its own.

## Canonical format

`clair-royalty-lot/1` specifies a company, an inclusive period, EUR as the currency and line items with the following fields.

- Opaque document ID and line number
- Transaction type, either `sale` or `credit`
- Invoice date
- Seller’s exact product reference
- Positive net amount before tax in cents
- For a credit note, the opaque ID of the associated invoice

A sale carries no credit note reference. Clair rejects a credit note without a reference. If the referenced sale appears in the same batch, its type and product reference must match. A credit note may reference a sale preceding the period.

The format uses strict versioning. Clair never adjusts amounts automatically. Allocate document-level discounts and charges to individual lines in the export before importing it. Clair flags currencies other than EUR and missing seller references for correction in the source software.

## Signed batches

The signed manifest binds the company ID, period, EUR currency, time scope, revision, document count, line count and a blinded Poseidon2 commitment to all lines. It omits private references and amounts. The batch carries the private data and blinding value needed for later local verification.

The format supports linking a correction to the previous manifest. Closing a period with no documents requires an explicit signature. Clair rejects empty self-reported batches. Private keys stay on the source’s device. Clair never stores them or includes them in the batch.

## Import limits

- Up to 500 documents
- Up to 25,000 lines
- Existing UBL limits of 2 MB per document and 25 MB per selection
- Invoices and credit notes from the same supplier, in EUR, with consistent seller references and line amounts

Errors identify the file and what needs correcting. Server diagnostics contain no tax values or product references.

## Public proof in version 1.5

The Noir circuit adds sales of the requested product and subtracts its credit notes within the inclusive contract dates. It applies the rate to the whole period and rounds once to the nearest cent, with half cents rounded away from zero. A negative amount represents an adjustment in the licensee’s favor.

The UltraHonk proof in `clair-proof/royalty-1` format contains the request context, contract reference and rate, amount, provenance, counts, blinded commitment and company fingerprint. For signed batches, the manifest also reveals the company ID and source. Anyone can verify the file in Clair and compare it with the fingerprint from the sponsor’s workspace. For signatures, the verifier checks the current registry. If the partner’s name differs from the billing ID, the requester must confirm they refer to the same entity.

The pilot selects a circuit for 10, 25 or 50 lines. Each line supports up to 10¹² cents and the final amount can reach 4,294,967,295 cents in absolute value. The respondent’s device calculates the response for free. Completeness depends on the respondent’s declaration or the signing source.

On the Windows acceptance test machine with Node 24, the 50-sale test took 19.8 s to compile, generate and verify the proof locally. The test process peaked at 621 MiB of resident memory during the suite. This measurement includes other cases in the same process and does not predict browser performance.
