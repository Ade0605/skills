# Code-signature fixtures

Made for these tests on 2026-12-30. Every signer and company name is fictional. The private keys were
generated for this and deleted: none is in this repository.

- `*.exe`: a minimal PE32+ image (headers only, no sections, no code), signed with osslsigncode 2.8:
  - `rsa-sha256.exe`: RSA-3072, SHA-256.
  - `ec-sha384-timestamped.exe`: ECDSA P-256, SHA-384, with an RFC 3161 timestamp from a local P-384
    timestamp authority (`-TSA-certs`, `-TSA-key`, `-TSA-time 1798000000`).
  - `dual-sha1-nested.exe`: RSA-3072 with SHA-1, and a nested ECDSA P-256 signature with SHA-256 (`-nest`).
- `*.jar`: one compiled class, signed with OpenJDK 25's `jarsigner`:
  - `rsa.jar` (RSA-3072), `ed25519.jar` (Ed25519), `sha1-manifest.jar` (RSA-3072, `-digestalg SHA-1`),
    `two-signers.jar` (`rsa.jar` signed again with ECDSA P-384).
- `reference.json`: what `osslsigncode verify` and `jarsigner -verify -verbose -certs` report for each.
