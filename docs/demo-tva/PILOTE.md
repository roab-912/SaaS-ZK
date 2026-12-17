# VAT pilot proposal for client review

**November 2, 2026 · Proposed scope only. Delivery terms remain open.**

## Scope of the first pilot

Use one company, one closed period and one invoicing source. Include sales and credit notes in EUR within the UBL subset Clair accepts. Start with 10 documents and expand to 100 and 500 if the business data and computer allow it. Begin with fictional or anonymized data.

The proven amount is VAT charged on sales less VAT on credit notes, using document dates and the prototype’s rounding rules. The business team must confirm that this scope meets the intended check. Coverage does not automatically extend to cash basis VAT, deductible VAT or a complete return.

## Participants and responsibilities

| Participant                          | What to provide or decide                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| Pilot company                        | A business lead, a period and a validated reference calculation                            |
| Invoicing software provider / issuer | UBL export, complete inventory, closing procedure and issuer-managed signing key           |
| Proof recipient                      | The question to verify, expected public parameters and acceptable trusted sources          |
| Clair team                           | Import, statement format, circuit, proofs, measurements and reporting of limits and errors |

## Required data

- Export of sales invoices and credit notes for the period, including IDs, dates, supplier, references and VAT breakdowns.
- A reference inventory from the platform covering document count, IDs, scope, cancellations, replaced documents and closing method. This inventory must be independent of manual file selection.
- Sales VAT and credit note VAT totals calculated by the business software, with the rounding rule documented.
- Stable company ID, period and currency. Define precisely what becomes public.
- Issuer’s P-256 public key, source identity, approval policy, statement validity period and revocation procedure. The issuer retains the private key.
- Target computer and browser configuration and the connections required to load public parameters.

## Which software should we connect?

Choose during scoping. Avoid promising a universal connector. Check the following on a real sample.

1. Exported UBL profiles and versions, corrected documents, credit notes and cases without VAT.
2. Ability to obtain a complete export for the company and closed period.
3. Available integration options. Start with a file export and consider the software’s API if it offers useful automation.
4. Issuer’s ability to sign the Clair statement and protect its key. A valid XML invoice alone cannot provide this attestation.
5. How to handle rounding differences and rejected cases before generating any proof.

## Stages and deliverables

| Stage                | Deliverable                                                                   | Condition for proceeding                               |
| -------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ |
| Business scoping     | Scope, recipient, reference dataset, public data and performance requirements | Participants agree                                     |
| Export assessment    | Report on accepted and rejected XML files and unsupported cases               | No problem file silently skipped                       |
| Period certification | Complete signed statement and documented issuance process                     | Origin, period closure and source approval established |
| End-to-end demo      | Proof and independent verification by the recipient                           | Totals match the reference                             |
| Evaluation           | Measurements, tested errors, residual risks and decision                      | Approval or explicit list of gaps                      |

Agree on dates, owners and quantitative performance goals after reviewing the software and target computer. The local benchmark alone provides no delivery or throughput guarantee.

## Success criteria

- **Accuracy.** Totals within the accepted scope differ by zero cents, or the team explicitly classifies and resolves each discrepancy before approving the pilot.
- **Integrity.** The system detects omissions or changes after certification and rejects altered proofs and invalid signatures.
- **Completeness.** The independent platform inventory matches the signed statement. The signer takes responsibility for omissions before certification.
- **Trust.** Only approved sources qualify. Test revocation and expiry. The mathematical proof may remain correct after a source loses approval.
- **Privacy.** No XML, invoice number, line detail, blinding value or private key reaches Clair APIs. Parties share only agreed public data.
- **Independent verification.** The recipient verifies the proof without the company’s account and compares the circuit and parameters with the request.
- **Performance and usability.** Measure 10, 100 and 500 documents on the target computer, document the failure rate and agree on an acceptable wait time with the client. Explain rejections and overruns.
- **Portability.** The company keeps its originals and private batch and can repeat the export and provide invoices for inspection.

## Decision at the end of the pilot

Proceed only after confirming the business need, complete export, chain of trust and performance. Then define the appropriate connector, API or SDK, hosting, responsibilities, cryptographic audit and operating requirements. Acceptance by a tax authority requires agreement with that authority.
