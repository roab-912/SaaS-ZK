# Requester-funded royalty pilot · 1.6.0

## Set up both workspaces on the same installation

1. Create a manager account for each client. In **Espaces organisation**, create one organization per sponsor. Give its ID to the Clair operator.
2. The operator sets up a separate quote for each workspace with four checks, three partners and the Royalties module. The quote must cover both the review period and the date the request is sent. The client’s administrator activates the quote.
3. For the signed workflow, approve the demo public key in the Clair registry, then approve the source in the organization. Use a dedicated test key. The manufacturer or its software keeps the private key. The signature attests to the batch’s origin. The source remains responsible for including all sales.
4. Draft a request with the invited contact, contract, seller’s product reference, rate and period. Review the summary and confirm sending. Manually send the link to the invited email address.
5. The manufacturer accepts with a free account and follows the [document guide](REDEVANCES.md). They can correct the batch and recalculate before submission. Local verification runs before the preview. **Transmettre ma réponse** sends only the public proof and case reference. Line items, the blinding value and the private key stay local.
6. In **Mes demandes**, filter by partner or select **À vérifier**. The manager selects **Vérifier le résultat · 1 contrôle**. Review the report, request clarification or accept the amount. For signed data, match the company ID to the partner named in the contract. To share the result, download only the public proof. The recipient opens it in **Vérifier une preuve** without an account.

## Acceptance test cases

| Workspace | Contract and product | Net sales | Rate | Amount | Source                  |
| --------- | -------------------- | --------: | ---: | -----: | ----------------------- |
| A         | A-1, SKU-A           |   €10,000 |   3% |   €300 | Signed by a test source |
| B         | B-1, SKU-C           |   €10,000 |   2% |   €200 | Self-reported           |

Use €12,000 in sales and €2,000 in credit notes for the selected product. Include another product that the calculation excludes. Repeat A in a fresh test workspace with self-reported data. Expect “Calcul vérifié sur les données déclarées” (calculation verified on self-reported data). A request requiring a signature rejects a self-reported batch. Replacing or revoking a key requires a new trust check. A failed signature never falls back to self-reporting.

| Stage in each workspace                                         | Available | Reserved | Used |
| --------------------------------------------------------------- | --------: | -------: | ---: |
| Draft                                                           |         4 |        0 |    0 |
| Sending, calculation and submission                             |         3 |        1 |    0 |
| First successful verification                                   |         3 |        0 |    1 |
| Review, clarification, decision and free verification           |         3 |        0 |    1 |
| Cancellation or expiry after submission but before verification |         4 |        0 |    0 |

## Deadlines, history and recovery

Partners can submit until the end of the due date in UTC. The submission receipt starts a 30-day verification window on the original quote, measured from the receipt timestamp. Confirm this pilot deadline with the client. The server verifies the proof against a circuit recompiled by Clair and checks the public data, agreed source and frozen context. It repeats these checks during paid verification. After computation, a SQLite transaction rechecks permissions, state, approved key and deadline, then records the debit and report together.

After a connection failure, resubmit the same proof or request verification of the same case again. The server returns the existing receipt. A later revocation preserves the historical finding. Free verification consults the current registry. The submission receipt confirms delivery, the verification receipt records credit use and the manager’s decision remains separate.

To correct the batch, period or contract after submission, select **Préparer une nouvelle demande liée**. The draft links back to the original case and requires confirmation before sending. If the previous case still awaits verification, cancel it to release the reservation. Previously verified amounts remain on file.

## Operations and measurement

Back up the database and test restoration before deployment. SQLite migration 6 adds `verify_until` and `previous_request` to `control_requests` and creates `control_deliveries` and `control_reviews`. Personal proofs remain separate. The verification queue runs one operation at a time per instance and allows up to six running or queued operations in total. Retry if the queue is full.

Run `npm test -- tests/funded-pilot.test.mjs`, then `npm run build` and `npm run test:e2e:built -- tests/organizations.spec.mjs`. The isolated Chromium workflow took 14 seconds on the Windows acceptance test machine. Local in-memory measurements from provisioning to link creation through the data repository took 2.8 ms for A and 0.7 ms for B. These timings exclude human effort and connection to a client data source.

For the commercial pilot, test a proposed price of €2,000 per quarter before tax for an already compatible source and one to three licensees. For each client, record the start and first result dates, Clair setup time in minutes, manager time, manufacturer preparation time, retries and agreement on the 30-day deadline. This version applies no automatic pricing and initiates no card payment.
