# Proof engines

The editor’s **Moteur de preuve** field offers three working implementations. The saved version retains the choice for generation, archiving and public verification.

| Option           | Implementation                                           | Status and parameters                                           |
| ---------------- | -------------------------------------------------------- | --------------------------------------------------------------- |
| Noir / UltraHonk | Noir 1.0.0-beta.9, Barretenberg 0.87.0, `keccakZK: true` | Original default engine with Aztec public parameters            |
| Circom / PLONK   | Circom 2.2.3 via `circom2@0.2.23`, `snarkjs@0.7.6`       | Alternative to Noir using the PSE universal ceremony            |
| Circom / FFLONK  | Same Circom compiler and snarkjs SDK                     | Experimental per the provider, using the PSE universal ceremony |

All three engines generate and verify proofs in a local Web Worker. The server compiles only the public rule. It receives neither private values nor the witness. Engine choice does not certify data provenance.

## Compatibility

The `engine` field is optional in the v1 circuit schema. Older circuits receive no automatic value, preserving their fingerprints. A legacy circuit without this field always defaults to Noir.

When present, the engine contributes to the fingerprint and must match the engine in the envelope. Changing engines creates a new version. Existing proofs keep their original engine. Exchanged files use the `.clair` extension. Their JSON content and proof protocols remain unchanged.

The `clair-proof/1` envelope retains hexadecimal public parameters, starting with a 248-bit context followed by public values in circuit order. For Circom, the proof bytes are base64-encoded UTF-8 snarkjs JSON. The verifier never treats a witness, verification key or module path supplied in the file as authoritative.

## Circom public parameters

Initial setup downloads **75,590,802 bytes, about 76 MB**, and caches the file at `data/zk-parameters/ppot0080-16.ptau`. The server downloads it without user data. The first use requires internet access. Subsequent runs reuse the file.

The degree-16 file from the [official Perpetual Powers of Tau ceremony, contribution 0080](https://github.com/privacy-ethereum/perpetualpowersoftau#prepared-phase-2-files) is available from [PSE storage](https://pse-trusted-setup-ppot.s3.eu-central-1.amazonaws.com/pot28_0080/ppot_0080_16.ptau).

The following BLAKE2b-512 digest was computed from the HTTPS download at this official source and pinned in `zk/circom/parameters.mjs`.

```text
9532c6c04a21335577713724b6d46c266a93aa621b78882b8b64b26f3080a8f0d974aded00c4d781adbdf493a45c51db455108f7aeedb49971569d57a56971c3
```

This check establishes file identity against that reference. Independent validation of the entire ceremony remains incomplete. Full transcript replay was left unfinished because recomputing the beacon requires 2^31 hash iterations. Initial trust rests on the official PSE distribution and the ceremony’s assumptions.

The download has a 90 MiB size limit and a two-minute timeout. A hash check before use rejects corrupt files. The disk cache contains only public parameters and Git ignores it.

## Compilation, limits and reproducibility

Circom compilation and key preparation run in a subprocess with a three-minute timeout. The WASM compiler has its own one-minute timeout. Temporary directories are removed on success or error. The service cache holds up to fifty results and 64 MiB of serialized JSON. Oversized results are skipped.

The Circom translator constrains booleans, unsigned 32-bit integers, overflow, division and valid calendar dates from 1900 through 2199 inside the circuit. Calculations in every logical branch must be valid even when another branch of an OR already satisfies the rule.

General editor limits still apply. Degree-16 parameters also impose a protocol-specific capacity limit, particularly for FFLONK, which uses more points. When Clair explicitly rejects an oversized rule, simplify it or choose Noir. The engine never switches silently.

PLONK and FFLONK use a universal ceremony and require no new secret contribution per circuit. Keys are reconstructed from the public circuit, versioned compiler and pinned parameters. Tests check that recompilation produces the same key and accepts existing proofs. Any key change for the same circuit requires a new engine ID. Support for v2 circuits retains existing IDs because v1 translation is unchanged and the fingerprint includes the circuit version.

## Extend the catalog

1. Add a versioned descriptor to `shared/engines.mjs`. Both the domain schema and the selector use this catalog.
2. Register the compiler in `server/compiler.mjs` and the local adapter in `src/zk.worker.js`.
3. Follow the contract in [ARCHITECTURE.md](ARCHITECTURE.md) or introduce a versioned envelope if public parameters have different semantics.
4. Add module tests, negative cryptographic cases and the Playwright workflow. Preserve previous IDs for issued proofs.

The [snarkjs documentation](https://github.com/iden3/snarkjs#readme) describes the protocols, browser usage and experimental status of FFLONK. Circom and snarkjs ship under GPL-3.0. Their licenses apply to redistribution.

## True and false results

New version 2 circuits prove that the rule result equals a public boolean. A valid proof can therefore demonstrate a false condition. Version 1 circuits still require a true condition. Their translation and fingerprints remain unchanged. Choose the mode under **Résultat à prouver**. Changing the mode creates a new saved version.

The `clair-proof/2` envelope contains `result` (boolean) and `publicData` (ID, label, type and value of each public input). Dates use `YYYY-MM-DD`. Numbers and booleans keep their JSON types. Private inputs never appear here. Hexadecimal fields encode cryptographic values without encrypting them.

Public parameters appear in order of 248-bit context, 0/1 result and public inputs in circuit order. Import checks that readable fields exactly match the encoded parameters. Cryptographic verification then checks the proof and those parameters. Only after verification should the reported result be treated as proven. Local JavaScript evaluation provides diagnostics. Noir and Circom constraints independently enforce the result and computational limits.

## Private signatures

Only **Noir / UltraHonk** declares `privateSignedInputs`. The generator constrains SHA-256 and ECDSA P-256 inside the circuit with the source key fixed in its public definition. Private attestations use `clair-attestation/2` and proofs use `clair-proof/4`. Other circuits and envelopes retain their translations and compatibility. See [SOURCES.md](SOURCES.md) for the signed message and additional public parameters.

Circom / PLONK and Circom / FFLONK reject private signed inputs before compilation, including when an API or worker selects the engine. A JavaScript-only fallback is prohibited.

## Offline verification

The [portable Windows verifier](OFFLINE.md) reconstructs and verifies circuits for all three engines locally using the public parameters and trusted keys included at download time. It cannot detect revocations after the snapshot.
