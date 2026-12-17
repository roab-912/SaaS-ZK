# UBL import and invoice certification

## Workflow

Open **Sources de confiance → Certifier des factures** to import UBL files. You can also start from the **TVA collectée** template.

From **Mes circuits → TVA collectée**, follow the guided steps.

1. Click **Importer mes factures XML**.
2. Enter the period in DD/MM/YYYY format and select XML invoices and credit notes for the same company. The summary shows the company, period and total.
3. Choose **Continuer vers la signature**. The authorized person selects the source and imports its .clair private key file. Pasting a JWK remains an advanced option.
4. Confirm completeness and sign the statement. The form clears the private key.
5. Click **Continuer vers ma preuve** to pass the signed batch directly through local memory. You can skip the intermediate download.
6. Confirm the amount, generate the proof and download the public file to share. Retain the private batch for inspection.

Use **J’ai déjà un lot signé** to import a .clair file from an external source. The standalone tool in **Sources de confiance** remains available to an authority that only wants to sign the batch and hand it to the company.

**Télécharger des exemples UBL** generates a ZIP archive of fictional data for the selected period and count. Extract the archive before selecting the XML files. This import step cannot read ZIP files directly.

Native UBL documents use the .xml extension. Only certified batches and proofs use .clair to retain the signed statement. Adding invoices accepts UBL XML only. Import and export of draft .clair invoices have been removed. Invoice files never go to the server.

If the source has no keys yet, an administrator can generate them under **Sources de confiance → Ajouter une autorité → Générer les clés**. The button downloads a ZIP archive with the private and public keys. Extract it, register the source and import the `.cle-privee.clair` file when signing invoices. You can also import or paste an existing public key. The authorities table lets you edit the name, status and public key later. See [Trusted sources](SOURCES.md).

## Supported scope

- UBL 2.1 Invoice with code 380 and CreditNote with code 381.
- Standard EN16931 specification ID `urn:cen.eu:en16931:2017`.
- Peppol BIS Billing 3.0 specification ID `urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0`.
- UTF-8, EUR and French or foreign suppliers. Clair derives the supplier ID from the VAT number or, if absent, the legal ID. All files in the batch must use the same supplier ID.
- Category S at the circuit’s current rates of 20%, 10%, 5.5% and 2.1%. Categories E (exempt), Z (zero-rated), AE (reverse charge) and G (export) require a zero rate and zero VAT charged. The original XML retains categories and reasons. The circuit groups their bases in the no-VAT category for calculation.
- Tax bases and amounts come from document VAT breakdowns, including document-level discounts and charges. EN16931 rules check relationships among line items, discounts, charges and totals.
- A credit note must reference exactly one original invoice, which may fall in an earlier period.
- Clair converts amounts exactly to whole cents. The circuit requires rounding per invoice and rate. Clair explains and rejects discrepancies even when other business rules would tolerate them.
- Up to 500 documents, 2 MB per XML file and 25 MB of XML overall. Imports of .clair batches with originals have a 40 MB limit.

Clair explicitly rejects other profiles, including EXTENDED-CTC-FR and unimplemented national CIUS profiles. It does not validate the additional French XP Z12-012 rules. Peppol validation covers the document only. Transport, directory and network envelope validation are out of scope.

Categories AE and G contribute zero to the seller’s VAT charged. The circuit neither calculates VAT the buyer may owe under reverse charge nor determines tax eligibility for these categories or the statutory rates of a country. The issuer certifies that classification. Exclusions include categories K and O, unsupported rates (including 19% and 7%), separate VAT accounting currencies, negative amounts and document types other than 380/381. The general tax limits and exclusions in [TVA.md](TVA.md) still apply, including use of the invoice date and exclusion of CA3 filing.

## Local validation

Clair runs three checks.

