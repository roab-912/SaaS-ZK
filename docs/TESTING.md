# Testing and quality

## Acceptance testing for 2.0

The [acceptance test report](recette-2.0/README.md) maps each check to its test, data and limitations. The Linux workflow also runs `npm run test:release` after Vitest. This command starts a temporary local server, verifies four cases across two organizations and exercises recovery. The `npm run test:release -- 5` variant processes twenty cases. A 61-second gap between series keeps normal rate limits in effect. Run this measurement on an idle computer.

`tests/release-evidence.test.mjs` replays the published proofs as of their recording time in a test process with a controlled clock. Public verification always uses the current time. An expired snapshot can no longer establish source approval.

The workflow includes keyboard navigation. After the home page loads, the first Tab reaches **Aller au contenu principal**. Activating the link moves focus to the main content. After in-app navigation, the new page heading receives focus.

The proof engine writes public parameters to a shared host cache. In CI, Vitest waits for each test file to finish before starting the next to prevent concurrent writes during the first download.

## Run the checks

```powershell
npm ci
npm run lint
npm run format:check
npm test
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:e2e:built
```

Each npm browser test command runs two consecutive Playwright groups. Each group starts a server with its own in-memory database. Together the scenarios create more than twenty sessions from the same address in fifteen minutes, which would trigger the registration and login limit on a single server. Both groups together cover all files without changing the product limit. For a targeted run, use Playwright directly, for example `npx playwright test --config playwright.built.config.mjs tests/usability.spec.mjs`.

Vitest runs unit and integration tests. React modules use jsdom and Testing Library. Browser workflows use Chromium through Playwright.

Each executable file in `src/`, `server/`, `shared/` and `zk/` has a dedicated file at the matching path under `tests/` with a `.test` suffix. The architecture test fails if a new module lacks its test file. Tooling configuration tests live under `tests/config/`.

Tests must cover behavior, errors, permissions, formats and lifecycles. A file’s presence alone is insufficient. The HTML report from `npm run test:coverage` is available at `coverage/index.html`. Global minimums are 75% for statements, lines and functions and 65% for branches. These thresholds cannot establish security.

## Coverage by area

- **Domain.** Types, bounds, dates, stable hashes, encodings and malformed envelopes.
- **ZK.** Three real engines (Noir / UltraHonk, Circom / PLONK, Circom / FFLONK), a simulated contract adapter, explicit selection, engine-to-circuit binding, mandatory ZK option, witness cleanup, actual compilation and tampered proofs.
- **Server.** Legacy passwords, rotation and expiry, account isolation, CSRF, valid public keys, redacted errors, concurrency and saturation.
- **Stripe.** Real SDK webhook signatures with a simulated Stripe client, authoritative subscription state, cancellation, result pages and reused sessions. No external payment runs.
- **Interface.** Component actions, input errors, subscription access, download, archiving, verification and local retention of private inputs.
- **End to end.** Registration, subscription, circuit, local WASM proof, download, archiving, verification without an account, tampering and expiry.

Circuit, proof, attestation and private key imports and exports use only the `.clair` extension. Tests check file picker filters and actual download names while retaining JSON content validation.

Tests use an in-memory database and separate port, leaving personal servers and databases untouched. The SQLite migration test creates only its own temporary directory.

Circom tests reuse cached public parameters from `data/zk-parameters/`. On a cache miss the first run downloads about 76 MB from PSE and verifies the hash. Constraint tests bypass interface validation to submit invalid witnesses directly to WASM. Cryptographic tests also cover tampering and key reproducibility after recompilation. All three engines run the full browser workflow.

## Visual regression

`tests/visual/dashboard-desktop.png` and `dashboard-mobile.png` are screenshots retained from before refactoring. Tests compare against them with zero differing pixels allowed, without regenerating the reference. They cover 1440 × 1050 and 390 × 844 views.

The screenshots came from Chromium on Windows. A different operating system or rendering engine may change font rendering. Inspect every difference before deliberately updating references. Never replace screenshots just to make a test pass.

## Add a feature

Add the test at the matching path, check the valid case and main errors, then run the relevant suite. For a ZK engine, retain a genuine valid proof and negative tests for the proof, context and public parameters. For a route, also test another account and an account without a subscription.

Architecture tests prevent importing ZK SDKs into screens or domain code and keep SQL in the persistence layer.

## Private Noir signatures

The tests generate a real UltraHonk proof with a hidden P-256 signature, verify it and test revocation and date tampering. They submit witnesses with modified values, signatures, UUIDs or validity periods directly to Noir to check constraints beyond the interface. Noir executes number, date and boolean encodings. Tests inspect mixed public/private envelopes for leaked signatures or private values.

An additional browser workflow configures a private signed input, issues and imports its attestation, generates and archives the proof, then verifies provenance without an account. It checks that API requests and exports exclude private values and signatures and that incompatible engines are rejected.

## Offline distribution

Tests under `offline/` cover the public registry, integrity checks, local access, redacted errors and verification interface. The separate `npm run test:offline` suite builds and downloads the actual software, extracts it outside the repository and uses its bundled Node to check all three engines, a private signature and tampering. See [OFFLINE.md](OFFLINE.md).

## Subscriptions and administration

Tests cover storage caps, simultaneous reservations, expiry and idempotent confirmation of generations, month changes, account isolation and plan changes. The administrator dashboard requires an authorized ID and exposes only aggregates. The Stripe contract covers price selection, expiry of a Checkout session for a different plan and entitlement reconciliation after a price change. Automated tests use a simulated client. Check external transactions and Apple Pay/Google Pay wallets separately with your Stripe account.

