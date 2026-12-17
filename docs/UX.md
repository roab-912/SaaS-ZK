# User workflows

The home page offers three actions. **Demander un contrôle** opens the sponsor’s workspace. **Répondre à une demande** opens incoming cases. **Vérifier un fichier** remains accessible without an account. VAT and Royalties shortcuts preselect the check. **+ Tous les circuits** groups other templates, circuit creation and advanced settings. See the [comparative acceptance test](PARCOURS-1.7.md).

- Offer a ready-to-use template before the custom editor.
- Show the current step and one clear primary action. Future steps must not bypass checks.
- Prefer files to JSON or JWK fields. Keep engine settings and fingerprints in advanced options.
- Explain what stays private, what becomes public and who signs. Someone using an attestation does not need the issuer’s private key.
- Before signing or generating a proof, summarize the company, dates, invoice count and amount.
- Explain the cause of an error and what to do next. Reject invalid XML without silently correcting it.
- Distinguish proof validity, true or false results and source approval.
- Display dates as DD/MM/YYYY and support keyboard and mobile use.

The personal VAT workflow starts at **Prouver la TVA collectée**. The user imports XML, asks an authorized person to sign and continues to proof generation without needing an intermediate file. Users can also import a signed batch from a source. Downloading this private batch supports archiving or delivery to the company. Only the proof file goes to the verifier.

The guide links directly to templates and verification and includes a glossary. Subscription and sign-in pages retain their entry points and conditions. Server-side entitlements and quotas still apply to generation.

## Interface consistency

- Main pages have URLs that survive reloads and appear in browser history. Drafts and private data remain in memory. Reloading the editor or generation page returns users to their circuits.
- If the workspace, registry or prices fail to load, display **Réessayer** (retry). Avoid showing an empty list or an endless loading indicator.
- Show the active plan first on the subscription page. Keep offline information and technical settings in expandable sections.
- Keep labels, help and tables legible on mobile. Only wide tables scroll horizontally. Page titles, keyboard focus and active states support navigation.
- Display the name of a loaded proof. Distinguish private and public attestations from self-reported data and withhold validity claims until verification.
