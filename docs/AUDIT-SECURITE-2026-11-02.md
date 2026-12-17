# Clair security audit

The review began on October 30, 2026 and closed on November 2, 2026.

## Scope and outcome

The review covered the repository, npm dependencies, HTTP controls, accounts and sessions, administrator operations, payments, compilers and portable verifier. The user confirmed the scope was **a local proof of concept only, with no production hosting selected**.

Active checks used fictional accounts, in-memory SQLite databases, separate ports and synthetic markers. No malicious payload went to the personal server, no real secret was displayed and no Stripe key was rotated. Payment tests used a simulated client. External Stripe transactions were not repeated.

This document records an internal technical review, fixes and tests. Its scope excludes NIS2 certification, independent penetration testing of deployed infrastructure and mathematical auditing of the ZK engines.

## Findings and fixes

The levels below indicate remediation priorities for this project. They are independent of any recalculated CVSS score.

| ID  | Priority                   | Finding and evidence                                                                                                                                                                                     | Fix                                                                                                                                                                                                                                                                                                                                       |
| --- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 | High                       | The Vite server returned 200 for a marker in `data/` and for `server/config.mjs`. Deploying this server could expose the database or exports. The test downloaded neither an actual database nor `.env`. | Limited the allowlist to browser code and dependencies. Blocked internal files, SQLite and .clair files. Development and preview require a local origin and listener even with Stripe. The same requests, including `?raw` and `/@fs/`, are blocked.                                                                                      |
| A02 | High for some dependencies | The initial report flagged 17 packages, including 5 high-severity findings. These alerts covered installed versions. The review did not demonstrate 17 exploits against Clair.                           | Patched Express/body-parser, Vite, Vitest, Zod 4 and transitive dependencies. Removed the unused elliptic/crypto-browserify chain. Addressed the new minimatch advisory during the review with minimatch 11.0.1 and filelist 2.0.2 overrides to preserve Windows paths. Checked ESLint and filelist. ZK engine versions stayed unchanged. |
| A03 | High for availability      | Noir compilation ran in the HTTP process with no way for the service to interrupt it. An expensive compilation could block other users.                                                                  | Moved compilation to a subprocess without inherited secrets. Added a 180 s timeout, 512 MiB V8 heap cap, bounded output and verified cleanup of temporary files. The existing queue and cache remain bounded.                                                                                                                             |
| A04 | Medium                     | Asynchronous scrypt derivations had no global concurrency limit. IP limits alone cannot bound distributed attacks.                                                                                       | Limited each process to two simultaneous derivations. Excess requests receive 429 without an unbounded queue. Added a limit of ten failed logins per normalized account over fifteen minutes alongside the IP limit.                                                                                                                      |
| A05 | Medium                     | Signing out on one device could not revoke other sessions of a compromised account.                                                                                                                      | Added authenticated, origin-protected `POST /api/auth/logout-all` and a button in **Mon abonnement**. Other users’ sessions remain valid. HTTPS uses the `__Host-clair_session` cookie with `Secure`, `HttpOnly` and no `Domain`.                                                                                                         |
| A06 | Medium                     | Sensitive actions lacked an application security log.                                                                                                                                                    | Added events for login, failure, registration, logout/revocation, registry changes and billing operations. A strict allowlist permits IDs, public fingerprints, plan and timestamp. It excludes passwords, email addresses, witnesses, private keys and payment secrets.                                                                  |
| A07 | High before production     | The machine used Node 25.4.0, an end-of-life release line. The portable builder copied this runtime.                                                                                                     | Added a patched LTS policy. Production startup, builds and distribution of outdated offline archives are blocked. `.node-version` recommends 24.22.2. The system installation was left unchanged and still needs an update.                                                                                                               |
| A08 | Medium                     | Request decompression ran before business logic, including on the webhook. A body-parser advisory affected this path.                                                                                    | Patched the dependency and set `inflate:false` on JSON and the raw Stripe body. gzip/deflate/br receive 415 before decompression. HTTP timeouts and requests per socket are bounded.                                                                                                                                                      |

The V8 cap does not cover all native/WASM memory. Production hosting must also impose memory, CPU and process limits. The added logs alone cannot provide centralized monitoring, tamper-proof storage or an exhaustive history of every action.

## Existing controls reviewed again

- Hashed session tokens, rotation at login, expiry and server-side access control.
- Owner filtering for circuits and proofs, parameterized SQL and transactional quotas.
- Administrator authorization by ID, public key validation and rejection of private keys in the registry.
- Exact origin checks on mutations, Stripe webhook signatures over raw bytes and a subsequent Stripe status refresh.
- Separate payment and ZK CSPs, with Stripe excluded from the private computation document.
- Circuit and file limits and rejection of DTDs, external entities and overly complex XML.
- Checks of public parameters, expected circuit, signatures and revocation. A valid proof can report a false result.
- Local handling of private witnesses, UBL invoices and signing keys. A signature attests to an issuer’s statement. It cannot guarantee the holder’s identity or the accuracy of the accounts.

