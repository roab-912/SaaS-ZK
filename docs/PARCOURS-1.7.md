# Requester-funded checks and pilot acceptance testing · 1.7.0

## For requesters

1. On the home page, select **Demander un contrôle** or go directly to VAT (**TVA facturée**) or royalties (**Redevances sur ventes**). Check the active organization’s name and remaining credits on its quote.
2. Select the partner, email address, period and submission deadline. For VAT, select the source that certifies the closed period. For royalties, enter the contract, version, product and rate. Specify whether you accept self-reported data or require a signature.
3. Save the draft. Review the summary and confirm sending. Copy the invitation link and send it manually to the invitee.
4. In **Mes demandes**, filter by **À vérifier**. Select **Vérifier le résultat · 1 contrôle**. The report shows the calculation and provenance. If the batch uses a company ID that differs from the partner’s name, confirm the match before accepting the amount.
5. For clarification, open the case discussion. A correction after submission requires a new linked request and confirmation of a new reservation.

Sending reserves one credit on the original quote. Submission starts a 30-day verification window. Only the first successful verification uses the credit. Review, clarification, the human decision and public verification remain free. Cancellation or expiry before the debit releases the reservation.

## For invitees

Open the link and sign in with the invited email address or create a free account. If several companies appear, choose the one you represent. Accepting opens the specific case even if you also have a personal subscription. Select **Répondre à une demande** to find it later.

| Step                   | VAT charged on sales                                                                                                                                                              | Sales royalties                                                                                                                                               |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prepare documents      | Import the signed .clair batch for the closed period containing the UBL XML files. An authorized person can also import the XML files and sign on behalf of the requested source. | Import UBL invoices and credit notes or load a .clair batch. Declare the batch complete or have it signed as required.                                        |
| Calculate the response | Check dates, sales, credit notes and the signature.                                                                                                                               | Check the contract, seller’s product reference, rate and batch.                                                                                               |
| Review and submit      | Review the document count, sales VAT, credit note VAT and net amount.                                                                                                             | Review the product, rate, volumes, provenance and amount. A positive rate and the amount let someone estimate the product’s net sales within rounding limits. |

**Transmettre ma réponse** sends only the public proof and case reference. The public context includes the request and organization IDs, partner, revision, period, deadline and business parameters. For signed data, the attached closing record contains the company ID, source and validity dates. Invoices, line items, blinding values and private keys stay on the device. The accepted case shows the manager’s email address in case you need help.

A verified calculation confirms that the rule applies to the batch committed to in the proof. Self-reported provenance remains a declaration. A signature attests that the approved source signed the closing record. The source is responsible for initial completeness. Requester-funded VAT checks always require a signature.

## Compatibility and automated tests

The requester-funded VAT module is at version 2. Its Noir program 3 uses the `clair-proof/vat-2` public format and a signed `clair-vat-manifest/2` UBL manifest. The descriptor contains the frozen context and its fingerprint. Noir enforces the public value derived from the circuit fingerprint and both exact dates. The verifier recomputes the fingerprints and checks the public values, signature and required key. The server compares the context with the case saved at sending time. Third parties can enter an independently obtained request fingerprint in the advanced options.

Legacy VAT programs 1 and 2 retain the `clair-proof/vat-1` format. A personal proof remains verifiable but cannot fulfill a funded request. Save an old draft again to update it. To preserve the history of older invitations without a request circuit, cancel and reinvite. Version 1.7 retains SQLite schema 6.

- `npm test -- tests/funded-vat.test.mjs tests/funded-pilot.test.mjs` generates real proofs, checks quotas and rejects reuse in another case even after public parameters are replaced.
- `npm run build` followed by `npm run test:e2e:built -- tests/organizations.spec.mjs` tests the same free invitee on both cases at a viewport width of 390 pixels. It covers an incorrect file, correction, keyboard navigation and anonymous verification.

## Acceptance testing with nontechnical participants

**Status** — The protocol is ready. No sessions with people have taken place. Automated results do not count toward the rates below.

Recruit five managers and five respondents. Use fictional data only. Each person completes both tasks. Alternate the order of the modules across participants without showing them the steps.

- Ask managers to request September VAT and 3% royalties on one product, send invitations and verify the results.
- Ask respondents to accept each invitation, import documents, correct an unsuitable document or batch, calculate the result, show what they will share and submit.
- Before each confirmation, ask who pays, when, what the partner will see and what will remain private. Ask what the signature proves and what the calculation proves.

| Role and task          | Unaided successes | Understood payer and fields | Active time / computation | Dropouts, errors and help |
| ---------------------- | ----------------- | --------------------------- | ------------------------- | ------------------------- |
| Manager · VAT          | To measure        | To measure                  | To measure                | To record                 |
| Manager · Royalties    | To measure        | To measure                  | To measure                | To record                 |
| Respondent · VAT       | To measure        | To measure                  | To measure                | To record                 |
| Respondent · Royalties | To measure        | To measure                  | To measure                | To record                 |

Aim for at least four unaided successes out of five per row and five out of five participants able to identify the payer and public data. For each blocker, record the role, step, message seen, correction and retry outcome. Confirm that participants understand the labels and public information before approving the pilot.
