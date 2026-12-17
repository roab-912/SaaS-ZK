# Demonstrate Clair 2.0 from start to finish

[Watch all 23 steps in the video](../videos/2026-12-14/clair-2.0.mp4?raw=true) · [Back to the repository README](../README.md)

Use two browser windows. Atelier Clair pays for the check and the partner responds for free. To demonstrate public verification, open a different browser later without signing in.

The app is in French. Labels from the interface appear in **bold** so you can match them to the screen.

## Start a session

With [Node.js 24.22.2](../.node-version) and npm installed, open a terminal at the project root. Run `npm ci` once, then choose **one** of the following commands.

| Goal                                                         | Command                                                                                       |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Demonstrate all checks without a subscription or Stripe keys | `npm run demo:clair`                                                                          |
| Include plans and test billing                               | `npm run demo:clair -- --stripe` after [setting up Stripe](#demonstrate-stripe-subscriptions) |

In PowerShell, use `npm.cmd` if your system blocks `npm.ps1`. Wait for **Clair · démonstration isolée** and keep the terminal open. It displays the temporary password for both accounts and the path to this run’s `data/demo-clair/session-…` folder.

1. In a regular window, open [Clair](http://localhost:3003), click **Connexion** and sign in as `gestion@example.test`.
2. In a private window, open the same address and sign in as `partenaire@example.test`. Two tabs in the same window would share a login.
3. Keep the session folder handy. Use fictional data only. The first calculation may need internet access to download public cryptographic parameters.

Each run creates an in-memory database, a temporary signing key, an approved source called **Facturation Atelier** and four checks for three partners. The project’s usual database stays intact. The video starts with both accounts signed in.

## Find your way around

- Choose a check on the overview page (**Vue d’ensemble**). **Espaces organisation** lists your organizations’ outgoing requests and plans. **Demandes reçues** lists cases awaiting your response.
- You can verify a proof (**Vérifier une preuve**) without signing in. Open **Plus** for archived proofs, circuits, sources and help.
- Once signed in, click your initial at the top right to open your personal workspace (**Espace personnel**), manage your subscription (**Mon abonnement**) or sign out. Use the appearance button to switch between light and dark themes.
- On a phone, open the menu at the top left. Tap **Plus** to reveal the additional tools.

## 1. Request a royalty check

In the requester’s window, select sales royalties (**Redevances sur ventes**) on the overview page. Make sure **Atelier Clair** is the active organization.

| Field                          | Demo value                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------- |
| Partner company                | `FR00000000000`                                                                         |
| Invited contact’s email        | `partenaire@example.test`                                                               |
| Period                         | September 1–30, 2026 (`01/09/2026` to `30/09/2026`)                                     |
| Response deadline              | Keep the suggested date                                                                 |
| Contract reference and version | `C-1` and `1`                                                                           |
| Product reference              | `SKU-A`                                                                                 |
| Royalty rate (%)               | `3`                                                                                     |
| Accepted source of data        | Self-reported data with supporting documents (**Déclaration et pièces justificatives**) |

1. Click **Enregistrer le brouillon** to save the draft. Saving a draft leaves all four credits available.
2. In **Mes demandes**, open **Vérifier les informations avant l’envoi**. Review the summary and click **Envoyer la demande de contrôle** to send the request.
3. Click **Copier le lien** and paste the link into the private window’s address bar. You share the invitation manually. The video hides the link.

The balance now shows **3 available · 1 reserved · 0 used**.

## 2. Respond for free

In the partner’s window, enter `FR00000000000` as the company name. Click **Accepter et ouvrir mon dossier** to accept and open the case. The banner confirms that Atelier Clair covers the cost.

1. Under **Reprendre avec un lot préparé**, select `redevances.clair` from this session’s folder.
2. Click **Calculer ma réponse** to calculate the response. Wait for **Votre réponse est prête**.
3. Review the public information and check whether the data is self-reported or signed. The expected amount is **€300.00**. Click **Transmettre ma réponse** to submit and wait for **Réponse transmise**.

To check the amount, subtract the €2,000 credit note from €12,000 in sales of product A. Exclude the €5,000 in sales of product B. A 3% royalty on €10,000 comes to €300. Knowing the rate and the result lets someone infer net sales within rounding limits.

## 3. Verify and accept the amount

Return to the requester’s window. Open **Espaces organisation** or refresh the page. In **Mes demandes**, filter for cases awaiting verification (**À vérifier**) and click **Vérifier le résultat · 1 contrôle**.

Check the period, partner and product reference. Look for **Calcul vérifié sur les données déclarées**, which confirms the calculation on self-reported data. The first successful verification uses one credit. The balance becomes **3 available · 0 reserved · 1 used**. Click **Accepter le montant** to record your decision. Accepting the amount costs no additional credit.

## 4. Demonstrate public verification

1. Open the sharing preview (**Aperçu avant partage**) in the verified case. Download the request reference and public proof. Leave the partner’s private files on their device.
2. In another browser, open [Verify a proof](http://localhost:3003/?view=verify) without signing in. Click **Parcourir les fichiers** and select the **public proof you downloaded**.
3. Click **Ajouter la référence (facultatif)** and select the reference from the requester. For a real check, obtain this reference separately through a trusted channel.
4. Click **Vérifier la preuve**. Confirm that the proof is valid and matches the expected request. Without the reference, Clair leaves the match unassessed.

The third party can see public amounts and identifiers. They need no subscription and verification uses no credits.

## 5. Repeat the process with signed data

Return to the requester’s overview (**Vue d’ensemble**) and create a new request. Use the same partner, email address and period. Copy the new link after sending the request.

| Check                                   | Settings                                                                                                                    | Batch to open as the partner | Result                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------- |
| VAT charged on sales (**TVA facturée**) | Set **Facturation Atelier** as the expected source                                                                          | `tva-signee.clair`           | €21.38 in sales VAT less €2.28 on the credit note gives **€19.10**. |
| Sales royalties (optional alternative)  | Use the same contract, product and rate. Select **Données signées par une source approuvée**, then **Facturation Atelier**. | `redevances-signees.clair`   | **€300.00** backed by a source signature.                           |

The partner opens the new link, accepts the case, loads the batch, calculates the response and submits it. The requester verifies the result and its source. After the two checks in the video, the balance is **2 available · 0 reserved · 2 used**. Verifying the optional alternative uses a third credit.

The two XML files in the folder let you inspect the fictional VAT documents. The generator never exports its private key. The signature links the batch to the registered source, which remains responsible for completeness. To demonstrate manual signing and revocation, use the [dedicated VAT demo](demo-tva/DEMONSTRATION.md).

## Demonstrate Stripe subscriptions

This section is optional. Show billing after the checks to avoid replacing the pilot with a plan limited to one module during the demo.

### Set up the computer once

If the computer is already configured, run `npm run stripe:demo`. Expect **3 sur 3** and **Configuration locale prête**. You can then start the demo with `--stripe`.

For a new installation, follow these steps.

1. Install the [Stripe CLI](https://docs.stripe.com/stripe-cli/use-cli). On Windows, check `stripe.exe --version`.
2. If `.env` is missing, copy [the template](../.env.example). Configure the [monthly test prices and keys](BILLING.md) for the same environment. Set `BILLING_MODE=stripe`, `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ESSENTIAL`, `STRIPE_PRICE_PRO` and `STRIPE_WEBHOOK_SECRET`. To get the test secret, connect the CLI to the same environment and run `stripe.exe listen --print-secret`. Keep `ALLOW_LIVE_PAYMENTS=false`. Never share the file or its secrets.
3. Leave `STRIPE_ORGANIZATION_PLANS=[]` in place to install the demo plans. Run `npm run stripe:demo` to inspect existing demo prices without changing anything.
4. Run `npm run stripe:demo -- --apply` to create missing annual prices and a fictional 20% tax rate in Stripe test mode. The command writes the IDs to the local file and refuses to overwrite custom plans. Subsequent runs reuse compatible demo prices.
5. Run `npm run demo:clair -- --stripe`. The local server starts its own Stripe CLI listener and keeps its signing secret in memory. You don’t need a second listener on port 3003.

These prices and the 20% tax rate are for demonstration only. They exclude any setup fees.

| Test plan         | Active partners | Checks per year | Annual price before tax | Annual price with simulated tax |
| ----------------- | --------------: | --------------: | ----------------------: | ------------------------------: |
| VAT               |               5 |              20 |                  €2,400 |                          €2,880 |
| Royalties         |              10 |              40 |                  €4,800 |                          €5,760 |
| VAT and royalties |              25 |             120 |                  €7,200 |                          €8,640 |

### Show the invoice and test payment

1. Sign in as `gestion@example.test`. Open **Espaces organisation → Forfait annuel et factures**. Save **Atelier Clair**, `compta@example.test`, **1 rue du Test**, **75000 Paris**, **FR**. Leave the VAT number blank.
2. Click **Voir le tarif · TVA et redevances**. Check that the quote includes both modules, 25 partners, 120 checks and a total of **€8,640**, including **€1,440** in tax. You must review the quote again after five minutes. The video ends here.
3. To continue the simulation, click **Confirmer et ouvrir Stripe test**. Confirm that you’re in test mode. Use only a [Stripe test card](https://docs.stripe.com/testing) such as `4242 4242 4242 4242`, with a future expiry date and a fictional three-digit CVC. Never enter real payment details.
4. On return, click **Actualiser le statut** if necessary. Check the invoice and active plan. A paid test invoice moves the organization from the pilot to the selected plan. To show individual plans, open **Mon abonnement** in a separate demo account. These plans are independent of requester-funded checks.

To change plans or pause renewal, see the [organization billing guide](ABONNEMENTS-ORGANISATIONS.md).

## Finish or start over

- **Ctrl+C** stops the server and its listener. The in-memory database disappears. Fictional batches remain in the session folder and test objects remain in Stripe. If you simulated a subscription, manage it before closing the session or through the Stripe test dashboard.
- To repeat the demo, rerun the command and use the new password, links and batches. Each session has a different key.
- If the invitation won’t open, check the account email in the private window and port **3003**. If Clair rejects a signed batch, check its filename, period and session folder.
- Next, try [offline verification](OFFLINE.md) or the [acceptance test with two organizations](recette-2.0/README.md).
