# Architecture

## Release 2.0

The registry built by `createFundedRegistry` associates each version with its rule, parameters, circuit builder, matching logic for the frozen request, binding validation and receipt projection. The server uses this definition throughout the funded check workflow. Only VAT and Royalties are registered by default. Application code supplies additional definitions at startup. No client file can add a trusted rule.

The [check-in test](../tests/funded-passage.test.mjs) injects a fictional module into an isolated server. It reuses the request, invitation, calculation, submission and verification routes, credit ledger and Noir engine. The source signs the time and position as one private value to prevent combining separate events. One integer encodes two fictional 10-bit coordinates and the minute of the day. The attestation’s private UUID serves as the pseudonym. The signed field binds the check-in to the request fingerprint. The verifier reconstructs the circuit from the context and agreed key. Each interval includes its lower bound and excludes its upper bound.

See the [acceptance test measurements](recette-2.0/README.md) and [migration and recovery procedure](recette-2.0/EXPLOITATION.md).

The MVP retains its screens, CSS classes, HTTP routes and SQLite tables. Legacy `clair-proof/1` envelopes remain compatible. `clair-proof/2` adds a public true/false result and readable public values.

## Responsibilities

The [check request contract](CONTROLES.md) defines the VAT and Royalties modules, versioned case context and reservation rules for funded checks. Migrations 4 and 5 add organization workspaces, pilot quotes, frozen revisions and invitations with hashed secrets. See [Organization workspaces](ORGANISATIONS.md).

| Layer             | Location                                       | Responsibility                                                             |
| ----------------- | ---------------------------------------------- | -------------------------------------------------------------------------- |
| Interface         | `src/features/`                                | One module per screen or feature, with no dependency on cryptographic SDKs |
| Shared components | `src/components/`                              | Reusable presentation                                                      |
| Browser services  | `src/lib/`                                     | HTTP, downloads, formatting and worker lifecycle                           |
| Domain            | `shared/`                                      | Typed tree, validation, hashes, public parameters and proof envelope       |
| ZK application    | `zk/operations.mjs`, `zk/registry.mjs`         | Common contract and explicit selection of an approved engine               |
| Noir adapter      | `zk/noir/`                                     | Noir translation, compilation, WASM and UltraHonk proof                    |
| HTTP composition  | `server/app.mjs`                               | Dependency assembly and middleware order                                   |
| Routes            | `server/routes/`                               | Authentication, billing, organizations, circuits, proofs and issuers       |
| Server services   | `server/billing.mjs`, `server/compiler.mjs`    | Stripe lifecycle and bounded, cached compilation                           |
| Persistence       | `server/database.mjs`, `server/repository.mjs` | Schema, idempotent migration and parameterized SQL queries                 |

```mermaid
flowchart LR
  UI[React screens] --> Domain[Public domain model]
  UI --> Client[Browser services]
  Client --> HTTP[Server routes and services]
  HTTP --> Repo[SQLite repository]
  HTTP --> Compiler[Compiler registry]
  Compiler --> NoirCompiler[Noir compiler]
  Compiler --> CircomCompiler[Circom and PLONK / FFLONK setup]
  Client --> Worker[Local worker]
  Worker --> Operations[ZK contract]
  Operations --> Registry[Engine registry]
  Registry --> NoirRuntime[Noir / UltraHonk]
  Registry --> CircomRuntime[Circom / PLONK / FFLONK]
```

Private data travels only from the form to the worker. Compilation receives the public circuit. Saving receives the public envelope. The witness stays local.

## Available engines

The `shared/engines.mjs` catalog exposes Noir / UltraHonk, Circom / PLONK and Circom / FFLONK. The optional `circuit.engine` field records the choice without modifying older circuits. Circom adapters live in `zk/circom/`. See [ENGINES.md](ENGINES.md) for parameters, limits and compatibility.

## Add a ZK engine

