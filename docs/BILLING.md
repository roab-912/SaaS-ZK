# Personal accounts, subscriptions and payments

## Requester-funded checks in 2.0

Sending a request reserves one credit in its period. The respondent keeps a free account and receives a submission receipt showing zero credits used. The first successful verification converts the reservation into a single debit for the requesting organization. Repeat attempts return the same receipt. Debits are internal ledger entries. They do not trigger a card payment for each file. See the [acceptance test evidence](recette-2.0/README.md) and [annual test plan terms](ABONNEMENTS-ORGANISATIONS.md).

A free account can respond to funded requests, view archives and verify proofs. Creating circuits, generating proofs and archiving in a personal workspace require an active individual subscription or a validated Stripe trial. Signing out clears the visible workspace and redirects to `/connexion`.

For company billing, see the [annual plan guide](ABONNEMENTS-ORGANISATIONS.md). The steps below cover individual subscriptions.

## Create both plans in Stripe

1. Select a test environment or sandbox in the Stripe Dashboard. Products, prices, keys and webhooks must all belong to the same environment.
2. Open **Product catalog** and select **Add product**.
3. Create **Clair Essentiel** with a flat **recurring** price in **EUR**, billed monthly. Choose the amount to charge after the trial. Specify whether the price includes tax.
4. Repeat for **Clair Pro** with its own monthly amount.
5. Copy each product’s **price** ID. It starts with `price_`. Avoid product IDs beginning with `prod_`.
6. Do not create a €0 price or add a trial period to the product. Clair passes the 30-day trial directly to Stripe Checkout.
7. Users manage subscriptions, plan changes, cards and renewal on Clair pages. No hosted customer portal is required.

