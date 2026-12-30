# OpenPGP signature fixtures

Made on 2026-12-30. Every name and address is fictional. The secret keys were deleted after signing:
only public keys are here.

- GnuPG 2.4.4, v4 signatures over `notes.txt`: `notes-rsa.txt.sig` (RSA-3072, SHA-512), `notes-rsa-sha1.txt.sig`
  (RSA-3072, SHA-1), `notes-dsa.txt.asc` (DSA-2048, SHA-256), `notes-ed25519.txt.asc` (EdDSA Ed25519),
  `notes-p256.txt.sig` and `notes-p384.txt.sig` (ECDSA), and `InRelease` (clearsigned, RSA-3072). Their public
  keys: `albion-signers.asc`.
- pysequoia 0.1.37 (Sequoia), v6 signatures (RFC 9580): `notes-v6-ed25519.txt.asc` (Ed25519) and
  `notes-v6-mldsa65.txt.asc` (ML-DSA-65+Ed25519, Sequoia's MLDSA65_Ed25519, public-key algorithm 30). Their public certificates:
  `v6-ed25519.pub.asc`, `v6-mldsa65.pub.asc`.
- rpm 4.18.2: a placeholder package built with rpmbuild and signed with rpmsign by the RSA-3072, Ed25519 and
  DSA-2048 keys: `albion-agent-*.rpm`; `rpmkeys -Kv` verifies each.
- `reference.json`: what gpg --list-packets (v4), Sequoia (v6) and rpm report for each.
