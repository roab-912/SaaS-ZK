# Clair

**Clair 2.0 pilot acceptance** covers invoiced VAT and royalties on a shared installation. The organization requesting a check pays once when its first verification succeeds. A partner can answer with a free account. [Reproduce the two-organization exercise](docs/recette-2.0/README.md) · [Install, back up and restore](docs/recette-2.0/EXPLOITATION.md)

Run `npm run test:release` with the pinned Node version to generate fresh synthetic proofs, public receipts and timings in a new directory under `data/release-2.0/`. The exercise runs isolated local servers, uses demo billing and never contacts a payment provider.

**Sharing a public result** is free. After verification, the requester can preview the result, download the proof and send a separate request reference through a trusted channel. A recipient can check the calculation, the source and the match with the original request in the browser or offline on Windows x64. [Public verification and trust limits](docs/OFFLINE.md)

**Annual organization subscriptions** are available in Stripe test mode. Administrators review the annual price, tax, partner limit and included controls before confirming. Offers are disabled until configured. [Setup, payment flow and acceptance tests](docs/ABONNEMENTS-ORGANISATIONS.md)

Clair lets organizations request proof of invoiced VAT or contractual royalties. A partner can respond with a free account. The browser keeps invoices and signing keys local, and the requester spends one control on the first successful verification. Anyone can verify the public `.clair` file without an account. [Funded requests and pilot tests](docs/PARCOURS-1.7.md) · [Royalty pilot](docs/PILOTE-REDEVANCES.md)

The VAT demonstration uses fictional documents and a fictional issuer with real P-256 signatures and Noir / UltraHonk proofs. It is a prototype for testing and carries no tax authority approval. [VAT scope](docs/TVA.md) · [Client brief](docs/demo-tva/FICHE-CLIENT.md)

https://github.com/user-attachments/assets/4ecc90e0-9916-4685-9508-9a67a781a3ff

[Watch the VAT demo (MP4)](videos/2026-11-24/clair-tva-2026-11-24.mp4) · [Follow the walkthrough](docs/demo-tva/DEMONSTRATION.md)

## The VAT case

The company wants to show that **sales VAT minus credit note VAT** for the selected period equals the declared amount, using the invoices in a complete batch certified by an issuer. The proof binds the private batch to the issuer's signed commitment and applies the period and arithmetic rules in the [dedicated VAT circuit](docs/TVA.md#ce-que-prouve-lensemble). The issuer is responsible for asserting that the batch contains every relevant invoice; a manually selected set of XML files alone cannot establish completeness.

| The verifier can read in the public proof                                                   | Kept private                                                                                       |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Company identifier, period, document count, sales VAT, credit note VAT and their difference | Original UBL XML, invoice numbers, customers, line items and amounts per invoice                   |
| Issuer, signature and validity dates, batch commitments, circuit and its hash               | The batch's blinding value and normalized invoice records; the signing key remains with the issuer |

The public totals may disclose information about a small batch. These boundaries are documented in the [client brief](docs/demo-tva/FICHE-CLIENT.md), represented by the [VAT public values and manifest](shared/vat.mjs), and displayed by the [verification report](src/features/proofs/PublicVerificationReport.jsx). The [500 document cryptographic test](tests/vat-crypto.test.mjs) checks that invoice identifiers, normalized amounts and the blinding value do not appear in the proof JSON.

## A concrete run to inspect

The [recorded VAT run of 2 November 2026](docs/demo-tva/MESURES-2026-11-02.md) used Chromium and the real signature and proof flows for 10, 100 and 500 fictional documents, three passes each. For the 10 document case, the first pass recorded **3.793 s** from generation click to completed UI and **1.017 s** for anonymous verification; net VAT was **€197.34**. These are observations on one machine with a reused server process, not isolated proving times or performance promises. The [raw measurements](docs/demo-tva/mesures-2026-11-02.json) and [measurement script](scripts/benchmark-vat-demo.mjs) show what was timed and which negative cases were exercised.

