# Redis and Valkey reference results

Made on 2027-01-02 from these tags:

- Redis 8.12.2 (commit 048c952b2e2625af56ed152431a18556804a322d) and Redis 7.2.17 (commit
  83937c51afb53e1c69661c8e1533e0e19b896fe1) of github.com/redis/redis;
- Valkey 9.2.2 (commit c949477343c6fcdd984530d905f8b73f35951da8) and Valkey 8.1.13 (commit
  24276984103ce0a72b004a71d921a53553adbc9d) of github.com/valkey-io/valkey.

Each was built from source with `make BUILD_TLS=yes MALLOC=libc OPENSSL_PREFIX=<prefix>` against OpenSSL 3.5.10
(tag openssl-3.5.10). Redis 7.2.17 was also built against the system's OpenSSL 3.0.13 (Ubuntu), as
`redis 7.2.17 openssl 3.0.13`.

The source of the latest patch of every other line was read for `tls-groups`, at these tags:

- Redis 7.0.15, 7.4.12, 8.0.6, 8.2.13, 8.4.10, 8.6.10, 8.8.6 and 8.10.5;
- Valkey 7.2.17, 8.0.14, 9.0.9, 9.1.5, 9.2.0 and 9.2.1.

None of them has it. Only Redis 8.12 and Valkey 9.2.2 do.

The lab server listened on 127.0.0.1, port 16379, with a throwaway ECDSA P-256 certificate (`ec`), or an RSA 2048
one where a case sets `"cert": "rsa"`. The keys were not kept. Each case ran in a fresh folder, which was the
server's working folder.

- `handshakes.json`: 51 cases, each run on all five builds.
  - `base` is the start of the lab's configuration file, and `conf` is what the case added after it. Where present,
    `files` are files in the working folder beside it. The certificate folder is written as `/etc/redis-lab`.
  - Every case was tried with three OpenSSL 3.5.10 clients:
    - `openssl s_client` with OpenSSL's default groups (`default`);
    - the same with `-groups X25519:P-256` (`classical`);
    - the same with `-tls1_2` (`tls12`).
  - A case's own `clients` lists the extra ones it ran, as s_client arguments.
  - Each result is the group the client reported and the protocol, or `null` when the handshake failed. The group
    is `Negotiated TLS1.3 group`, or `Server Temp Key` in TLS 1.2, where `DH` is finite-field Diffie-Hellman and
    `?` means none was logged, as with RSA key transport. In `tls-port-zero` the clients reached a plain (non-TLS)
    port and gave up after 20 seconds, except on Valkey 9.2.2, where they failed at once. Both are `null`.
  - `start_error` holds the first errors in the server log when the server did not start.

What the source says, and the runs confirmed:

- TLS is served only when `tls-port` is not 0 (the default is 0).
- `tls-groups` goes to `SSL_CTX_set1_groups_list`. If OpenSSL rejects the list, the server logs "Failed to
  configure TLS groups" and does not start. An empty value leaves OpenSSL's default.
- Without `tls-groups`, the server does not set groups (OpenSSL 3.0 and later), so OpenSSL's default applies. With
  OpenSSL 3.5.10 that put X25519MLKEM768 first and accepted X25519; with 3.0.13 the same Redis gave X25519 only.
- `tls-protocols` is split on single spaces. Each word must be TLSv1, TLSv1.1, TLSv1.2 or TLSv1.3 in any case,
  or the server does not start (`"TLSv1.2  TLSv1.3"`, with two spaces, is refused). The default is TLS 1.2 and 1.3.
- `tls-ciphers` is set whatever the protocols, and a list OpenSSL rejects stops the server (`tls-ciphers NOPE`:
  "Failed to configure ciphers"). The source does the same for `tls-ciphersuites`; that was not run.
- With no `tls-dh-params-file`, the server sets automatic DH parameters. With only X25519MLKEM768 and an RSA
  certificate, TLS 1.2 clients got DHE and RSA key transport (`rsa-hybrid-only`). `tls-ciphers ECDHE+AESGCM`, or
  `tls-protocols TLSv1.3`, left them nothing.
- The configuration file is read a line at a time:
  - a line starting with `#` is a comment, and a `#` later in a line is not: `tls-groups X25519MLKEM768 # hybrid`
    is three arguments, which stops the server;
  - names are case-insensitive (`TLS-GROUPS`);
  - `"..."` takes `\xHH` and `\n`-style escapes, and `'...'` takes `\'`;
  - a later line wins;
  - `include` reads a file in place, relative to the working folder. A missing file stops the server. A wildcard
    reads every file it matches, joined with nothing between them, so a file without a final newline runs into the
    next (`include-glob-no-newline` became `tls-groups X25519MLKEM768`). A wildcard that matches nothing is fine.
- Quotes:
  - Redis (8.12.2 and 7.2.17) refuse a closing quote followed by anything but a blank ("Unbalanced quotes in
    configuration line"). Valkey 8.1.13's source does the same; in the lab it refused those cases for `tls-groups`;
  - Valkey 9.2.2 joins it to the rest of the word, so `tls-groups 'X25519MLKEM768:'X25519` is
    `X25519MLKEM768:X25519` there.
- An unknown directive stops every build. Redis 8.12.2 says so only after it starts loading ("Unresolved
  Configuration(s) Detected").
- Redis 7.2.17 and Valkey 8.1.13 refused every case that sets `tls-groups` ("Bad directive or wrong number of
  arguments"), and otherwise behaved as Redis 8.12.2 did.

`test_redis.py` reads every case as Redis 8.12.2 and as Valkey 9.2.2 read it, and checks the scanner's verdict
against what those servers did, with three exceptions:

- A missing `include` stops the server. The scanner, which may be reading a copy that lacks the file, lowers its
  confidence instead.
- With only post-quantum groups and TLS 1.2 allowed, the scanner warns that an RSA certificate lets TLS 1.2 clients
  in. It does not read the certificate, and the lab's ECDSA one gave them nothing.
- `tls-ciphers NOPE`: the scanner cannot know every name OpenSSL accepts. It says that no word is one it knows and
  that the server does not start if OpenSSL matches none.
