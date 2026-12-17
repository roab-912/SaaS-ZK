# Portable offline verifier

## Version 2.0 distribution

For the first run on Windows, extract the downloaded ZIP into a new folder and run `demarrer.cmd`. The launcher extracts the engine using the two-argument .NET method available in Windows PowerShell. It renames the temporary folder once extraction finishes and uses the `node.exe` bundled in the archive. If extraction fails, start again in a new folder. The test compares the extracted engine’s hash with that of the engine used at build time.

The [consolidated acceptance test](recette-2.0/README.md) includes two fictional examples, matching references, receipts and a dated demo registry. Software downloaded from a different instance may correctly report an unknown source. Never approve a demo key on a client instance. The Windows test uses an isolated registry and generates fresh proofs on every run.

## Share a VAT or royalty proof

1. Open **Aperçu avant partage** in the verified case. Check the partner, period, amount and limits of the source’s assurance. Someone who knows the rate can estimate sales from the royalties. The proof also reveals request and organization IDs, the contract and product for royalties, and subtotals for VAT.
2. Click **Télécharger la preuve publique**. Send this file to the recipient and keep private documents, signing keys and working batches to yourself. The file grants no access to the case.
3. To enable comparison with the original request, download the **request reference** and send it through a separate trusted channel. You can also save it when sending the request. This small `clair-expected/1` file contains only the format and the fingerprint of the frozen request including its revision. If both files come from the same unknown sender, a match alone cannot identify the requester.
4. The recipient opens **Vérifier une preuve** or the Windows application and selects the proof, then the reference if available. File verification is always free, even for a signed-in manager. Only the first successful verification inside the case uses a credit.

### Interpret the three findings

- **Calculation.** The engine reconstructs the calculation rule for the batch bound to the proof. A positive royalty is due to the licensor. A negative value indicates an adjustment in the licensee’s favor. VAT charged equals sales VAT less credit note VAT.
- **Provenance.** Two €300 results can carry different assurances. Self-reporting does not certify origin. A signature links the batch to the specified source’s approved key as of the registry date. The partner may itself be the responsible party named in the request. A signature guarantees neither independence nor the absence of omissions before closing. The case retains the approval observed at submission and displays the current key status separately. A standalone public file cannot reproduce this history.
- **Request match.** Without an independent reference, the report shows “Concordance non évaluée” (match unassessed). A different request or revision produces a mismatch even when the calculation is valid. An invalid proof cannot confirm a match.

A printed report lets you read the result. Keep the proof and reference to repeat verification. Online compilation uses the public circuit and the verifier queries the instance for sources. Reference files and private documents stay local.

### Refresh the registry

Version 1.9 policy limits registry validity to **seven days** after export. An export date more than five minutes in the future also blocks trust. Download the package again from your instance before a sensitive check or if a key is unknown. Check the computer’s clock. Revocations after download remain invisible until the next refresh. An expired registry prevents a favorable signature verdict. The calculation and self-reported data remain verifiable.

The package pins VAT version 2 (program 3, `clair-proof/vat-2`) and royalties version 2 (program 1, `clair-proof/royalty-1`), both using Noir / UltraHonk. Earlier envelopes retain their original engines. An unknown format requires a software update.

## Demonstrate the January VAT check on two computers

**Participants** can open **Sources de confiance → Guide et fichiers de la démonstration TVA hors ligne** or go directly to `/?view=demo-tva`. The page provides the fictional January batch, proof generation on the company’s computer, two reference proofs, February originals and a Windows ZIP with the demo registry. Only the separate document inspection requires handing originals to the reviewing officer.

The preparation command below also publishes the exercise files under `public/demo-tva`. To expose an existing kit, run `node scripts/publish-vat-demo.mjs session-XXXXXX` with that session’s folder name. The page becomes available immediately in development. To serve a built version, run `npm run build` afterward and distribute the `dist` directory with the demo files. The application registry keeps its own sources.

**On the preparation computer**, use Windows x64, the Node version in `.node-version`, project dependencies and internet access. Run `npm run demo:tva:offline` from the repository root. The command builds the portable software, generates a demo key in memory, validates two sets of 100 fictional XML files, signs the statements, generates two VAT v2 proofs and compares their subtotals with the XML totals. Each run creates a new folder under `data/demo-tva-hors-ligne` and prints the exact path when finished. To prepare the 500-document version, run `npm run demo:tva:offline -- 500`.

1. **Prepare the officer’s computer.** Copy only the `administration` folder to the second computer. It contains the launcher, software, public demo registry, request sheet and two public proofs. Leave the `entreprise` folder on the first computer. Turn off Wi-Fi and unplug Ethernet on the second computer. Double-click `administration/demarrer.cmd`. The interface opens on the loopback address.
2. **Set the request.** Choose **Répondre à une demande mensuelle de TVA**. Enter **FR00000000000** (company A), select January of the year shown in `demande.txt` and choose **Plateforme de démonstration** in the bundled registry. The sheet also lists key and circuit fingerprints for comparison. In a pilot, the officer gets these references through their own trusted channel. The kit uses the most recent January and February for which both months have closed. Statements remain valid for 90 days from preparation.
3. **Try February against the January request.** Open `fevrier.preuve.clair` and click **Vérifier la preuve**. Expect “Preuve valide, période différente du mois demandé.” The proof is valid but covers a different month. Both batches have the same size, signer and totals.
4. **Verify January.** Keep the same criteria and open `janvier.preuve.clair`. The verifier checks the proof, signature, VAT v2 program, company, exact start and end dates of the month and expected key. It displays **Demande de TVA satisfaite**, **100 pièces** and **€2,783.40** in VAT after credit notes. The officer has received no XML at this point. Keep the accepted proof file with the case.
5. **Inspect the originals separately.** The company now supplies `entreprise/janvier.originaux.clair`. If the application has closed, reopen the saved January proof and verify it against the same request. Under **Contrôle distinct des originaux**, select the private batch. The browser recomputes each XML hash and then the hash of the ordered set with its private blinding value. It compares them with the statement in the accepted proof. After a match, select a document to view its details and amounts. To read the source, open **Afficher le XML original**, then **Fermer les originaux**. Opening the February batch here demonstrates rejection of a different signed batch.