**Company / proof creator.** Import supported UBL invoices and credit notes in the browser, review validation and subtotals, and have an approved issuer certify the complete, closed period with its P-256 key. In the demo, the operator plays this fictional issuer; a real issuer would sign on its own infrastructure. The creator confirms the net amount, generates and locally checks the proof in a Web Worker, and shares the public `TVA.preuve.clair`. The certified batch containing the originals stays private for a separate document inspection. [Walkthrough](docs/demo-tva/DEMONSTRATION.md) · [Implementation](src/features/vat/VatPage.jsx) · [UBL import](docs/UBL.md)

**Recipient / verifier.** Open **Vérifier une preuve** (`/?view=verify`), import the public `.clair` file and run verification without signing in. Check the company, period, document count, both VAT subtotals, circuit hash and issuer against the request and a trusted source register. The verifier reconstructs the public circuit; it does not trust a verification key supplied by the file. The result can also be printed as a public report. [Verification UI](src/features/proofs/VerifyProof.jsx) · [Proof operation](zk/operations.mjs) · [Walkthrough](docs/demo-tva/DEMONSTRATION.md)

**A valid calculation and an approved source are separate conclusions.** The proof checks the committed, normalized inputs and VAT arithmetic. The issuer signature and current registry establish whether the source is approved; the circuit cannot discover an invoice omitted before certification or decide whether the issuer's tax classification is true. In the documented revocation exercise, an administrator revokes the fictional `demo-tva` source and verifies the same file again: the ZK proof remains valid, while the combined verdict fails because provenance is no longer approved. This is implemented as separate `proofValid` and `valid` results in [the proof operation](zk/operations.mjs) and exercised by [the demo script](scripts/benchmark-vat-demo.mjs). An offline verifier uses its downloaded registry snapshot, so later revocations require a refreshed snapshot. [Offline trust model](docs/OFFLINE.md#confiance-et-validité)

## Try it locally

Prerequisites: Windows x64, Node.js **24.22.2** as pinned in [.node-version](.node-version), npm, and Playwright Chromium. From the repository root:

```powershell
npm ci
npx playwright install chromium
npm run demo:tva -- --counts=10 --runs=1
npm run demo:tva:serve
```

The demo command builds Clair and creates a new, gitignored `data/demo-tva/<session>/` kit, including fictional UBL XML, a private signed batch, a public proof, a public PDF report, error cases and `RESULTATS.md`. The last command serves the latest successful kit at **http://localhost:3002**. Read that kit's `README.md` for its synthetic account credentials, then follow the [10 document walkthrough](docs/demo-tva/DEMONSTRATION.md). The demo server uses an in memory database, a preapproved fictional issuer and a synthetic subscription; it does not use Stripe keys or charge a card. [Demo server](scripts/vat-demo-server.mjs) · [Fixture generator](scripts/vat-demo-fixtures.mjs). Stop the server with Ctrl+C.

