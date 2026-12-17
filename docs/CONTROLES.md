# Check request contract · 1.7.0

The [catalog](../shared/control-catalog.mjs) identifies rules by ID and version. The funded VAT and Royalties modules are both at version 2. Creation, invitation, calculation and verification use this definition. Older requests retain their context. The [standalone VAT check](TVA.md) retains its historical programs.

## Shared context

Strictly validate the request against the common schema and the parameters for the module version. Compute SHA-256 over the UTF-8 bytes of the canonical JSON array `["clair-control-context/1", contexte]`, where `contexte` is the context object. The shared serializer recursively sorts object keys, preserves array order and produces compact JSON. Calendar dates use YYYY-MM-DD. The result is a lowercase hexadecimal string of 64 characters. The [fixed test vector](../tests/shared/control-catalog.test.mjs) provides a reference for independent implementations. This fingerprint has a separate domain from the historical circuit fingerprint and the private batch commitment.

The commitment covers the public request ID, revision, both companies, period, deadline, module and version, source policy and business parameters. For royalties, include the contract, contract version, seller’s product reference, rate in basis points and currency. The pilot uses net sales before tax less eligible credit notes, rounding once for the period. Confirm the handling of negative balances and product-to-contract matching with the first client.

For self-reported data, the result identifies the partner as the declarant. For signed data, the request freezes the issuer, key fingerprint, owner and any independence requirement. Verification checks those expectations against a trusted source configured by the parties. Context matching must use expectations retained by the requester or provided separately to the third party. A hash computed from the received file alone cannot establish a case match or data accuracy.

## Case lifecycle

| Permitted event                                                               | New state             | Plan credit |
| ----------------------------------------------------------------------------- | --------------------- | ----------- |
| Draft created                                                                 | Draft                 | Available   |
| Manager sends request                                                         | Invited               | Reserved    |
| Recipient accepts                                                             | In progress           | Reserved    |
| Invitee submits an admissible response                                        | Awaiting verification | Reserved    |
| First successful verification requested by the manager                        | Verified              | Used        |
| Invitation declined, request cancelled or deadline passed before verification | Closed with reason    | Released    |

The [transition model](../shared/control-lifecycle.mjs) defines the target state of a credit. Sending reserves a credit on the original quote and creates the invitation in the same transaction that freezes the context. Acceptance, decline, cancellation and expiry update the credit idempotently. The authenticated recipient is linked to the case and selects the relevant company if they belong to multiple workspaces. The [royalty pilot](PILOTE-REDEVANCES.md) links submission, both receipts and the debit at first successful verification. [Funded VAT](PARCOURS-1.7.md) follows the same cycle and requires a signed closing statement. Import, local calculation, repeat reviews and public verification remain free.

For both checks, the report records the cryptographic calculation, provenance (self-report or signature with dated approval) and match against the expected context separately. Free verification can report the match as unassessed.

## Current and planned data for subsequent releases

| Entity                                       | Identity and relationships to preserve                                                 |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| Organization, membership and partner company | Owning organization, user and permissions, partner company independent of its contacts |
| Request and revision                         | Opaque ID, revision, frozen context, fingerprint and state                             |
| Invitation                                   | Request, recipient account, secret hash, deadline, status and revocation               |
| Reservation                                  | Funded request, organization and original billing period, single state                 |
| Submission, verification and decision        | Batch revision, public envelope, two separate receipts, observed verdicts and history  |

## Compatibility and backup

Version 1.7 uses the pilot database from migration 6 without a new migration. The supported formats include generic `clair-proof/1` and `/2` (public values), `/3` (public attestations), `/4` (private attestations) and the VAT family. Rerun envelope and attestation tests under `tests/shared/` and VAT verification, including examples generated by `scripts/vat-demo-fixtures.mjs`.

Before migrating an installation, use the SQLite backup API to create a consistent copy of its database, including committed transactions in the WAL. Open the copy read-only and check that `PRAGMA integrity_check` returns `ok`. Keep this copy outside Git with the same protections as the original database. Repeat the procedure on the affected instance before the next schema change.