See [BILLING.md](BILLING.md) for configuration.

Stripe tests cover the 30-day trial on both plans, the required payment method, prevention of trial reuse after cancellation and prices loaded from Stripe. Browser ZK workflows use a fixture server at `tests/helpers/browser-server.mjs`, restricted to port 3001 with an in-memory database. The regular server never imports its setup routes. No demo endpoint can activate a SaaS account. Test external transactions separately using the `.env` values.

## Certified VAT

`tests/shared/vat.test.mjs` and `tests/zk/noir/vat-*.test.mjs` check business rules and actual constraints. `tests/vat-crypto.test.mjs` adds a 500-document UltraHonk computation that may take several minutes depending on the machine. `tests/vat.spec.mjs` exercises the complete UBL workflow in a browser with archiving and quotas, checks requests for private details and rejects a revoked source. These tests use isolated demo keys, invoices and accounts. See [TVA.md](TVA.md).

## UBL

Tests for `shared/ubl`, `shared/vat-documents` and `src/lib/ubl-validation` cover namespaces, amounts, references, profiles, XSD errors and official Schematron rules. `tests/ubl.spec.mjs` exercises validation, certification, private originals and VAT proof generation in the browser, then anonymous verification and revocation. The main workflow uses 500 documents. The short workflow downloads the ZIP examples from the interface, extracts and reimports their XML, then checks visible errors and mobile layout. It runs with Vite and the built version to cover gzip HTTP responses already decompressed by the browser. Tests also reject legacy batches without UBL originals. The portable distribution test checks a 500-document version 2 UBL statement without network access. `tests/scripts/build-ubl-assets.test.mjs` checks asset generation against source hashes.

Anonymized UBL examples in `tests/fixtures/ubl` cover a sale with a deposit, an AE reverse charge and a G export with a foreign supplier. Official rules run on these documents and on invalid variants with a misplaced Note, invalid VATEX code, incorrect address scheme and conflicting category. The browser workflow also proves their VAT total without exposing details. Import applies no automatic corrections.

## Workflows for nonspecialists

`JourneySteps` tests check accessibility of the current step. The VAT workflow tests passing the signed batch locally to proof generation without an intermediate download and importing a received batch. The foreign supplier browser scenario checks this continuity on mobile, the absence of invoices and private keys from requests, and quotas. General tests still cover all three engines, false results and private signatures with technical settings collapsed.

## Embedded Stripe form

`billing-checkout.test.mjs` and `billing-management.test.mjs` cover account-specific sessions, one-time trial eligibility, cards, expired or changed summaries, pending payments, idempotency and renewal. Each payment component has a dedicated test file with a simulated SDK. The `security.test.mjs` tests check separate CSPs and isolation for ZK and payment documents. `tests/billing.spec.mjs` checks navigation and return to an isolated ZK workspace with a test account and database.

These ordinary automated suites make no Stripe charges. To test the actual form, use test keys from the same account and a test Clair account. Check the 4242 card, card decline, bank authentication, a plan change ending the trial, card update, renewal and entitlements. Wallets require a compatible device and registered HTTPS domain. Component tests do not perform actual Apple Pay or Google Pay payments.

## Security audit

`npm run test:security` tests HTTP abuse handling, session revocation, exclusion of secrets from logs, HTTPS cookies, concurrent password operations and compiler limits. `tests/security.spec.mjs` checks that internal files are inaccessible using a synthetic marker and exercises revocation in the browser. The suites wait for the request budget to reset while leaving production limits active.

Initial Noir generation was also checked with full Vite cache reoptimization. Precompilation entries include the worker to prevent a late reload that would lose the form.

The `.github/workflows/security.yml` workflow prepares linting, npm audit, tests and built application workflows under Node LTS. Its GitHub execution still needs verification after publication. See [AUDIT-SECURITE-2026-11-02.md](AUDIT-SECURITE-2026-11-02.md) for the full audit.

The Linux CI job excludes exact pixel comparisons with Windows screenshots. Those checks still run on Windows. The Windows job builds and tests the portable distribution on pull requests, pushes to main, tags and manual runs.

## Usability

[INTERFACE.md](INTERFACE.md) describes the interface choices. Every new component and utility has its own test file. Scenarios cover clipboard errors, cancelled and failed confirmations, theme synchronization across consumers, blocked storage, public data allowed in printouts and the count of verified UBL documents.

`tests/usability.spec.mjs` covers device preferences, the skip link, FAQ, mobile menu keyboard navigation, password handling, local search, copying a full fingerprint and confirmation before deletion. Cryptographic workflows in `tests/app.spec.mjs` also check printable reports on all three engines and produce a public PDF for Noir. Run `npx playwright test --config playwright.built.config.mjs tests/usability.spec.mjs tests/app.spec.mjs` after `npm run build`.

## Timed VAT demonstration

`npm run demo:tva` builds and measures three complete workflows at each volume of 10, 100 and 500 documents on an isolated in-memory server at port 3002. Each run uses validated XML, actual signing, a Noir proof and anonymous verification. The seven rejection cases then run again. Measurements, screenshots, .clair files, configuration and request checks stay in a generated kit under `data/demo-tva`, which Git ignores. See the [scenario and measurement limits](demo-tva/DEMONSTRATION.md).

Tests for `scripts/vat-demo-fixtures`, `vat-demo-server`, `vat-demo-report` and `benchmark-vat-demo` cover example compliance, intentional errors, server isolation and entitlements, measurement boundaries and statistics. Actual browser runs remain necessary.