For the shortest inspection, watch the video, read the [VAT walkthrough](docs/demo-tva/DEMONSTRATION.md), then inspect the [recorded results](docs/demo-tva/MESURES-2026-11-02.md). To verify a generated public file, use `http://localhost:3002/?view=verify`; public verification requires no account. A fresh demo kit does require a browser and may require Internet to obtain public Noir cryptographic parameters. The standard web path is likewise not fully offline. For a separate Windows verifier with bundled parameters and a trust snapshot, see the [two machine offline VAT exercise](docs/OFFLINE.md#démontrer-le-contrôle-tva-de-janvier-sur-deux-postes); preparing that distribution requires Internet, while verification on the second machine does not.

The ordinary development app starts with `npm run dev` at **http://localhost:3000**. Its default local demo billing mode does not turn a new account into a subscribed account; generating and archiving proofs in the normal SaaS flow need account access and an active entitlement. Stripe test subscriptions need the keys, prices and webhook secret in [.env.example](.env.example), a Stripe test account and a Stripe webhook listener. Public verification and signing a VAT batch are available without that payment setup. See [billing setup and limits](docs/BILLING.md) and [VAT access rules](docs/TVA.md#utilisation).

## Engineering and scope

I built the VAT specific UBL import and validation, signed complete batch and original document commitments, fixed VAT circuit, public verification and separate source trust verdict, alongside the general circuit editor and account flows. Clair combines a React interface, Express API and SQLite repository with a typed circuit model, versioned `.clair` JSON envelopes and a local proof worker. The browser handles private inputs and witnesses; the server compiles the public circuit and stores only explicitly saved public proofs. The issuer private key is used locally for signing. [Architecture map](docs/ARCHITECTURE.md) · [VAT design](docs/TVA.md) · [Source protocol](docs/SOURCES.md) · [Security boundaries](docs/SECURITY.md)

The VAT case uses UBL 2.1 / EN 16931 / Peppol validation, Web Crypto ECDSA P-256 signatures, a Poseidon2 batch commitment, Noir 1.0.0-beta.9, NoirJS and Barretenberg 0.87.0 UltraHonk with `keccakZK: true`. [VAT circuit tests](tests/zk/noir/vat-source.test.mjs), [proof and revocation tests](tests/vat-crypto.test.mjs), and the [browser journey](tests/vat.spec.mjs) cover these claims. The general editor additionally offers Circom / PLONK and experimental Circom / FFLONK through `circom2` and `snarkjs`; they do not support private signed inputs. Their first compilation needs the pinned public Powers of Tau file, downloaded by the server. [Engine design and parameter provenance](docs/ENGINES.md) · [Circom runtime tests](tests/zk/circom/runtime.test.mjs) · [Noir runtime tests](tests/zk/noir/runtime.test.mjs)

The VAT calculation is scoped to supported euro sales invoices and credit notes, their document dates and the circuit's stated rounding rules. It does not cover cash basis VAT, input VAT deductions, every fiscal regime or a complete tax return. A proof does not identify its holder or guarantee that the signed batch is the latest revision. No independent cryptographic audit or production invoicing connector is claimed. [Exact rules and exclusions](docs/TVA.md#périmètre-de-calcul) · [Pilot proposal](docs/demo-tva/PILOTE.md)

<details>
<summary>Development, deployment and references</summary>

Run the project checks from the root:

```powershell
npm run lint
npm run format:check
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:e2e:built
```

The suites exercise real and tampered proofs, VAT totals and omissions, source revocation, browser privacy, account isolation and a simulated Stripe lifecycle. A live Stripe payment is not part of those tests. [Testing guide](docs/TESTING.md) · [Recorded security review and its limits](docs/AUDIT-SECURITE-2026-11-02.md)

For local use of the built app, run `npm run build` then `npm run preview`. `npm start` starts production mode and refuses demo billing; configure HTTPS `APP_URL`, Stripe and persistent `DB_PATH` first. The current SQLite and in memory controls target a single application process. Keep `.env`, `data/` and private exports out of Git. [Deployment and billing](docs/BILLING.md) · [Security and operations](docs/SECURITY.md)

Noir and Barretenberg are pinned together for proof compatibility; see the [Noir examples](https://github.com/noir-lang/noir-examples) and [Barretenberg source](https://github.com/AztecProtocol/aztec-packages). Circom public parameters come from the [PSE Perpetual Powers of Tau ceremony](https://github.com/privacy-ethereum/perpetualpowersoftau#prepared-phase-2-files), with the checksum and trust assumption documented in [ENGINES.md](docs/ENGINES.md). [snarkjs documentation](https://github.com/iden3/snarkjs#readme) describes PLONK and experimental FFLONK. Circom and snarkjs are distributed under GPL-3.0; their licenses apply to distribution. The offline bundle also includes dependency and Node.js licenses. [Offline distribution](docs/OFFLINE.md)

</details>
