# Reproducible VAT demo

To demonstrate verification by a tax authority on a second Windows computer offline, follow the [January and February walkthrough with original document inspection](../OFFLINE.md#demonstrate-the-january-vat-check-on-two-computers). Run `npm run demo:tva:offline` to prepare it.

## Prepare and start the demo

With dependencies and Playwright Chromium installed, run the following from the repository root.

    npm run demo:tva

The script builds Clair and makes three passes at each volume of 10, 100 and 500 documents. It uses a real browser, bundled validators, real P-256 signing and Noir / UltraHonk. It verifies each proof in a fresh browser context without an account. The server uses an explicit local configuration. It ignores Stripe keys and the database configured in .env and makes no payments.

For a short run, use this command.

    npm run demo:tva -- --counts=10 --runs=1

If Chromium is missing, run `npx playwright install chromium`. You may need internet access for public cryptographic parameters. Prepare the computer before the meeting.

Each run creates a separate folder under **data/demo-tva/** and a ZIP archive with the same name. Git ignores the generated files. **data/demo-tva/latest.json** points to the last successfully completed kit. An interrupted or failed run leaves this pointer unchanged. The log shows the folder path without keys or passwords.

    npm run demo:tva:serve

This command serves the latest kit at **http://localhost:3002** with an in-memory demo database. The kit’s local README lists demo accounts and passwords. The business user has a simulated subscription with no payment. A separate administrator account manages the fictional source. Press Ctrl+C to stop the server. Restarting resets this database.

On Windows, **demo-tva.cmd preparer** prepares the kit and measures performance. **demo-tva.cmd** starts the latest kit’s server. The usual server on port 3000 and the Stripe terminal keep running. If port 3002 is busy, free it without stopping an unidentified service.

## Kit contents

- **source/** contains demo public and private keys in .clair format. The fictional private key is deliberately included so you can repeat the exercise.
- **lots/10, lots/100, lots/500** contain fictional XML files, a private certified batch, a public proof, a public PDF report, an independent reference for the totals and screenshots of generation and verification. The latest pass replaces the files for that volume. Measurements retain every pass.
- **erreurs/** contains invalid or out-of-period XML, an incomplete batch, a tampered signature, a tampered proof, screenshots and recorded observations.
- **mesures.json / mesures.csv / RESULTATS.md** contain raw measurements, configuration and a summary. An incomplete run retains a visible `failed` status.
- **README.md** contains login instructions and the manual scenario.

The ZIP includes fictional keys and credentials for reproducibility. Never add real client data or approve the demo key in a production registry.

## Client presentation (allow about 15 minutes)

1. Use the [client brief](FICHE-CLIENT.md) to explain the problem and distinguish public from private data.
2. On the demo server, use the business account. Select **TVA collectée** and import **lots/10/xml** for **September 1–30, 2026** (`01/09/2026` to `30/09/2026`).
3. Show the UBL checks and subtotals. Explain why manual selection alone cannot establish completeness.
4. For this demonstration only, act as the issuer. Confirm that the fictional statement is complete, import the fictional private key and sign. A real issuer signs on its own infrastructure.
5. Continue to the proof, confirm the amount, generate the proof and download the public file.
6. Open a private window on the same instance and verify the proof without an account. Show the company, period, totals, document count and source. In **Vérifier une règle précise (avancé)**, compare the expected fingerprint from the batch’s REFERENCE.md file. Keep the certified batch private because it contains the invoices.
7. Repeat two of the error cases below. Present the recorded results for all three volumes to avoid running every calculation during the meeting.
8. Close with the [pilot proposal](PILOTE.md). Agree on the software, reference inventory, recipient and success criteria.

The documents and source are fictional. The signatures and proofs are real. Only the demo’s isolated registry preapproves the source. Statements expire after 90 days. Prepare a new kit before a later demonstration.

## Deliberate errors and what they mean

| Case                                     | Action to demonstrate                                                                      | Expected result and meaning                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| Inconsistent XML total                   | Import `erreurs/01-total-incoherent.xml`                                                   | The bundled rules reject an amount payable that conflicts with the other totals.                                    |
| Document outside the period              | Import `erreurs/02-hors-periode.xml` for September                                         | The document cannot join the batch, independently of the ZK calculation.                                            |
| Invoice removed from the certified batch | Import `erreurs/lot-incomplet.lot-tva.clair`                                               | The document count no longer matches the certified count.                                                           |
| Altered signature                        | Import `erreurs/signature-alteree.lot-tva.clair`                                           | The source check fails. Clair must produce no proof for this batch.                                                 |
| Incorrect declared amount                | Load the valid batch and enter `0,01`                                                      | Generation fails because the amount differs from the calculated balance.                                            |
| Altered proof                            | Verify `erreurs/preuve-alteree.preuve.clair`                                               | Cryptographic verification rejects the modified proof bytes.                                                        |
| Revoked source                           | In the fictional administrator account, revoke `demo-tva` and verify the valid proof again | The ZK calculation remains valid but the source is no longer approved. Approve the source again after the exercise. |

Explain where each check runs. Import validates XML, the authority binds the originals to the statement and the circuit checks normalized data, commitments, dates and calculations.

## Measurements and limitations

See the [November 2, 2026 measurements](MESURES-2026-11-02.md) and the kit’s RESULTATS.md. Timings follow the stages displayed in the interface. End-to-end generation includes public compilation and local verification. Repetitions share the server cache without a cold restart of the computer. Peak browser/WASM memory was not measured.

These timings alone cannot establish time savings for a tax authority. A pilot must compare the existing business check with the new workflow.
