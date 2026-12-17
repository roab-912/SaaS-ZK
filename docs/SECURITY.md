# MVP security

## Scope of the 2.0 acceptance test

The [network and privacy checks](recette-2.0/README.md) cover synthetic data, JSON bodies, application logs and calls to the simulated Stripe client. An independent infrastructure audit remains outside their scope. Public proofs expose totals and may reveal information about small batches. Keep invitation links, originals, signing keys and backups confidential.

The [recovery guide](recette-2.0/EXPLOITATION.md) describes SQLite integrity checks and restoration into a new directory. Protect copies to the same standard as the active database and define retention periods before the pilot.

These checks improve product resilience. The compiler and cryptographic libraries have not undergone an independent audit as part of this work.

## Trust boundaries

Users control imported circuits and files. The application code, SDKs and registered adapters are trusted. A proof cannot trigger loading a remote module or supply an arbitrary verification program.

A valid proof over self-reported data cannot certify its accuracy, origin or holder. Signed attestations add verifiable provenance without certifying the holder’s identity or the accuracy of the statement. Business system connectors still need implementation.

## Controls in place

- Strict object validation rejects additional fields. HTTP size, depth and block count limits apply before recursive schemas.
- Public parameters are checked by type, including valid calendar dates, 0/1 booleans and 32-bit integers. Hexadecimal and base64 representations have size limits.
- Compilation is serialized, with at most eight distinct waiting jobs, deduplication, a cache limited to fifty circuits and 64 MiB of serialized JSON, and independent result copies.
- Asynchronous scrypt hashing uses random salts and constant-time comparison. New hashes use `N=32768`, `r=8`, `p=3`. Login recognizes and migrates older formats. This memory/CPU trade-off is among the [OWASP reference configurations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt).
- Cookies use `HttpOnly` and `SameSite=Strict`, with `Secure` and the `__Host-` prefix on HTTPS. The server stores hashes of random tokens, rotates them on login and enforces expiry.
- Origin checks protect mutations. The Stripe webhook is exempt only because its signature is verified over the raw body.
- The server authorizes each protected operation and filters every archive query by owner.
- Administration is restricted to approved account IDs. Cryptographic parsing of P-256 keys rejects private keys and invalid points.
- SQL stays in the repository layer and uses bound parameters.
- Expected errors have explicit messages. Unexpected errors return a generic 500 response with an ID. Logs exclude request bodies and exception messages that could contain secrets. See [OWASP error handling guidance](https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html).
- A `finally` block clears the ZK witness after execution, including failed generation or verification. The backend is destroyed before publishing a result. Worker messages omit private provider diagnostics.
- Cancellation, errors, invalid messages and timeouts stop the worker and settle the promise exactly once.
- Demo mode requires a local origin and listener. Production prohibits demo mode and requires HTTPS.
- The server retrieves the current Stripe state. Browser parameters cannot activate a subscription. Synchronization is serialized per customer and expiry applies only to the configured price.

## Operations

Keep `.env`, `data/`, user exports and logs outside the repository. Use persistent storage and SQLite backups. Configure the proxy explicitly. The application does not trust arbitrary `X-Forwarded-For` headers.

In-memory request rate limits and billing locks target a single instance. SQLite transactions persist subscription quotas and generation reservations independently of browser counters. Multiple processes would require shared storage for sessions, limits and locks. Circom setup runs in an isolated subprocess with a timeout. Noir compilation now uses a subprocess without inherited secrets, a 180-second timeout and a 512 MiB V8 heap cap. That cap does not cover all native/WASM memory. Operating system limits still need configuration.

JavaScript cannot guarantee physical erasure of every memory copy. Computation runs locally, but Noir loads public parameters from `crs.aztec.network`. Circom requires an initial server download of PSE universal parameters with a pinned digest. The web service still needs network access. A [separate portable verifier](OFFLINE.md) bundles its parameters and a registry snapshot for offline use. See [ENGINES.md](ENGINES.md) for trust boundaries.

Noir and Barretenberg versions stay pinned together to preserve historical proofs. Run cryptographic and compatibility tests for every update. A clean `npm audit` result cannot establish an absence of vulnerabilities.

Remaining exclusions include an independent cryptographic audit, password recovery, email verification, attestation connectors, proof of possession and copy protection.

## Validity and public result

For v2 circuits, a cryptographically valid proof can report `result: false`. An application requiring a satisfied condition must check **both proof validity and a true result**, as well as the expected circuit and its public parameters. Successful verification alone no longer establishes that the condition holds.

