# Annual organization subscriptions · 1.8.0

## Administrator workflow

1. In **Espaces organisation**, select the correct company and open **Forfait annuel et factures**. Only administrators of that organization have access to billing. Managers can see balances and requests.
2. Save fictional billing details. Stripe stores the legal name, address, billing contact and optional EU VAT number on the customer record for the legal entity. Contact support to correct an existing tax ID.
3. Choose a tier. Review the active partner limit, annual checks, modules, annual price, currency, taxes, total due and renewal terms. The summary expires after five minutes. Any change detected at confirmation requires another review.
4. Confirm to open the Stripe-hosted payment page **in test mode**. When you return, Clair selects the relevant organization and retrieves its subscription again. If confirmation takes time, click **Actualiser le statut** or resume the current session. The return link alone never grants access.
5. The same panel shows the last twelve invoices and lets you stop renewal at the end of the term or resume it. A tier change requires fresh consent to the prorated amount. A pending upgrade grants no additional credits until payment.

## Test configuration

`STRIPE_ORGANIZATION_PLANS` defaults to `[]`. Quotes and free accounts remain available. Organization plans require `BILLING_MODE=stripe`, [Clair’s Stripe test configuration](BILLING.md) and a distinct annual price for each tier. These plans reject live keys even when production explicitly allows individual payments.

In the same Stripe test environment, create recurring prices at a fixed amount per unit, billed once a year. Set the variable to a single line of JSON. This example uses the **proposed Royalties pilot pricing**. Adapt it after validating the quote and taxes.

```dotenv
STRIPE_ORGANIZATION_PLANS=[{"name":"Redevances","price":"price_A_REMPLACER","taxRate":"txr_A_REMPLACER","seats":10,"units":40,"modules":["royalties"]}]
```

| Field              | Effect                                                                                                                                               |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name` and `price` | Display name and unique Stripe test price ID. The server reads the amount and currency from Stripe.                                                  |
| `taxRate`          | Stripe test tax rate ID for the line. Set it explicitly to `null` to test without an added rate. Clair does not determine a company’s tax treatment. |
| `seats`            | Number of distinct active partner companies during the period. Use the same stable reference, such as a SIREN, for multiple contacts at one company. |
| `units`            | Verified checks included per annual period.                                                                                                          |
| `modules`          | One or both of `royalties` and `vat`.                                                                                                                |

Add one object per tier. Changing subscribed limits requires a new agreement. The proposed annual price of €4,800, setup fee of €1,500 and pilot fee of €2,000, all before tax, remain commercial assumptions. The software applies only the configured recurring price and tax rate. A separate quote covers setup and any credit for the pilot fee.

## Entitlements and usage

- The first active subscription with a paid invoice takes over from the pilot on its effective date. Nonpayment or cancellation does not automatically restore the pilot. Previously funded requests retain their original period, deadline and verification window.
- The server checks entitlements when a request is sent. A subscribed organization can therefore request a check for a past quarter. Each request reserves one credit and, for a new partner reference, one seat. Cancellation or expiry before verification releases the reservation. Only the first successful verification uses a credit.
- Midyear changes preserve reservations and usage. If a downgrade brings the limit below existing usage, availability stays at zero. A paid renewal creates a new period. The start is inclusive and the end exclusive, to the millisecond.
- Invitees pay nothing. Personal account credits, invoices and Stripe IDs remain separate. Clair keeps proofs, originals, signing keys, invitations, contract references and respondent email addresses out of Stripe.

## Synchronization and recovery

Send signed events to `/api/billing/webhook`. For local development, use the secret from the test listener.

```powershell
stripe listen --forward-to http://localhost:3000/api/billing/webhook
```

Clair handles `checkout.session.completed`, `checkout.session.expired`, `invoice.paid`, `invoice.payment_failed` and `customer.subscription.{created,updated,deleted,pending_update_applied,pending_update_expired}`. The server verifies the signature on the raw body and retrieves the customer’s subscriptions again. Delivery order and duplicates never determine the balance. A per-organization SQLite lock serializes writes. If the response is interrupted, resume confirmation with the same idempotency key. If the outcome remains uncertain after 23 hours, check the session with support before retrying.

SQLite schema 7 retains all historical tables. `organization_billing` keeps customer records and synchronization state separate. `organization_agreements` records who accepted the terms, when and under what conditions. `organization_cycles` maps each subscription and start date to exactly one period in the existing ledger. Back up the database before migration and test the restore.

See Stripe’s guides to [Checkout](https://docs.stripe.com/api/checkout/sessions/create), [invoice previews](https://docs.stripe.com/api/invoices/create_preview), [tier changes with pending payment](https://docs.stripe.com/billing/subscriptions/pending-updates) and [event ordering](https://docs.stripe.com/webhooks#event-ordering).

## Acceptance testing

The reproducible tests use SQLite, fictional data, SDK-generated webhook signatures and simulated Stripe responses.

```powershell
npm test -- tests/server/organization-billing.test.mjs tests/src/features/billing/OrganizationBilling.test.jsx
npm run build
npm run test:e2e:built -- tests/organizations.spec.mjs
```

For a test with an annual Stripe test price configured, invite a partner during the pilot, open two administrator sessions and confirm only one offer. Check that Clair reuses the session, returns to the right workspace and creates one invoice and one period. Then submit the response to the original request. Verify that the debit applies to the pilot and leaves the annual balance intact. Replay the events and test a tier change, a declined payment, a downgrade and a renewal. Check that personal entitlements and those of a second workspace stay unchanged. An invoice preview alone cannot validate the payment flow.
