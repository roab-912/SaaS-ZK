# NIS2 readiness

As of November 2, 2026, Clair was a local proof of concept with hosting still to be selected. **No claim of NIS2 compliance or certification is made.**

NIS2 sets obligations for the entity concerned, including technical and organizational measures. This audit contributes to the software assessment. It provides no SaaS certification. According to the [ANSSI page](https://messervices.cyber.gouv.fr/nis2) consulted on that date, French transposition was in progress and ReCyF was a working draft subject to change. Reassess the applicable framework before deployment.

The repository alone cannot determine whether the operator falls within scope, its category or the applicable framework. Examine actual activities, size, exceptions and any sector-specific rules. ANSSI points to specific European requirements for certain categories of digital providers. Verifying signatures in Clair does not establish legal status as a trust service provider.

## Initial inventory to complete

| Asset                      | Data and dependencies                                             | Existing measures                                         | Missing owner or evidence                                         |
| -------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- |
| Application and repository | Code, configuration, npm lockfile, workflows                      | Tests, review, npm audit, pinned ZK versions              | Service owner, branch protection, GitHub access review            |
| HTTP server                | Public circuits and envelopes, sessions, entitlements             | Origin checks, authentication, limits, isolated compilers | Hosting provider, network, monitoring and OS limits               |
| SQLite and backups         | Email addresses, password hashes, sessions, archives              | Parameterized SQL, owner isolation                        | Backup owner, encryption, demonstrated restoration                |
| Browser                    | Private values, UBL, attestations and private keys during use     | Local computation, form cleanup, CSP                      | Device policy and user awareness                                  |
| Authority registry         | Public keys, approvals, revocations                               | ID-based administration and change events                 | MFA, approval procedure, rotation and compromise response         |
| Stripe                     | Customer IDs, subscriptions and payment methods managed by Stripe | Signed webhooks and server-side refresh                   | Stripe access review, account MFA, contract and vendor monitoring |
| Portable verifier          | Code, runtime, parameters and public snapshot                     | Local verification, Node policy and bounded resources     | Distribution signing, renewal and revocation notices              |

Also inventory dependencies for administrator workstations, DNS, TLS certificates, email, backup tools and subcontractors. No inventory of these items has been taken on real infrastructure.

## Readiness mapping

This matrix draws on the themes of Articles 20, 21 and 23 of the directive. It covers only part of ReCyF and assigns no compliance level.

| Topic                                    | Available in the project                                                       | Evidence still needed                                                                                     | Priority                        |
| ---------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Governance and risk                      | Technical report, trust boundaries                                             | Named owner, approved risk assessment and information systems security policy, budget and periodic review | Before public exposure          |
| Incidents                                | Redacted security events                                                       | Collection, alerts, contacts, procedure and exercise, applicable reporting obligations                    | Before public exposure          |
| Continuity                               | Persistent SQLite                                                              | Separate encrypted backup, RPO/RTO, restoration and crisis management                                     | Before public exposure          |
| Suppliers                                | Identified dependencies, npm lockfile, documented Stripe and public parameters | Supplier register, contract clauses, assessment and change monitoring                                     | Before public exposure          |
| Secure development                       | Fixes, abuse tests, prepared CI, patched dependencies                          | Completed CI runs, two-person review, alert handling, deployment penetration test                         | Before public exposure          |
| Control effectiveness                    | Automated tests and internal review                                            | Regular measurements, independent review and tracking of gaps                                             | Before sensitive production use |
| Cyber hygiene and training               | User and security documentation                                                | Training for operators, users and authorized personnel                                                    | Before operations               |
| Cryptography and keys                    | P-256 signatures, public/private separation, pinned ZK versions                | Key management policy, rotation, recovery, compromise response and independent ZK review                  | Before using real data          |
| Accounts and access                      | Revocable sessions, ID-based administration, authentication limits             | MFA, permission reviews, account lifecycle, recovery and offboarding                                      | Before public exposure          |
| Strong authentication and communications | HTTPS required in production                                                   | Appropriate MFA, backup administrative channels, checks on hosting, GitHub and Stripe accounts            | Before public exposure          |

## Launch decision

The service owner must complete and approve the following steps.

1. Confirm regulatory scope and jurisdiction using ANSSI resources and qualified assistance if needed.
2. Install a patched Node LTS release and select hosting. Document the architecture, data flows, responsibilities and access.
3. Deploy MFA, account recovery, secrets management and a policy for signing authorities.
4. Configure backups and demonstrate a successful isolated restore. Set recovery objectives and acceptable data loss windows.
5. Centralize logs, define alerts and exercise incident response.
6. Run CI and a penetration test against the final deployment, then address gaps.
7. Keep evidence of versions, dated results, approvals, exercises, fixes and risk acceptance.

Organizational commitments belong to the operator. This document assumes no prior approval of any owner, contract, response deadline, RPO or RTO. See the [technical report](AUDIT-SECURITE-2026-11-02.md) and [incident response template](INCIDENTS.md).