1. Create a `zk/engine-name` folder with a stable, versioned ID and add it to the `shared/engines.mjs` catalog.
2. Provide a server adapter with `id` and `compile(circuit)` returning `hash`, `artifact` and optionally `source`. The hash must exactly match the canonical domain representation.
3. Provide a browser adapter with `id`, `prove({circuit, compiled, values, onProgress})` and `verify({envelope, compiled, onProgress})`. The first method returns a public envelope, the second `{valid: boolean}`.
4. Statically register the compiler in `createCompiler` (`server/compiler.mjs`) and the browser adapter in `src/zk.worker.js`. Never read a module path from a proof file.
5. Select the same ID in `compileForEngine` and `launchProof`. Verification automatically selects the envelope’s engine from the explicitly registered set.
6. Add dedicated tests for the contract, real proofs, tampering and resource cleanup, then cover the browser workflow.

The registry checks required methods and rejects duplicates and unknown engines. The compiler checks the hash returned by the adapter. The worker checks the hash and engine ID before invoking the engine.

### Envelope v1 contract

Version 1 uses a base64-encoded binary proof and an array of hexadecimal public parameters. The first parameter binds the circuit using the first 248 bits of its SHA-256 digest. The remaining parameters follow public input order. The engine must constrain these values and support an encoding that represents this context. Different semantics require an explicit adapter or a new envelope version. Approximate interpretations of v1 are unsafe.

Adapters reconstruct keys from the compiled circuit. They never use an arbitrary verification key supplied by a proof holder.

### Envelope v2 contract

A version 2 circuit constrains the rule result to a public boolean immediately after the context. The `clair-proof/2` envelope adds `result` and `publicData`. The `parseProof` function checks that these match the encoded parameters. `buildProofEnvelope` constructs the fields from parameters actually produced by the engine. Consumers must distinguish cryptographic validity from the rule result.

`shared/evaluate.mjs` locally evaluates data before computation to flag missing fields, division by zero and overflow. Engine constraints remain necessary regardless of these diagnostics. `shared/validation.mjs` turns schema errors into messages naming the affected fields without repeating rejected values.

### Provenance of signed inputs

`shared/attestations.mjs` provides the versioned format, Web Crypto signatures, fingerprints and provenance checks. A `signed` input references a source policy bound to the circuit fingerprint. A `clair-proof/3` envelope includes the expected public attestations. Version `clair-proof/4` adds private Noir signatures. Only dates appear in `privateAttestations` and exports omit the private attestations themselves. `shared/private-attestations.mjs` defines the signed binary message and date binding. `zk/noir/private-signatures.mjs` generates SHA-256/P-256 constraints and prepares the private witness. Engines must declare this capability. `zk/operations.mjs` augments ZK verification with checks of signatures, public values and current approval. The interface never treats an embedded key as an authority. See [SOURCES.md](SOURCES.md).

## Compatibility and migration

- The public circuit schema and its canonical fingerprint remain unchanged.
- The legacy `noir-beta9-ultrahonk-0.87` engine stays registered with `keccakZK` enabled.
- Exports and file pickers use `.clair`. JSON protocols and SQLite archives remain unchanged.
- Startup adds only missing tables and indexes. Accounts remain intact.
- Existing passwords remain verifiable and are rehashed after successful sign-in.
- The server application can be imported without opening a port. `startServer` supports testing and explicit shutdown.

The MVP deliberately uses one process. Its registry, rate limits, compilation queue and Stripe locks are local to the process.

## Portable verifier

`offline/` provides a standalone interface and a loopback-only server. Compilation and verification reuse the project’s ZK adapters in an isolated process. `scripts/build-offline.mjs` bundles explicitly approved modules, their dependencies, Node and public parameters. `server/routes/offline.mjs` distributes this archive with a `clair-trust/2` registry snapshot validated by `shared/trust-snapshot.mjs`. The same registry is available without an account through `GET /api/verification-registry`. Both verifiers share `shared/verification-report.mjs`, which distinguishes calculation, provenance and request matching. The requester can export a separate reference only once the request is frozen. Every case view refreshes source status without modifying the submission receipt. No server secret enters the package. See [OFFLINE.md](OFFLINE.md) for usage, trust and preparation.