The reviewed workflows demonstrated no SQL injection, arbitrary program execution through a circuit, XXE or elevation of a standard account to administrator. Other configurations or dependencies may still be affected.

Checks of tracked files and sensitive filename patterns across the repository’s 14 commits found no candidate secrets under the rules examined. This targeted check leaves full secret scanning and review of all remote histories outstanding.

## Reproduce the checks

Use the Node version in `.node-version` for production and the portable software.

```powershell
npm ci --ignore-scripts
npm run audit:dependencies
npm run test:security
npm run lint
npm test
npm run build
npx playwright test tests/security.spec.mjs tests/billing.spec.mjs tests/saas.spec.mjs tests/catalog.spec.mjs tests/app.spec.mjs
```

The browser suite keeps production rate limits and waits for them to reset between workflows. The `security.spec` test uses a synthetic temporary file and confirms that it is inaccessible. Compiler tests compare deterministic bytecode and check the subprocess environment for secrets. Existing cryptographic tests also cover the three engines, private signatures and VAT on 500 invoices.

The `.github/workflows/security.yml` workflow prepares these checks on GitHub with a read-only token and official actions pinned by commit. Push and run the workflow to obtain CI evidence. Its local presence alone cannot demonstrate success. Dependabot prepares updates without automatically merging cryptographic changes.

The coverage of `npm audit` excludes some vendored assets, including SaxonJS, UBL schemas and WASM files. A clean npm result cannot rule out flaws in those components.

## Results at close

The following local checks finished on November 2, 2026.

- **npm audit** reported **0 known vulnerabilities** after the new minimatch advisory was addressed.
- **Full suite on Node 24.22.2 LTS** passed **122 files and 290 tests**.
- **Browser testing** passed **10 development workflows** and then **10 on the built version**, covering all three engines, accounts, billing and file/session protections.
- **UBL validation on the built version** passed **1 additional workflow**, including rejection of invalid amounts and mobile layout checks.
- **Windows distribution rebuilt with Node 24.22.2** passed **1 full test** with three engines, a private signature and 500 invoices, using the bundled Node and blocked engine networking.
- **Build, lint, formatting and diff whitespace checks** passed. Rollup reported removing Zod comment annotations during compilation. The build completed.
- **CycloneDX inventory** generated at `data/security-audit/sbom.cdx.json` listed **463 npm lockfile components**, including optional dependencies. This ignored local file covers only part of the infrastructure and vendored assets.

The review session did not run GitHub CI or test production hosting. The system Node installation stayed unchanged. An official LTS executable with its SHA-256 checked against the Node.js manifest was used only for local validation and building.

## Open risks

| ID  | Status before public launch     | Work required                                                                                                                                                                               |
| --- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R01 | Blocker                         | Replace Node 25 on operations machines with a patched LTS release. Maintain runtime thresholds and rebuild distributions after every update.                                                |
| R02 | Blocker for a NIS2 target       | Add appropriate multifactor authentication, at least for administrators and operations. Define recovery and revocation. This audit added no MFA.                                            |
| R03 | Pending on the hosting platform | Configure real TLS, a dedicated system account, least privilege for SQLite and secrets, OS limits, proxy, network filtering and denial-of-service protection. Hosting remains undecided.    |
| R04 | Implement and demonstrate       | Set up separate encrypted backups, recovery objectives and a restore exercise. Avoid ad hoc copies of a SQLite file and its WAL during writes.                                              |
| R05 | Organize                        | Centralize event collection, retention, access control and alerts. A machine administrator can delete local logs.                                                                           |
| R06 | Organize                        | Establish governance, approved risk assessment, supplier monitoring, incident management, training and evidence of implementation. See NIS2.md.                                             |
| R07 | Plan                            | Arrange a penetration test of the deployed application and independent review of circuits, compilers and ZK guarantees. These assessments remain outside the repository review.             |
| R08 | Before commercial launch        | Implement email verification and secure account recovery. Registration still distinguishes an already registered address. A declared address alone cannot establish identity.               |
| R09 | Depends on distribution model   | Establish independent authenticity for portable software and snapshots. Plan code/distribution signing, an update policy and a lifetime. Offline users cannot see revocations after export. |

Account limits may temporarily inconvenience users targeted by hostile attempts. MFA, detection and network protection remain necessary. Limits and locks apply to one instance. A multi-instance architecture would need shared storage.

## References

- [ANSSI guidance on NIS2 and ReCyF](https://messervices.cyber.gouv.fr/nis2), accessed November 2, 2026.
- [Directive (EU) 2022/2555](https://eur-lex.europa.eu/eli/dir/2022/2555/oj).
- [Supported Node.js releases](https://nodejs.org/en/about/previous-releases) and [official schedule](https://github.com/nodejs/Release/blob/main/schedule.json).
- [body-parser advisory](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828).
- [minimatch advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249).
