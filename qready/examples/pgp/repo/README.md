# Albion package repository (fictional)

The apt signing key a fictional package repository publishes: an RSA-4096 primary key with an RSA-3072 encryption subkey, both expiring 2029-12-31. Public key only; the secret key was made in a throwaway keyring and never written here.

`pool/albion-agent-1.0-1.noarch.rpm` is a placeholder RPM package signed with rpm 4.18's rpmsign by an RSA-3072 OpenPGP key (a header signature with SHA-512). `etc/pki/rpm-gpg/RPM-GPG-KEY-albion` holds that key with four other fictional signing keys (DSA-2048, Ed25519, ECDSA P-256 and P-384), public keys only; the secret keys were deleted after signing. A scan links the package's signature to its key.

`pool/albion-agent-1.0-1.noarch.rpm.sigstore.json` is a second signature over the same package: a Sigstore bundle written by cosign v3.1.7 (`sign-blob --key`, offline, so with no transparency log entry) with an ECDSA P-256 key, whose public half is `etc/cosign/albion-release.pub`; the private key was deleted after signing, and `cosign verify-blob --key` verifies the bundle. The bundle names its key only by a hint, the SHA-256 of the key, and a scan links the two.
