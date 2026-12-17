# Trusted sources and signed attestations

This version lets you register a source with its P-256 public key and verify its signed data in a proof. All three engines support public signed inputs. Noir / UltraHonk also supports private signed inputs. **Sources de confiance** lists available sources, a disabled FranceConnect preview and the administrator’s form for adding or editing sources. FranceConnect is planned for a future release. It has no active connection and does not appear among selectable circuit sources.

## Try the workflow

1. An administrator enters the ID and name in **Sources de confiance → Ajouter une autorité** and clicks **Générer les clés**. The browser automatically downloads a ZIP containing both keys and fills in the public key. Alternatively, open **Clé publique et import d’une clé existante** to import a `.clair` or `.json` public key or paste it. Click **Enregistrer la source**. To configure a local administrator, add their account ID to `ADMIN_USER_IDS` in `.env` and restart the server. Find the signed-in account ID at `/api/session`.
2. The recipient prepares the circuit in **Vrai ou faux** mode, selects a source for the relevant inputs and defines their signed field names, such as `income_monthly_eur`. These inputs are public by default. With Noir / UltraHonk, change visibility to **Privée** if needed. The circuit fingerprint includes the source, key fingerprint and expected field. Use **Exporter le circuit public** in the editor to send the structure to the authority. This file contains no values entered for a proof.
3. The issuer opens **Sources de confiance → Créer une attestation**. This page requires no account or subscription. Select the source first. The list shows only circuits saved in the issuer’s account that specify this authority with its current key. The issuer can also select **Importer un circuit public**. Import fails if the circuit assigns no field to this source. The form automatically shows the expected fields, types and signed names for this authority. Only inputs tied to its current key appear. Self-reported values and those intended for another authority are excluded. The form identifies private fields to sign. Other accounts’ circuit lists stay private.
4. The issuer fills in each value and imports the JWK private key in `.clair` format or pastes it once to sign all fields. The key stays local and the form clears it after the attempt. The issuer downloads one `.attestation.clair` file per field and sends the files to the recipient. Each file contains one signed value, carries no ZK proof and remains valid for seven days. The private key never leaves the device. **Saisir un champ libre (avancé)** allows manual creation without a circuit.
5. On **Générer une preuve**, the recipient imports the attestation using the visible file input. The form fills in the value automatically. Clair checks the signature, dates and approved source before generating the proof. The recipient needs no private key.
6. Anyone can import the final proof in **Vérifier une preuve** without an account. After verification, the provenance section shows the approved issuer’s name.
7. Revoking a source or replacing its key removes approval of older attestations on their next verification. Create a new circuit version to use a new key.

**Signer manuellement avec une clé privée** remains available in a collapsed panel under each signed field on the generation page. Recipients usually use the file supplied by the source. They can also paste JSON in **Coller une attestation JSON**.

Editing a loaded value removes its attestation. Supply a new attestation or sign again before generation. The attestation records a statement by the issuer. It guarantees neither accuracy nor the holder’s identity. Files can be copied and reused during their validity period.

## Create source keys

The browser generates keys with Web Crypto over HTTPS or localhost. One click downloads `identifiant.cles.zip`, containing `identifiant.cle-publique.clair` and `identifiant.cle-privee.clair`, and fills in the form’s public key. Registration sends only that public key to the registry.

Extract the archive and entrust `identifiant.cle-privee.clair` to the authorized signer. It contains the P-256 JWK private key required by **Créer une attestation** and **Certifier des factures**. The browser neither displays the private key nor sends it to the server or saves it in browser storage. Key generation uses it in memory only to prepare the download. If registration fails, retain the downloaded archive and retry with the same public key.

IDs accept 1 to 40 lowercase letters, digits or hyphens. The form normalizes uppercase letters, accents and spaces as you type. For example, `Source Démo` becomes `source-demo`.

## Edit authorities

The **Autorités de confiance** table shows name, ID, status, public key and actions. Administrators click **Modifier** in a row to change the name, status or public key, then **Enregistrer** to save or **Annuler** to cancel. The ID stays fixed. Revoking or replacing a key requires confirmation. Administrators can still see and reactivate revoked authorities. The public registry and signing selectors list only approved authorities.

Import or paste a public P-256 JWK object up to 4 KB. Standard JWK metadata (`alg`, `ext`, `key_ops`, `use`, `kid`) is accepted when consistent with an ECDSA P-256 verification key. Only `kty`, `crv`, `x` and `y` go to the registry. Local checks reject private keys and invalid elliptic curve points. To change an existing source’s key, select **Modifier**. Saving a new key still requires confirmation of the replacement and its implications for earlier attestations.

## Create circuits

**Créer un circuit** opens a simple example comparing a private integer `value_1` with 18. Age, income and list templates remain accessible from the dashboard.

Deleting an input reassigns its tree references to a remaining input, preferably of the same type. A message explains the change. Review the rule before saving. You cannot delete the final input. A draft selector flags a missing reference instead of silently displaying a different input.

## Signing and binding to the proof

`shared/attestations.mjs` defines the application protocol `clair-attestation/1`, which uses ECDSA P-256 with SHA-256. It is a custom application format outside JWT/JWS and regulated signature formats.

The public key is a strict JWK containing only `kty`, `crv`, `x` and `y`. Its fingerprint is the hexadecimal SHA-256 digest of the following compact UTF-8 JSON, in this exact order. The placeholders stand for the base64url coordinates.

