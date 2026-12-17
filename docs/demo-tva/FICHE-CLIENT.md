# Clair — Prove a VAT amount without sharing every invoice

**Demonstration prototype · November 2, 2026**

A company needs to substantiate the VAT it charged over a period. Clair lets it share a verifiable proof of the calculation and the origin of the statement while keeping individual invoice details private.

## How it works

**Invoicing software → complete signed statement → local calculation → shared proof → verification**

1. An approved trusted source supplies UBL XML files and signs a statement for the company and a closed period.
2. The company generates the proof on its device. The calculation includes sales and credit notes in the statement.
3. The recipient checks the proof file, expected circuit, result and source. They can request originals for further inspection.

| What the recipient sees                        | What stays private                       |
| ---------------------------------------------- | ---------------------------------------- |
| Company, period, document count                | Original XML files and invoice numbers   |
| Sales VAT, credit note VAT and balance         | Customers, items and amounts per invoice |
| Signing source and statement validity          | Private signing key and blinding value   |
| Calculation rule and cryptographic commitments | Detailed inputs to the calculation       |

Public totals can reveal information about small batches. Agree with the recipient on which information to disclose.

## What the proof of concept demonstrates

Clair imports and validates supported UBL profiles, checks dates and certified batch integrity, applies the circuit’s calculation and rounding rules, subtracts credit note VAT from sales VAT and allows verification without an account. The format supports **up to 500 documents per batch**. See [MESURES-2026-11-02.md](MESURES-2026-11-02.md) for performance on the demo computer.

## The signer’s responsibility

The source attests to the completeness of the statement and the classification of the data. The proof checks consistency with the signed statement. It cannot detect an invoice omitted before signing. The authority also attests that normalized data match the XML files. The circuit itself does not parse XML.

## Current limitations

This local proof of concept uses fictional documents and a fictional authority. It covers sales and credit notes in euros based on document dates. Clair rejects unsupported VAT cases or leaves them for review before a pilot. The prototype provides no complete tax return, production platform connector, compliance certification or approval from a tax authority. Proofs do not establish the identity of their holder.

**First pilot objective.** Confirm with an invoicing software provider and a recipient that the proof satisfies a specific check, matches the reference business calculation exactly and measurably reduces the information shared.