1. Parse XML securely and identify elements by their official namespaces regardless of the prefixes used in the document.
2. Validate against the official OASIS UBL 2.1 XSDs using libxml2 WebAssembly.
3. Run the official EN16931 1.3.17 Schematron rules and, when the document declares that profile, Peppol 3.0.21 rules. The rules are precompiled for SaxonJS 2.7 and run locally. Errors block import. Warnings remain available for review.

Clair rejects invalid XML even from third-party generators. Import preserves tag order, codes, IDs and amounts without correction. For example, a document note after `DocumentCurrencyCode` is invalid. The message shows its expected position. An issuer-corrected copy must pass all checks again. Anonymized examples under `tests/fixtures/ubl` are corrected versions. Tests reintroduce their original defects to verify rejection.

Before constructing the DOM, Clair rejects DTDs, declared entities, processing instructions and excessively deep or complex XML. XSD validation uses bundled schemas exclusively. Schema references in invoices never trigger resource downloads. Documents are processed sequentially and users can cancel between documents.

`vendor/ubl/assets.json` lists official assets and their hashes. Source schemas live in `public/ubl/xsd`, source rules in `vendor/ubl` and compressed browser files in `public/ubl`.

After installing dependencies, rebuild the files without downloading new rules.

```powershell
npm run build:ubl
npm run build
```

The script verifies source hashes before compilation. It never updates standards automatically. Third-party licenses and notices are in `public/ubl/licenses`.

See [OASIS UBL 2.1](https://docs.oasis-open.org/ubl/os-UBL-2.1/UBL-2.1.html), [EN16931 1.3.17 artifacts](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/tag/validation-1.3.17), [Peppol BIS Billing 3.0](https://docs.peppol.eu/poacc/billing/3.0/) and [French formats and APIs](https://www.impots.gouv.fr/specifications-externes-b2b).

## Certification and originals

Valid XML alone cannot certify origin. The adapter does not treat an embedded XML signature as evidence of authenticity. The approved source signs the Clair statement.

- `clair-vat-batch/2` contains normalized data, originals, a private blinding value and the signed statement.
- `clair-vat-manifest/2` is the public statement containing the standard VAT commitment, a commitment to the original documents and the validation versions used.

Creating and importing batches for new proofs requires version 2 with UBL originals. Existing proofs with version 1 statements remain verifiable. The Noir program and `clair-proof/vat-1` format remain unchanged. The envelope can carry a version 1 or 2 statement.

Each document retains its bytes in base64 and its SHA-256 digest. The internal ID derives from the supplier, original UBL number and document type. This accommodates Unicode IDs while preserving the link to the source document.

The document commitment is a SHA-256 digest over a versioned JSON array containing the private blinding value, company, period and ordered list of internal IDs, types, original numbers, file hashes and profiles. Blinding prevents easy recognition of a batch from its public commitment alone. Local filenames affect display only and leave the commitment unchanged.

The P-256 signature on the version 2 statement binds the original document commitment to the normalized data commitment used by Noir. The circuit proves calculations on normalized data. The authority attests that these data match the originals. The circuit never parses XML.

The public proof file never includes XML, invoice numbers or the blinding value. The verifier checks the statement signature and proven parameters. Tax authorities may request originals and the private batch for further inspection.

The authority attests to completeness for the company and closed period. Selecting UBL files cannot prove that no invoices were omitted before certification. Automating this attestation still requires a platform connection and a reliable period closing process.

## Third-party components

- libxml2-wasm 0.7.2 and libxml2 use MIT licenses with bundled notices.
- saxes 6.0.0 (ISC) and xmlchars 2.2.0 (MIT) provide bounded parsing before DOM construction. Original notices are included.
- SaxonJS / xslt3 2.7 from Saxonica includes the unmodified browser engine redistributed under the bundled license.
- EN16931 artifacts use EUPL 1.2. Sources and notices are retained.
- Peppol artifacts come from the official source with the CEN notice, version and provenance retained.
- The ISO Schematron Skeleton compiler includes its MIT license in the source files.