```text
{"crv":"P-256","kty":"EC","x":"coordonnée_base64url","y":"coordonnée_base64url"}
```

The signed message is the UTF-8 encoding of `JSON.stringify` applied to the following array without spaces.

```text
[format, id, issuerId, keyHash, claim, type, value, issuedAt, expiresAt]
```

- `format` is `clair-attestation/1`.
- `id` is a UUID, `issuerId` matches the registry and `keyHash` is the fingerprint above.
- `claim` identifies the value and unit, for example `invoice_total_cents` or `income_monthly_eur`.
- `type` is `number`, `date` or `boolean`. The `value` field retains its JSON type. Dates use `YYYY-MM-DD`.
- `issuedAt` and `expiresAt` are ISO UTC timestamps ending in Z. The verifier rejects future or expired attestations according to its clock.
- `signature` holds the 64 ECDSA r||s bytes (IEEE P1363), encoded as unpadded base64url. Convert DER signatures before import.
- The file adds `publicKey` and `signature`. The embedded key supports signature verification. Trust requires a match in the approved registry.

`clair-proof/3` retains the v2 proof and public parameters and adds an `attestations` list of `{inputId, attestation}` pairs. Each signed input requires exactly one attestation. Clair rejects duplicates, additions, unexpected fields and private keys. Import checks the source, key, field, type and value. The worker then checks the signature, validity period and currently approved key.

For public inputs, signature verification runs **outside the ZK circuit**. The verifier compares the exact signed value with the public parameter cryptographically checked by the engine. The circuit fingerprint binds the source policy. Noir also supports private signed inputs through the protocol below.

Legacy v1/v2 proofs remain compatible. A circuit requiring a signature cannot use a v1/v2 envelope without an attestation. All three engines share the provenance layer in `zk/operations.mjs`.

## Future integration

Invoicing software or a bank could generate this format with a private key kept in its own system or use an adapter for an explicitly supported standard format. The server manages the public key registry. The application offers no server-side signing API.

Extending private signatures to another engine would require equivalent verification constraints and cryptographic tests. Real-world identity would also require a binding among subject, holder and attestation.

Verification uses the registry of the selected Clair instance. Confirming approved provenance requires access to that registry. No file carries authoritative approval. Archiving validates the format. Verification remains a separate step.

## Exchanged files

Application files share the `.clair` extension and retain JSON content. Filenames indicate purpose, for example `majorite.preuve.clair`, `majorite.circuit.clair`, `revenus.attestation.clair` or `source.cle-privee.clair` for a JWK private key.

File pickers filter for `.clair`, including private key import. Public key import also accepts `.json` for keys from external tools. Schemas, signatures and protocol versions remain unchanged.

## Private signed inputs with Noir

In the editor, select **Noir / UltraHonk**, **Vrai ou faux** mode, an approved source and **Privée** visibility for the field. The circuit fixes both the source public key and its fingerprint. Other engines omit this combination and reject calls that bypass the interface.

Issuance follows the same steps. The authority imports the circuit, enters the value and signs locally with its P-256 key. The form automatically creates a `clair-attestation/2` attestation for a private field. Public fields retain `clair-attestation/1`. The attestation delivered to the recipient contains the plaintext value. Transmit it as confidential data.

The recipient imports the `.attestation.clair` file. Noir constrains the signature on the actual value used in the rule. A JavaScript check alone cannot certify a private input.

The v2 signed message contains exactly 189 bytes in the following order.

- The ASCII domain `clair-private/2:` (16 bytes).
- ASCII `issuerId` zero-padded to 40 bytes, followed by `claim` padded to 64 bytes.
- The 32 decoded bytes of `keyHash`.
- One type byte, with 0 for number, 1 for date and 2 for boolean.
- A four-byte unsigned big-endian value representing an integer, a YYYYMMDD date or a 0/1 boolean.
- The UUID `id` as 16 bytes without hyphens.
- `issuedAt` followed by `expiresAt`, each encoded as eight unsigned big-endian bytes of Unix time in milliseconds.

ECDSA P-256 signs the SHA-256 digest of these bytes. The circuit reconstructs the message and hash with standard SHA-256 padding. Preparing the Noir witness normalizes the signature to low-s form. The equivalent ECDSA signature retains its validity.

The `clair-proof/4` envelope retains the circuit, proof, result, public data and public field attestations. It excludes private values, private signatures and private UUIDs. The `privateAttestations` field exposes only `inputId`, `issuedAt` and `expiresAt`. Public parameters start with the context and result, followed by public values in circuit order, then issuance and expiry timestamps for each private signed field in circuit order. Import checks that readable dates match these parameters exactly.

Verification checks the ZK proof, current key approval and validity period. Revocation, key replacement or expiry invalidates provenance. Public dates may allow correlation. Values and signatures stay hidden. Certification establishes a signed statement by the source. It cannot establish the holder’s identity or the truth of that statement. A computation involving a signature can take longer than a simple comparison circuit.

## Invoice statements

The VAT module accepts a complete statement signed by an approved P-256 source, committing to all private documents for a company and period. The source signs a commitment to the entire batch without publishing invoices. It certifies completeness and tax classification. The circuit checks the commitment, dates and calculations. See [TVA.md](TVA.md).

## UBL data

A valid UBL invoice alone cannot establish trust. The approved authority validates documents and certifies the complete statement. Version 2 binds UBL originals to normalized data. Platform API connections and their closing procedures remain separate from this local import. See [UBL.md](UBL.md).
