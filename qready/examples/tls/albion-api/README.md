# Albion API (fictional)

A self-signed TLS certificate for a fictional API, valid to 2033-03-31. Its RSA-2048 key is also an authorized SSH key on the fictional Albion bastion (`examples/ssh/bastion`), so the key inventory shows one key used by two assets in two formats. Public certificate only; the private key was never written.

`dns/` holds the fictional zone `albion.example`, signed with BIND 9.18's `dnssec-signzone` with an ECDSA P-256 key-signing key (key tag 37290) and zone-signing key (key tag 17892), with signatures valid from 2026-12-31 to 2027-01-30, and the DS record for its parent (`dsset-albion.example.`). The scan links each signature and the DS record to its key. Public keys only; the private keys were deleted after signing.