`server/plans.mjs` centralizes plans. SQLite migration v2 adds the plan and generation reservations without removing existing data. The repository enforces storage and generation quotas in transactions. Administrator routes return only aggregate statistics to authorized IDs. See [BILLING.md](BILLING.md) for counting rules and Stripe.

## Ready-to-use circuits

The **Mes circuits** catalog offers checks for legal age, income strictly above a threshold, income covering three times the rent and residence in a department of Île-de-France. Selecting a template opens the generation form directly without saving it. Clair saves the public version 2 circuit when generation starts after data and attestation validation, or when the user explicitly saves in the editor. Customizing a template therefore leaves no unmodified copy in the workspace. An identical saved circuit is reused without taking another slot. Saving never prefills or transmits private data.

`src/features/circuits/catalog-model.js` defines templates and their initial public parameters. Noir is the default engine. Advanced catalog options let users choose another engine. **Circuit personnalisé** opens the existing editor. From a template, **Personnaliser ce circuit** lets users configure attestations, among other options. Templates initially use self-reported values.

Income thresholds and rents use whole euros per month. The legal age cutoff is a public date initially set to 18 years ago and editable in the form. The proof includes the thresholds actually used. The verifier must review them.

## Specialized VAT program

The VAT template uses a fixed Noir program, a private matrix limited to 500 documents and a complete signed statement. `shared/vat.mjs` defines the data contract. `zk/noir/vat-source.mjs` emits the program and `zk/noir/vat-runtime.mjs` builds commitments and private witnesses. The interface lives in `src/features/vat/`. It reuses the existing routes, quotas, archives, issuer registry and portable verifier. See [TVA.md](TVA.md) for scope, formats and the trust boundary for completeness.

## UBL adapter

`shared/ubl.mjs` normalizes invoices after validation. `shared/vat-documents.mjs` defines private traceability and its signed commitment. `src/lib/ubl-validation.js` runs bundled XSD and Schematron checks, and `src/features/vat/ubl-import.js` manages the local batch. `scripts/build-ubl-assets.mjs` rebuilds pinned official assets without downloading anything. No server endpoint accepts XML invoices. The Noir VAT program remains independent of UBL syntax. See [UBL.md](UBL.md).

## Guided workflows

`JourneySteps` provides accessible step indicators. `VatPage` keeps the private batch in memory through import, signing and proof generation. `VatAuthority` appears in the same workflow. Its `onReady` callback passes the signed batch to the parent, which rechecks the registry, signature and fingerprints before continuing. The batch never enters global application state, browser storage or a new server route. Leaving the page stops current operations. Users can still download the batch to hand it to another person. Cryptographic settings and JSON/JWK pasting are advanced options. See [UX.md](UX.md).

## Integrated billing

`server/billing.mjs` coordinates Stripe synchronization and per-account locks. `server/billing-checkout.mjs` manages Elements sessions for subscription and card replacement and handles authoritative confirmation. `server/billing-management.mjs` handles masked status, previews, plan changes and renewal. Routes remain in `server/routes/billing.mjs` and prices in `server/pricing.mjs`.

`src/features/billing/PaymentPage.jsx` assembles the Clair pages. `CheckoutPayment` and `InvoicePayment` isolate the two browser SDK workflows. `src/lib/stripe-client.js` loads Stripe on demand. These pages load lazily and use separate documents to preserve ZK page isolation. See [BILLING.md](BILLING.md).

## Security hardening

`server/audit.mjs` centralizes redacted security events. `server/runtime-policy.mjs` defines supported Node release lines and minimum versions for production and distributions. Noir compilation runs in `zk/noir/compile-worker.mjs` with temporary path checks by `compile-path.mjs`, a timeout and resource limits. The HTTP process runs without loading the compiler SDK for this work.

`src/lib/browser-globals.js` and targeted injection of the three required globals replace general browser polyfills. Validation uses Zod 4. The canonical circuit format and ZK versions remain unchanged. See the [audit](AUDIT-SECURITE-2026-11-02.md).
