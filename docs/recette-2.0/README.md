# Clair 2.0 · Acceptance testing for requester-funded checks

On December 14, 2026, two demo organizations processed **20 cases** on the same installation. Each used 10 credits. Their common supplier responded for free. A third party verified every proof without an account. After restoration, all 20 proofs and 40 receipts matched the originals.

[Install, add a client and restore](EXPLOITATION.md) · [View raw measurements](mesures.json) · [Repeat the tests](../TESTING.md)

## Verify a result

| September 2026 check         | Public result | Demo files                                                                                                                    |
| ---------------------------- | ------------: | ----------------------------------------------------------------------------------------------------------------------------- |
| Royalties                    |       €300.00 | [Proof](royalties.preuve.clair) · [Request reference](royalties.demande.clair) · [Receipts and verdict](royalties.recus.json) |
| Sales VAT after credit notes |        €19.10 | [Proof](vat.preuve.clair) · [Request reference](vat.demande.clair) · [Receipts and verdict](vat.recus.json)                   |

1. Download the raw files. Open **Vérifier une preuve** and select the `.preuve.clair` file. Add the `.demande.clair` reference to compare the proof with the expected check. In a real case, obtain the reference from the requester through an independent channel.
2. Review the calculation, request match and source status separately. A signature identifies the key that signed the batch. The organization still needs to establish who holds that key and which data the source vouches for.
3. Compare the receipt fingerprints. The supplier’s submission costs zero credits. The requester confirms one credit for verification. Reviewing the same result costs nothing extra.

The fictional keys are specific to this run. The [archived registry](sources.clair) lets you reproduce the verdict as of that date. Another installation may report an unknown source. The registry expires after seven days and signatures have a freshness limit. Repeat the acceptance test for a current demo. Never approve these demo keys in production.

### Check the amounts by hand

- **Royalties.** A €12,000 sale of product A and a €2,000 credit note give a €10,000 base. Exclude the €5,000 sale of product B. The 3% rate gives €300.00. The [reference calculation](../../tests/helpers/royalty-oracle.mjs) works in whole cents with `BigInt` independently of the circuit. It rounds once at the end of the period, with half cents rounded away from zero. See the [fictional line items](../../tests/helpers/royalties.mjs) and [reference cases](../../tests/royalty-oracle.test.mjs).
- **VAT.** The [two fictional UBL documents](../../tests/helpers/ubl.mjs) go through validation and batch signing. Subtracting €2.28 on the credit note from €21.38 in VAT charged gives €19.10. The [VAT guide](../TVA.md) explains the scope of this result.

| Royalty case at 3%                               | Reference amount |
| ------------------------------------------------ | ---------------: |
| €100 sale of A and €25 credit note for B         |            €3.00 |
| €100 sale of B with no line for A                |            €0.00 |
| €100 credit note for A linked to an earlier sale |           −€3.00 |
| €0.50 sale of A                                  |            €0.02 |
| €0.50 credit note for A                          |           −€0.02 |
| Two separate €0.50 sales of A                    |            €0.03 |
| Explicitly confirmed and signed empty batch      |            €0.00 |

Clair must reject a missing signed line, an unlinked credit note or a duplicate document. A valid proof for a different contract or request cannot satisfy this case. See [batch checks](../../tests/shared/royalties.test.mjs) and [proof checks](../../tests/shared/royalties-proof.test.mjs).

## Reproduce the test on an isolated installation

After [installation](EXPLOITATION.md), run the appropriate command from the repository root.