See [Stripe products and prices](https://docs.stripe.com/products-prices/manage-prices).

Clair switches between Essentiel and Pro immediately without proration. Switching during a trial ends it and triggers billing at the new price. Users do not receive another trial. For a paid subscription, the billing cycle stays the same and the new price takes effect on the next invoice.

## Configure .env

Replace the placeholders with values from the same Stripe test environment.

```dotenv
PORT=3000
HOST=127.0.0.1
APP_URL=http://localhost:3000
BILLING_MODE=stripe
STRIPE_PUBLISHABLE_KEY=pk_test_REMPLACER
STRIPE_SECRET_KEY=sk_test_REMPLACER
STRIPE_PRICE_ESSENTIAL=price_REMPLACER_ESSENTIEL
STRIPE_PRICE_PRO=price_REMPLACER_PRO
STRIPE_WEBHOOK_SECRET=whsec_REMPLACER
ALLOW_LIVE_PAYMENTS=false
```

Find the test secret key under Stripe API keys. Enter it directly in `.env`. Never publish it in the repository or share it in a conversation. Set `STRIPE_PUBLISHABLE_KEY` to the matching `pk_test` key. The browser uses this public key to initialize Stripe Elements. Both keys must belong to the same environment and account. Without a public key the server starts, but the form displays an error and stays unavailable. Restart the server after editing `.env`.

If `STRIPE_PRICE_ESSENTIAL` is empty, the legacy `STRIPE_PRICE_ID` still works for Essentiel. The server reads both prices from the Stripe API and caches them for 60 seconds. Clair has no hardcoded fallback prices. Missing, archived or incompatible prices make the plan unavailable. Clair supports fixed recurring per-unit prices and excludes metered billing.

## Receive events locally

Install the [Stripe CLI](https://docs.stripe.com/cli) and run the following in a terminal.

```powershell
stripe login
stripe listen --forward-to http://localhost:3000/api/billing/webhook
```

Keep this terminal open. Copy the `whsec_...` secret printed by `stripe listen` into `STRIPE_WEBHOOK_SECRET`. This secret belongs to the CLI session and may differ from one created for a Dashboard endpoint.

Restart Clair with `demarrer.cmd` and reload the page. Stripe needs the local listener to reach localhost.

For a public HTTPS server, create a Stripe webhook endpoint at `https://votre-domaine/api/billing/webhook` (replace the hostname with your domain) and use its secret. Clair handles `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`.

## One trial with a payment method

Both plans offer a **30-day trial**, with **one trial in total per Clair account**. The trial starts when Checkout succeeds. Registration alone does not start it. Checkout requires a payment method even when the initial amount is zero.

After a signed webhook or synchronization, the server retrieves the current Stripe state. A return URL alone grants no entitlements. A Stripe trial without a recognized payment method grants no access. The trial ends at `trial_end` even if another item has a later date.

SQLite records the first observed trial and Clair checks the Stripe subscription history again. Cancelling, changing plans or resubscribing on the same account never resets eligibility. Before creating a new payment, Clair expires any older open Checkout session that still offers a used trial.

After 30 days, Stripe automatically charges the selected price unless the user cancels. If there is no payment method at the deadline, Stripe cancels the trial subscription. If a subscription expires, pauses or goes unpaid, Clair blocks new circuits and proof generation. Archives and verification remain available. Users can update their card and confirm a pending payment on Clair’s management page.

Legacy local trials no longer grant access. The migration retains the historical column, but access checks ignore it. The old `/api/billing/demo` route has been removed.

See [trials in Stripe Checkout](https://docs.stripe.com/payments/checkout/free-trials).

## Test the flow

1. Create a Clair account. The subscription should remain inactive and circuit creation should be blocked.
2. Click your initial at the top right and open **Mon abonnement**. Check prices and billing intervals against Stripe.
3. Choose a plan and complete Checkout with test card **4242 4242 4242 4242**, a future expiry date and a three-digit CVC.
4. Check the terminal for the webhook and confirm that the trial is active. **Actualiser le statut** also refreshes the Stripe state.
5. In **Gérer mon abonnement**, change plans. Review the amount before confirming. During a trial, the change ends the trial immediately. Confirm payment if the bank requires it. Check the updated quotas. Cancel and resume renewal, then test changing the card. Once cancellation takes effect, a second trial must remain unavailable.
6. To simulate trial expiry, use Stripe test tools or end this test subscription’s trial in Stripe. Check the events. Leave the dates in the Clair database unchanged when testing actual billing behavior.

Production transactions are unnecessary. Use only test keys and cards as described in [Stripe’s testing guide](https://docs.stripe.com/testing).

## Embedded payment pages

All links stay on the same Clair origin.

- `/abonnement/paiement?offre=essential` or `pro` handles subscriptions, trials and the secure form.
- `/abonnement/gestion` shows subscription status, masked card details and a plan change summary. Users can cancel or resume renewal here.
- `/abonnement/moyen-de-paiement` replaces the card via a Checkout setup session.
- `/abonnement/retour` handles returns from bank authentication when required, then refreshes server status.

Stripe server SDK 18 with the Basil API uses Checkout in `ui_mode=custom` with `CheckoutElementsProvider`. It no longer issues hosted Checkout links or Customer Portal sessions. Users enter payment details in Stripe iframes. Clair never receives card numbers or CVCs. Bank authentication may open a bank window or screen.

The browser shows the actual amount due from Checkout and the recurring price. For plan changes, the server prepares an account-specific Stripe preview without proration, valid for five minutes. Confirmation rechecks the amounts, price and subscription. A price change requires a new summary. Switching during a trial sends `trial_end=now`. Entitlements tied to an invoice requiring payment remain blocked until Stripe confirms it. Downgrades preserve archives.

Payments and changes are idempotent and serialized per account. Clair reuses a stored Checkout session only if it matches the current account, price and trial eligibility. The server verifies ownership of the customer, subscription, session and payment method before any update. Only the authenticated account receives session and confirmation secrets, with `Cache-Control: no-store`.

Stripe cannot run in a cross-origin isolated document. Pages under `/abonnement/` therefore use COOP `same-origin-allow-popups` without COEP and a CSP allowing only the required Stripe domains. The ZK workspace keeps COOP `same-origin` and COEP `require-corp` and disallows Stripe scripts in production. Moving between these documents triggers full navigation on the same origin. Stripe.js loads only when a payment form opens. This arrangement preserves ZK workers and keeps Stripe off pages containing private witnesses.

See [embedded Checkout](https://docs.stripe.com/payments/accept-a-payment?payment-ui=checkout&ui=embedded-page), [Stripe security and isolation](https://docs.stripe.com/security/guide) and [payment method domains](https://docs.stripe.com/payments/payment-methods/pmd-registration).

## Apple Pay and Google Pay

Clair embeds card entry using Stripe Payment Element. Express Checkout Element offers Apple Pay and Google Pay when available. Enable the desired payment methods and register the HTTPS domain in Stripe’s payment method domain settings, first in test mode and then in production. Availability depends on the browser, device, configured wallet and Stripe rules. The buttons may be absent on localhost or in automated browsers.

See [Stripe Checkout](https://stripe.com/payments/checkout), [Apple Pay](https://docs.stripe.com/apple-pay) and [Google Pay](https://docs.stripe.com/google-pay).

## Limits and administration

| Plan      | Saved circuits | Archived proofs | Completed generations per month |
| --------- | -------------: | --------------: | ------------------------------: |
| Essentiel |             10 |             100 |                             100 |
| Pro       |            100 |           1,000 |                           1,000 |

The central catalog is `server/plans.mjs`. Each distinct circuit version uses a slot. Generations follow the UTC calendar month independently of the billing cycle. Successful local computation confirms a ten-minute reservation. Failures release it, although a lost connection may leave it in place until expiry. Deleting an archive frees a slot without refunding a completed generation. Downgrades keep existing archives but block additions beyond the limit.

These limits govern the SaaS workflow. A server counter cannot block independent local ZK software. Generation confirmations send no private data.

To become an administrator, copy the account ID from **Mon abonnement**, add it to `ADMIN_USER_IDS` and restart the server. The dashboard aggregates users, active subscriptions, validated trials, circuits and proofs. These figures do not represent collected revenue.

## Production

Production requires HTTPS, `BILLING_MODE=stripe` and matching production secrets, prices and webhooks. `ALLOW_LIVE_PAYMENTS=true` explicitly enables real payments. Leave it `false` throughout testing. Use persistent SQLite storage and backups. Password recovery and email verification still need to be integrated before a commercial launch that requires them.
