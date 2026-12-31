# DNSSEC fixtures

Public keys, DS records and a signed zone only. The private halves (`.private` files) were deleted after
generation and are not in this repository; `test_dnssec.py` writes a stub `.private` file that holds only
its header lines.

- `bind/`: generated with BIND 9.18.39 (Ubuntu 24.04 `bind9-utils`) for the fictional zone
  `albion.example`:
  - `dnssec-keygen -a <alg> albion.example` for RSASHA1 (2048), NSEC3RSASHA1 (1024), RSASHA256 (2048),
    RSASHA512 (3072), ECDSAP256SHA256, ECDSAP384SHA384, ED25519 and ED448, and
    `dnssec-keygen -f KSK -a ECDSAP256SHA256` for the key-signing key (key tag 37290);
  - `albion.example.zone` is the unsigned zone with the two ECDSA keys appended, and
    `albion.example.zone.signed` and `dsset-albion.example.` are what
    `dnssec-signzone -o albion.example -s 20261231000000 -e 20270130000000 -k <KSK> albion.example.zone <ZSK>`
    wrote; `dnssec-verify` reports the zone fully signed;
  - `sha1.ds` and `sha384.ds`: `dnssec-dsfromkey -a SHA-1` and `-a SHA-384`; dnspython 2.9.2's `make_ds`
    gives the same digests (for SHA-1 only with `allow_all_policy`, as its default policy will not make one).
- `ldns/`: `ldns-keygen -a RSAMD5|DSA|DSA-NSEC3-SHA1 -b 1024 albion.example` (ldns, Ubuntu 24.04
  `ldnsutils`).
- `root/`: `root.key` and `root.ds` from Ubuntu 24.04's `dns-root-data` package, version
  2024071801~ubuntu0.24.04.1 (the root zone's trust anchors). dnspython's `make_ds` of each key equals
  the published DS.
- `reference.json`: each key's flags, algorithm, key tag (`dns.dnssec.key_id`) and SPKI SHA-256 of the
  public key `dns.dnssecalgs` decodes, from dnspython 2.9.2. The key tags also equal the ones BIND and
  ldns put in the file names.