| PowerShell command                                | Exercise                                                                                                                                                 |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm.cmd run test:release`                        | Run four cases with interruptions and restoration. Linux CI uses this scenario.                                                                          |
| `npm.cmd run test:release -- 5`                   | Run five series totaling twenty cases. A 61-second pause between series keeps requests within rate limits.                                               |
| `npm.cmd test -- tests/release-evidence.test.mjs` | Recompile and verify the two published proofs, signatures, references and receipt fingerprints as of the recording date. Only this test fixes its clock. |

The [scenario](../../scripts/recette-2.0.mjs) starts a [separate local server](../../tests/helpers/release-server.mjs) with a temporary database, ephemeral key, operator, two managers and a free account. It creates organizations through the API, activates their quotes, gets each organization to approve the source, sends invitations and swaps the VAT and royalty roles between the two organizations for each pair. The supplier generates UltraHonk proofs in the client process. Public files go into a new subfolder of `data/release-2.0/`. Keys, IDs and proofs change on every run. Compare amounts and assurances.

## Measurements on the acceptance test computer

The test ran on Windows x64 10.0.26300 with Node 24.22.2, one server process and a local SQLite database. Requests, submissions and verifications for the two organizations ran in pairs. The client generated the two proofs sequentially. Submission and verification times cover the initial HTTP calls through reading the response, excluding local proof generation and retries. Percentiles use the rank rounded up to the nearest integer.

| Measurement                                                        | Observations |      Median | 95th percentile |     Maximum |
| ------------------------------------------------------------------ | -----------: | ----------: | --------------: | ----------: |
| Submission                                                         |           20 |   724.59 ms |     1,313.13 ms | 1,342.33 ms |
| Requester verification                                             |           20 | 1,157.28 ms |     1,548.38 ms | 3,141.92 ms |
| Wait before uncached compilation, including validation and queuing |           24 |     2.50 ms |       994.85 ms | 1,025.57 ms |
| SQLite lock acquisition with `BEGIN IMMEDIATE`                     |          104 |     0.01 ms |         0.03 ms |     0.04 ms |

There were no observed locking errors. Peak resident server memory reached **222.66 MiB**. Database growth averaged **31,744 bytes per case** based on SQLite pages excluding the journal. Server CPU time averaged **1.6414 seconds per case**, including preparation and repeat reads but excluding startup, restoration and client-side generation. To estimate the CPU component, multiply the cost of one CPU hour by `1.6414 / 3600`. Add memory, idle time, storage, backups, network, operations and redundancy for your hosting configuration.

These small batches use a capacity of 10. Separate tests exercise **50 royalty lines** and **500 VAT documents**. Import capacity does not guarantee proof capacity. The numeric test checks an out-of-scope line of 10¹² cents, a result of 4,294,967,295 cents and rejection of one cent above that limit. The timings above cannot predict maximum batch performance or large-scale throughput.

### Interruptions and restoration

| Simulated incident           | Local time | Check performed                                                                   |
| ---------------------------- | ---------: | --------------------------------------------------------------------------------- |
| Forced stop after submission |  400.57 ms | Restarted and resubmitted two cases, recovering the same submission receipts      |
| Forced stop after debit      |  425.39 ms | Restarted and retrieved the same two verification receipts without a second debit |
| Hot backup                   |   24.23 ms | Copied SQLite with the WAL present, checked integrity and computed the hash       |
| Restore to a new directory   |  380.90 ms | Checked the hash, restarted and read both balances                                |

The full comparison after recovery found all 20 proofs and both receipts for each case. This comparison followed timing. Separate tests verify migration from the database at tag 1.0 (schema 3) and intermediate stages. Version 2.0 retains schema 7 from 1.9, module versions and proof formats. The [operations guide](EXPLOITATION.md) covers pre-migration copies and rollback.

## Privacy and compatibility checks

The acceptance test inspected API paths, JSON bodies from **321 HTTP exchanges** and **50 application log entries**. It found none of the 11 private markers or 15 prohibited field names. Access secrets are allowed only at designated authentication and invitation steps. Public contract, period and partner references remain visible. The browser test also checks requests actually sent from the respondent’s computer.

| Assurance examined                                                                                             | Related tests                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guided workflow, self-reported or signed responses as requested, free invitee, third-party sharing and privacy | [Browser](../../tests/organizations.spec.mjs), [royalty pilot](../../tests/funded-pilot.test.mjs), [VAT pilot](../../tests/funded-vat.test.mjs)                              |
| Isolation, concurrent use of the last credit, period changes and retries                                       | [Invitations](../../tests/server/invitations.test.mjs), [storage](../../tests/server/repository.test.mjs), [organizations](../../tests/server/routes/organizations.test.mjs) |
| Payment, fields sent to Stripe and notification handling                                                       | [Organization billing](../../tests/server/organization-billing.test.mjs), [subscriptions](../../tests/billing.test.mjs)                                                      |
| Signatures, signed empty batch, rounding, maximum capacities and numeric limits                                | [Royalties](../../tests/royalties-crypto.test.mjs), [VAT](../../tests/vat-crypto.test.mjs), [archived proofs](../../tests/release-evidence.test.mjs)                         |
| Migration of archives, trials, subscriptions, quotas, invitations and reservations                             | [Copy and restore](../../tests/database-copy.test.mjs), [migrations](../../tests/server/database.test.mjs)                                                                   |
| Portable verification on Windows x64                                                                           | [Distribution](../../tests/offline-distribution.test.mjs), [user guide](../OFFLINE.md)                                                                                       |

The two-organization scenario runs in demo mode. Payment tests use a simulated Stripe client and signed test notifications. No real card or transaction was used. These observations cover the tested flows. The deployment infrastructure still needs checks of hosting provider logs, backups and a payment workflow using the client’s prices.

## Extend the workflow and decide on the pilot

The [Passage test](../../tests/funded-passage.test.mjs) adds a rule only to the test server. A source signs a minute, two fictional coordinates and the request binding together. The private witness retains the exact point and device pseudonym. The same engine and credit ledger verify the result. The test also covers locations outside the area, times outside the window, an altered signature and reuse in another case.

Clients can use only VAT and Royalties. A real extension would require an audited circuit, guided import and a tailored report, among other things. For check-ins, the team would also need to qualify hardware, link the holder to the device, manage keys and review data collection. A single check-in cannot prove visit duration or quality of care.

**Confirm the following with the first client before commercial launch**

- Have a nontechnical manager and respondent complete the workflow on their own computers. Ask a third party to review the result, including on a second disconnected computer.
- Confirm contract scope, credit notes, rounding, empty batches, authorized source or permitted self-reporting and key renewal procedures.
- Confirm rates, credits, Stripe test prices and the full payment workflow.
- Agree on peak volumes, target response time, acceptable data loss and recovery time. Repeat the measurements at those volumes on the selected hosting platform.

These measurements cover a single server. After several reproducible paid pilots, reassess job queuing, idempotency, shared state and the transactional database before adding instances. A high availability commitment requires a failover test during verification that returns the same receipt, debits one credit and times restoration on separate infrastructure.
