# Organization workspaces · 1.8.0

Administrators have access to **Forfait annuel et factures**. The [organization billing guide](ABONNEMENTS-ORGANISATIONS.md) explains how to configure Stripe test prices and verify the transition. Managers retain access to balances and checks. Invitees keep their free accounts.

## Access and pilot configuration

Any signed-in user can create an organization workspace and becomes its administrator. They can invite only existing Clair accounts as members and assign the administrator or manager role. Each workspace must retain at least one administrator. Managers prepare requests and view checks in their workspace. They cannot change roles, activate quotes or manage sources.

The Clair operator provisions a quote for an existing organization. The same deployment stores the capacity, distinct partner companies, modules, quote number and dates. The organization administrator confirms activation. Replaying an identical quote creates no duplicates. A different quote cannot reuse the same reference. Periods for one organization cannot overlap.

Partner company IDs are specific to each organization. The same external ID can refer to a different counterparty in another workspace. Server reads always start from the organization ID and deny case access to nonmembers. Administrators can approve an existing trusted source for their organization. Rotating its key removes local approval of the previous key. The organization must approve the new key.

[Both funded workflows](PARCOURS-1.7.md) use the same receipt and reservation rules. The accepted case lists the email address of the manager who sent the request as a help contact. The public proof omits it.

## Pilot data

The schema adds organizations, members, quotes, sources, partner references, drafts and state events. Personal subscriptions and quotas continue to use existing tables. Drafts remain editable and reserve no credits. At sending time, Clair displays the sponsor, recipient, period, deadline and public fields. A transaction freezes the revision, reserves capacity on the quote and creates the invitation link. A request sent before the pilot ends remains valid until its own deadline, even if the quote period ends earlier. The reservation stays on the original quote. New requests cannot be sent once entitlements expire. Only the first successful verification of the response uses the credit. Import, local calculation and repeat verifications never affect personal proof generation quotas.

The link contains an opaque public ID and a random secret in the URL fragment. The server stores only the secret’s hash. The link expires at the deadline. The signed-in account must match the invited address. Clair links an existing account to the case when sending the request and a free account created from the invitation when the invitee accepts. Recipients representing several organizations choose which one responds. Managers can manually renew a link, revoking the old one. Automatic email delivery is planned for later. The manager copies the link and sends it to the specified address.

Membership, source approval and request lifecycle events record the actor and target. The log excludes invitation secrets, case parameters and email addresses.

## Migration and backups

Migration 7 adds billing accounts, annual cycles and the financial agreement ledger. A tier change preserves the period ID. A renewal opens a new period. After the first switch to an annual plan, the pilot covers only requests already sent.

Migrations 4 through 6 are additive and idempotent. Migration 6 adds a verification deadline, a link to the previous request and tables for submissions and human review in the [royalty pilot](PILOTE-REDEVANCES.md). Migration 5 adds request context, frozen revisions and invitations without changing existing account, session, circuit, proof or personal reservation records. Foreign keys associate members, partners and recipients with the correct workspaces. Before each migration of a live database, make a consistent backup outside the repository and verify that it restores successfully.

## Release validation

Tests cover legacy account recovery, organization isolation, unchanged personal accounts, concurrent attempts to use the last check, roles, key revocation, rollback, draft editing, simultaneous sends, hashed secrets, invited addresses, link revocation and expiry, resuming after signing back in and the free account browser workflow. Neither a direct URL to another organization’s workspace nor an invalid link exposes a case.
