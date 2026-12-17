# Interface and accessibility

These improvements cover the prototype’s desktop and mobile workflows.

- **Appearance.** Choose **Appareil** (system), **Clair** (light) or **Sombre** (dark) in the header. The setting tracks changes in the system and other tabs. Only `clair.theme` persists in local storage. If storage is blocked, the setting works for the session.
- **Local search.** Search templates, saved circuits, archived proofs and available sources. Search ignores accents and case, requires all words and accepts fingerprints. It neither sends terms to the server nor saves them.
- **Keyboard.** Use **Aller au contenu principal** to skip to the main content. The mobile menu keeps focus inside it and closes with Escape, returning focus to the opening button. Animations respect reduced motion preferences.
- **Sign-in.** Show or hide the password without submitting the form. Switching workflows clears the field.
- **Copying.** Copy full fingerprints, public keys and the account ID. The interface announces success or explains how to copy manually if clipboard access is denied. There is no private key copy button.
- **Sensitive actions.** Confirm before deleting a circuit or proof or revoking or replacing a source key. Cancel receives initial keyboard focus. Errors leave the confirmation open.
- **Progress.** During ZK computation the bar follows stages reported by the engine. Between stages it advances with the label **Progression estimée** (estimated progress). UBL import displays the actual number of documents checked.
- **Printing.** After verification, **Imprimer le rapport public** prints the status, result, rule, fingerprint, public values and provenance. The report excludes raw cryptographic files, raw attestations, private fields and private keys. Printing any other page produces only instructions for opening a report.
- **Guide.** The expandable FAQ includes an explicit editorial revision date. Registry lookup and verification dates reflect when each operation runs. They do not indicate when the underlying data changed.

The printed report makes the result easier to read. Cryptographic verification still depends on the `.clair` file, expected circuit and selected trust registry. A valid proof can carry a false result.

Lower-priority features such as UTM tracking, a floating contact button, a back-to-top button and an additional fixed header remain out of scope. These changes add no advertising trackers or third-party services. The trackers actually deployed will determine whether a consent banner is needed.

The **Espace personnel** page (`/espace-personnel`) summarizes the signed-in account, subscription and counters provided by the session. Signed-in users can reach it from the top of the menu, breadcrumbs or **Mon compte**. Visitors can sign in, create an account or verify a proof for free. The server enforces entitlements and the page leaves subscriptions unchanged.

The FAQ has its own page at `/faq`, accessible through the **?** help button and from `/comprendre`. **Comprendre le zero knowledge** keeps the explanations and adds an interactive diagram showing private data on the device, a public rule, local computation and verification by the recipient. Fictional ages of 24 and 16 illustrate true and false results without generating proofs or sending values to the server. Cross-links and separate addresses support direct access, reloads and back navigation.

Expandable FAQ cards use icons and a visible open state. Topics and search filter titles and answers locally without network requests or saved queries. When nothing matches, users can reset the filters. Topic navigation and answers support keyboard access in both light and dark themes on desktop and mobile.
