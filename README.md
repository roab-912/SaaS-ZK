# Clair 2.0

**Vérifiez un montant sans recevoir les factures de votre partenaire.** Clair permet à une organisation de demander un contrôle de redevances ou de TVA facturée. Le partenaire répond avec un compte gratuit. Son navigateur calcule la preuve et lui montre ce qu’il va partager.

[![Voir la démonstration de Clair en 2 min 50. Du contrôle à la preuve, 300 € de redevances et 19,10 € de TVA facturée.](videos/2026-12-14/clair-2.0.png)](videos/2026-12-14/clair-2.0.mp4?raw=true)

[Voir la vidéo MP4](videos/2026-12-14/clair-2.0.mp4?raw=true) · [Rejouer les étapes](docs/DEMO-CLAIR.md) · [Examiner les preuves et les reçus](docs/recette-2.0/README.md)

La vidéo suit trois personnes dans l’application. Les données sont fictives, les calculs sont réels et les temps d’attente sont raccourcis. Les légendes en français permettent de suivre la démonstration sans son.

| Repère | Ce que vous verrez                                                                                                             |
| ------ | ------------------------------------------------------------------------------------------------------------------------------ |
| 00:04  | Le demandeur invite un partenaire pour contrôler les redevances d’un produit à 3 %.                                            |
| 00:29  | Le partenaire charge ses ventes, calcule **300,00 €** et transmet sa réponse gratuitement.                                     |
| 00:51  | Le demandeur vérifie le résultat, accepte le montant et exporte la preuve.                                                     |
| 01:10  | Un tiers sans compte vérifie la preuve et la compare à la référence de la demande.                                             |
| 01:22  | Le demandeur exige une source signée pour la TVA. La facture et l’avoir donnent **19,10 €**.                                   |
| 02:19  | Après deux vérifications, il reste deux contrôles sur quatre. L’administrateur consulte les forfaits annuels dans Stripe test. |

## Qui paie le contrôle ?

L’organisation demandeuse finance le contrôle. L’envoi réserve une unité de son forfait. **Seule la première vérification réussie dans le dossier consomme cette unité.** Le partenaire ne fournit aucune carte. La relecture et la vérification publique restent gratuites.

## Essayer Clair

Depuis la racine du dépôt, avec [Node.js 24.22.2](.node-version) et npm, installez les dépendances une fois puis lancez la démo.

```powershell
npm ci
npm run demo:clair
```

Ouvrez [localhost:3003](http://localhost:3003) dans une fenêtre normale pour `gestion@example.test` et dans une fenêtre privée pour `partenaire@example.test`. Le terminal affiche le mot de passe temporaire et le dossier des exemples. Commencez par **Redevances sur ventes** et suivez le [guide pas à pas](docs/DEMO-CLAIR.md). Prévoyez une connexion pour le premier calcul.

La démo inclut quatre contrôles et une source fictive déjà approuvée. Elle utilise une base en mémoire et fonctionne sans Stripe. **Ctrl+C** arrête le serveur. Chaque lancement crée une session indépendante.

Pour présenter aussi les abonnements, [configurez Stripe test](docs/DEMO-CLAIR.md#présenter-les-abonnements-stripe) puis lancez `npm run demo:clair -- --stripe`. Le parcours de contrôle reste le même. La vidéo s’arrête au récapitulatif du forfait, avant le paiement.

## Ce que la preuve permet de conclure

| Contrôle                                 | Résultat et limites                                                                                                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Redevances](docs/PILOTE-REDEVANCES.md)  | Clair applique le taux du contrat aux ventes nettes du produit demandé. Le demandeur peut accepter une déclaration ou exiger une signature. Le taux et le montant peuvent révéler les ventes nettes.             |
| [TVA facturée](docs/TVA.md)              | Clair vérifie la TVA des ventes diminuée de celle des avoirs sur un lot signé. Le calcul couvre les pièces prises en charge pour la période choisie et ne constitue pas une déclaration fiscale complète.        |
| [Vérification publique](docs/OFFLINE.md) | Une preuve publique `.clair` permet de vérifier le calcul. Une référence reçue séparément permet de vérifier le lien avec la demande initiale. La vérification est aussi disponible hors ligne sous Windows x64. |

Les factures, les lignes de vente et les clés privées restent sur l’appareil qui les traite. Le résultat public contient notamment des montants, la période et des identifiants. Une signature lie un lot à une clé approuvée. La source reste responsable de l’exhaustivité et de l’exactitude des données.

## Installer et évaluer le pilote

- [Demandes financées](docs/PARCOURS-1.7.md) · [Abonnements des organisations](docs/ABONNEMENTS-ORGANISATIONS.md) · [Comptes personnels](docs/BILLING.md)
- [Essai avec deux organisations et vingt dossiers](docs/recette-2.0/README.md) · [Installation, sauvegarde et restauration](docs/recette-2.0/EXPLOITATION.md)
- [Architecture](docs/ARCHITECTURE.md) · [Sources de confiance](docs/SOURCES.md) · [Sécurité](docs/SECURITY.md) · [Tests](docs/TESTING.md)

La version 2.0 vise le pilote sur une installation partagée avec SQLite. La commande `npm run test:release` rejoue les contrôles avec des données synthétiques dans `data/release-2.0/`. Elle ne contacte aucun prestataire de paiement.

<details>
<summary>English technical notes, original VAT demo and developer setup</summary>

The VAT demonstration uses fictional documents and a fictional issuer with real P-256 signatures and Noir / UltraHonk proofs. It is a prototype for testing and carries no tax authority approval. [VAT scope](docs/TVA.md) · [Client brief](docs/demo-tva/FICHE-CLIENT.md)

[Original VAT demo (MP4)](videos/2026-11-24/clair-tva-2026-11-24.mp4) · [Watch on GitHub](https://github.com/user-attachments/assets/4ecc90e0-9916-4685-9508-9a67a781a3ff) · [Follow the walkthrough](docs/demo-tva/DEMONSTRATION.md)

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

## Run the original VAT demo locally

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

</details>