Document inspection reads the private batch in the browser on the officer’s computer. No XML goes to the local server. Closing the originals clears them from the interface. The supplied copy remains on its storage medium. The verdict covers the certified XML bytes. The officer reviews the tax content.

The scenario assumes one signed closing statement per company per month. Offline, the key registry reflects its export date. The program assigns VAT by invoice and credit note date within the scope in [TVA.md](TVA.md).

## Use the software

In **Sources de confiance**, click **Télécharger le vérificateur hors ligne** above the registry. A single archive contains the public keys of all authorities approved on the instance at download time. The same software can therefore verify proofs from multiple authorities offline.

The current distribution targets **64-bit Windows**. The ZIP is about **280 MiB** because it contains Node.js, all three engines, their compilers and the necessary public parameters. Users need no account, subscription, extra download or separate Node installation.

1. Download the software from your trusted Clair instance.
2. Extract the entire ZIP archive and run **demarrer.cmd**. The first launch automatically extracts `logiciel.zip` into a `logiciel` folder.
3. The browser opens a local interface. Choose a **.clair** proof file, optionally enter the expected circuit fingerprint and start verification.
4. Review the circuit, the true/false result (**Vrai/Faux**), public values and sources verified against the downloaded registry.
5. Press **Ctrl+C** in the console to stop the software.

To start without automatically opening the browser, run the following from the `logiciel` folder.

```powershell
.\node.exe --import ./offline/network.mjs ./offline/server.mjs --trust ../sources.clair --no-browser
```

The console displays the local address. The software listens only on `127.0.0.1` and selects an available port. Verification runs in separate processes. No proof goes to the SaaS. The page loads no remote services and the engines cannot download over the network.

## Trust and validity

`sources.clair` contains a `clair-trust/2` registry snapshot with the instance origin, export date, IDs, names, P-256 public keys and SHA-256 fingerprints. The full registry includes program versions and revocation fingerprints without publishing retired keys. A filtered export contains only the requested key, so an absent source appears as unknown. Historical `clair-trust/1` snapshots remain readable without a revocation list. The verifier’s chosen registry supplies the trusted keys. Get the distribution from an instance you recognize as authoritative for this registry. The snapshot has no independent root authority signature.

The software verifies the ZK proof, reconstructs the circuit and verification key with its compilers and checks signatures, approved keys in the snapshot and dates. It supports Noir / UltraHonk, Circom / PLONK, Circom / FFLONK and private signed Noir inputs. It rejects arbitrary verification keys embedded in proofs.

**Offline verification cannot detect a revocation or key replacement after export.** Download the software again to refresh sources. Attestation validity depends on the local clock. A valid proof can report a false result. Check that the requested condition holds and that the circuit matches the expected one.

The value, signature and ID of a private attestation stay out of the proof. Its source and dates remain public. Proofs based on self-reported data remain verifiable without a trusted source and cannot certify origin.

Data files keep the **.clair** extension. The software ships as a **ZIP** for native Windows extraction.

## Prepare and test the distribution

Automated acceptance testing uses Windows 11 Pro x64 (10.0.26300), Node 24.22.2, PowerShell for extraction and Playwright Chromium (revision 1243). The test downloads the archive from the test server, extracts it and starts the verifier on loopback. It blocks external browser requests and engine downloads. Coverage includes both royalty provenance options, funded VAT, legacy formats, attestations and a 500-document batch. A manual test on a physically disconnected second computer remains outstanding. macOS and Linux distributions are outside scope.

Run these commands from the repository on Windows x64.

```powershell
npm ci
npm run build:offline
npm run test:offline
```

The build needs internet access to obtain public parameters and the Node.js license. It caches parameters in `data/offline-cache/` and checks PSE Circom parameters against the project’s pinned BLAKE2b-512 digest. Before distribution, the server checks the archive version, programs, size and SHA-256. At startup, the software checks sizes and SHA-256 hashes for parameters, Node, configuration and application files. These checks detect changes relative to the supplied manifest. Distribution still requires an authenticated instance. The Noir CRS bundles BN254 points up to `2^21 + 1`. Computations exceeding the bundled resources fail explicitly without downloading anything.

Deploy `data/offline/logiciel.zip` and `release.json` together on the server. They contain no accounts, sessions, user files or `.env`. For each download, the server adds only a current public source snapshot. The distribution includes JavaScript sources, licenses shipped with dependencies and the Node.js license.

Rebuild the archive after changes to `offline/`, `shared/`, `zk/`, dependency versions or Node. If no archive exists, the interface indicates that the software is in preparation and hides the download link. A SaaS server on another operating system can distribute the prebuilt Windows artifact.

`npm run test:offline` rebuilds the software, downloads the actual archive over HTTP, extracts it into a temporary directory outside the repository with the launcher’s Windows tool and runs the bundled Node. The test checks all three engines, a private Noir signature and a tampered case with engine network access blocked. The test browser also rejects every request outside the local server.

## Runtime after the audit

Build with the patched LTS release in `.node-version`. The policy rejects unmaintained versions and releases below the minimums in `server/runtime-policy.mjs`. The server no longer offers archives whose `nodeVersion` is rejected. Rebuild the software after updating Node and dependencies. Anyone who downloaded an older archive must replace it manually because offline mode cannot receive the update automatically.