Readable `result` and `publicData` fields must match cryptographic parameters. They provide no independent basis for trust. Import or verification rejects tampering. Version 1 proofs retain their historical semantics and can prove only a true condition.

## Signed provenance

`clair-attestation/1` attestations cover only public inputs. The worker checks their ECDSA signatures, exact match with public circuit parameters, validity period and key in the approved registry retrieved again by the client. The circuit fingerprint includes the source policy. A signed envelope cannot be downgraded to a self-reported proof for the same circuit. Embedded keys confer no authority. Revocation and key replacement remove approval on the next verification.

For public inputs, signature verification runs outside the circuit. For private inputs, Noir enforces SHA-256, ECDSA P-256 and binding to the value used inside the circuit. The circuit policy fixes the public key and its fingerprint is compared against the approved key. The `clair-proof/4` envelope excludes the private attestation’s value, signature and ID. Issuance and expiry dates are public and bound to the proven parameters. Every verification checks their validity. Circom rejects these inputs even if a call forces a different engine. Signing takes place on the attestation issuance page or in the manual generation panel without an external connection. The private key stays in local memory, is cleared from the form after the attempt and never enters messages to the worker or server. Possession of an attestation cannot prove the holder’s identity. The registry depends on the verifying instance and time validity depends on its clock. See [SOURCES.md](SOURCES.md).

## VAT proofs

Invoices and the commitment’s blinding value stay in the browser. The certified batch supplied by the issuer contains this private data. Keep it separate from the public proof. The proof binds a fixed Noir program and Poseidon2 commitment to the statement signed by a key in the approved registry. Public parameters bind the statement’s period, count and company. The signing authority attests to completeness relative to the invoicing software. The proof cannot detect documents unknown to that system or guarantee the statement is the latest revision. Verification checks validity dates and revocation. Offline checks rely on the downloaded registry. See [TVA.md](TVA.md) for bounds, formats and tax exclusions.

## UBL import

Local XML reading and validation apply limits before DOM construction, reject DTDs and entities, validate XSDs against a bundled schema graph and run precompiled Schematron rules. XML data never renders as HTML or determines resource URLs. Originals stay private in version 2 batches. The authority’s signed statement binds their hashes to normalized data. The circuit proves calculations on normalized data. XML parsing and validation of any XML signature fall outside the circuit. See [UBL.md](UBL.md).

## Payments in Clair

Pages under `/abonnement/` use Stripe iframes and a dedicated production CSP. Stripe requires these pages to run without cross-origin isolation. The rest of the site retains COOP/COEP isolation and a CSP excluding Stripe. Payment links load a new document and returning to circuits reloads the isolated document. The Stripe loader uses its pure entry point and injects no scripts on import.

Payment details go directly to Stripe. Sensitive billing responses require authentication and disable caching. Neither a return session nor an SDK result grants entitlements. The server retrieves the current Stripe state. Plan changes use a five-minute account-specific summary rechecked before mutation and protected by an idempotency key. A replacement card must come from a successful SetupIntent for the same customer as the subscription. Exact origin checks protect mutations. See [BILLING.md](BILLING.md) for trial and proration rules.

## November 2, 2026 audit

See the [dated report](AUDIT-SECURITE-2026-11-02.md), [NIS2 readiness review](NIS2.md) and [incident response template](INCIDENTS.md). This review and its tests provide no certification.

Development and preview require a local listener and origin even with Stripe. Vite serves only required browser directories. Data, exports, keys, server code and the SQLite database are excluded. The server rejects compressed HTTP bodies before decompression and retains size and origin limits.

Each process allows two concurrent scrypt derivations. In addition to the IP limit, login permits ten failed attempts per account over fifteen minutes. **Mon abonnement** lets users revoke all sessions for their account. Sensitive event logs use an allowlist of fields. The operator must configure collection and retention.

Production and portable software builds and downloads require a patched LTS runtime specified in `server/runtime-policy.mjs`. The recommended version appears in `.node-version` (24.22.2 at review time). Node 25.4.0 on the development machine was no longer maintained. Replace that installation before operating or rebuilding with the usual commands. Review security minimums after each Node release. This policy does not update automatically.

Run `npm run audit:dependencies` to check dependencies. The general cryptographic polyfill chain has been removed. The browser receives only `Buffer`, `global` and `process`. The minimatch 11.0.1 and filelist 2.0.2 overrides fix a transitive dependency while preserving Windows path handling. Tests cover the affected tools. ZK engines remain pinned for proof compatibility.
