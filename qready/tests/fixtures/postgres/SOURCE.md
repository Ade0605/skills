# PostgreSQL reference results

Made on 2027-01-01 with PostgreSQL 17.12 (tag REL_17_12, commit 702b3dc86d35bcc08c8e23cffa3c4d9fe9d32c85), 18.7
(tag REL_18_7, commit f5c41f6681c910b3f69951bf6fb97c6d74605d25) and 19.0 (tag REL_19_0, commit
5c839a2a08b9b87a349be97371fac6c5a2873b10) of github.com/postgres/postgres. Each was built from source with
`./configure --with-openssl --without-icu --without-readline --without-zlib` against OpenSSL 3.5.10 (tag
openssl-3.5.10). For 14.25, 15.20 and 16.16 only the source was read, at those tags: guc-file.l, the setting table
(guc.c in 14 and 15, guc_tables.c in 16), libpq.h and be-secure-openssl.c. Their configuration lexer and
include_dir rules are the same as 19.0's. Their TLS group code is the same as 17's: ssl_ecdh_curve, default
prime256v1, set with SSL_CTX_set_tmp_ecdh. Nothing was run on them.

The lab server listened on 127.0.0.1, port 15432, with a throwaway ECDSA P-256 certificate (`ec`), or an RSA 2048
one where a case sets `"cert": "rsa"`. The keys were not kept. Each case started from a fresh `initdb` folder.

- `handshakes.json`: 70 cases, each run on all three versions.
  - `base` is the start of the lab's postgresql.conf, and `conf` is what the case added after it. Where present,
    `files` are files in the data folder beside it. The lab's own paths are written as `/etc/postgresql-lab` (the
    certificates) and `/var/run/postgresql-lab` (the socket folder).
  - Every case was tried with four OpenSSL 3.5.10 clients:
    - `openssl s_client -starttls postgres` with OpenSSL's default groups (`starttls/default`);
    - the same with `-groups X25519:P-256` (`starttls/classical`);
    - the same with `-tls1_2` (`starttls/tls12`);
    - direct TLS with `-alpn postgresql`, which PostgreSQL 17 and later accept (`direct/default`).
  - A case's own `clients` lists the extra ones it ran, as s_client arguments.
  - Each result is the group the client reported and the protocol, or `null` when the handshake failed. The group
    is `Negotiated TLS1.3 group`, or `Peer Temp Key` in TLS 1.2, where `DH` is finite-field Diffie-Hellman and `?`
    means none was logged, as with RSA key transport.
  - `start_error` holds the first errors in the server log when PostgreSQL did not start.
- `parse/`: a configuration written to test the parser (postgresql.conf, tls.conf, conf.d/ and
  postgresql.auto.conf). It was copied into a fresh 19.0 `initdb` folder.
  - `parse/postgres-C.json` holds what `postgres -D <folder> -C <name>` printed for it, with and without
    postgresql.auto.conf.
  - It also holds what the same command printed for 13 one-line files, where `null` is a syntax error.

What the runs showed, beyond what the source says:

- PostgreSQL 17 and earlier:
  - ssl_ecdh_curve's one curve is also the only TLS 1.3 group. With secp384r1, a client offering only X25519 and
    P-256 was refused.
  - `X25519` stops the server ("ECDH: could not create key"). So do a list and `X25519MLKEM768` ("ECDH:
    unrecognized curve name").
  - `ssl_groups` stops it too ("unrecognized configuration parameter").
- PostgreSQL 18 and 19 gave the same result in every case.
  - The default X25519:prime256v1 gave X25519 to every client.
  - The list the fixes recommend, `X25519MLKEM768:X25519:prime256v1`, gave X25519MLKEM768 to the clients that offer
    it and X25519 to the classical-only one.
  - A list OpenSSL rejects stops the server. Examples: an unknown name, names separated by spaces, or a name in
    escaped quotes.
  - A list with no group left starts the server, but every connection then fails. Examples: `''`, `'?foo'`,
    `'X25519:-X25519'`, and `MLKEM768` with these clients.
- With only ML-KEM groups and an RSA certificate, a TLS 1.2 client got finite-field DHE:
  - PostgreSQL has built-in DH parameters, so this happens with no DH file set.
  - With the default ssl_ciphers, or with `HIGH:!aNULL:!kRSA`.
  - Not with `ECDHE+AESGCM`, `HIGH:!aNULL:!kRSA:!kDHE`, `kRSA+AESGCM` or `RSA+AESGCM`. The last two gave RSA key
    transport instead.
- The default ssl_ciphers, `HIGH:MEDIUM:+3DES:!aNULL`, with an RSA certificate:
  - it let a TLS 1.2 client use RSA key transport (AES256-SHA) and DHE, on 17, 18 and 19;
  - it refused a Triple DES client (DES-CBC3-SHA).
- Later settings win:
  - a later `ssl` line, and the later of ssl_groups and ssl_ecdh_curve;
  - include_dir files in name order, skipping a `.conf.bak` file and one whose name starts with a dot;
  - postgresql.auto.conf over postgresql.conf.
- A missing `include` stops the server; a missing `include_if_exists` does not.
