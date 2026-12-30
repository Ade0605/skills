# Sigstore fixtures

Made or fetched on 2026-12-30.

Generated (every name fictional): `release-notes.txt` signed offline with cosign v3.1.7 (`sign-blob --key`, a
signing config with no transparency log, so the bundles have no Rekor entry), by an ECDSA P-256 key made by
`cosign generate-key-pair` (`cosign.pub`) and by P-384, RSA-3072 and Ed25519 keys made with OpenSSL and
imported with `cosign import-key-pair` (`imp-*.pub`); `release-notes.txt.provenance.sigstore.json` is a DSSE
in-toto attestation (`attest-blob --type slsaprovenance1`) by the P-256 key. Only the public keys are kept;
the private keys were deleted after signing. `cosign verify-blob --key` verifies the P-256, P-384 and RSA
bundles; cosign wrote the Ed25519 bundle with an empty `messageDigest` and its own verifier then refuses it
("message is missing artifact digest"), while `openssl pkeyutl -verify -rawin` verifies its signature over the
file. Each bundle's key hint is the base64 SHA-256 of its key's SubjectPublicKeyInfo.

Fetched (public signing metadata of open-source projects):

- `npm-sigstore-3.0.0.json`: https://registry.npmjs.org/-/npm/v1/attestations/sigstore@3.0.0 (bundles 0.2:
  npm's publish attestation, signed by a registry key, and SLSA provenance with a Fulcio certificate chain).
- `npm-semver-7.7.3.json`: https://registry.npmjs.org/-/npm/v1/attestations/semver@7.7.3 (a 0.2 publish
  attestation by npm's other registry key, and a 0.3 bundle with a single certificate).
- `sigstore-4.6.0-py3-none-any.whl.provenance`:
  https://pypi.org/integrity/sigstore/4.6.0/sigstore-4.6.0-py3-none-any.whl/provenance (PEP 740).
- `npm-registry-keys.json`: https://registry.npmjs.org/-/npm/v1/keys, the keys npm's publish attestations
  name by their OpenSSH SHA-256 fingerprint (`ssh-keygen -lf` gives the same keyid for both).

`reference.json`: what sigstore-python 4.6.0 (sigstore_models) and pypi-attestations read from each fetched
file, the signer identities OpenSSL prints from each Fulcio certificate, and which `.pub` key each generated
bundle's hint names.
