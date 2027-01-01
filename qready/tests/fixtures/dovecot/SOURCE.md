# Dovecot reference results

Made on 2027-01-01 with Dovecot 2.4.5 (tag 2.4.5, commit 0cbb641e3e88d1616c2e8c1ff109c67c0985ddc6) and 2.3.21.1
(tag 2.3.21.1, commit d492236fa077cba1222695ca3267afb767235672) of github.com/dovecot/core, each built from source
against OpenSSL 3.5.10 (tag openssl-3.5.10). The lab server listened on 127.0.0.1 with a throwaway ECDSA P-256
certificate, or an RSA 2048 one where the case sets `rsa.crt`; the keys were not kept. The Unicode data files the
build downloads came from unicode-org/unicodetools (Unicode 18.0.0); they do not touch TLS.

- `handshakes.json`: 93 cases. `base` is the start of the lab's `dovecot.conf` for each version, and `conf` what the
  case added after it (`files`, where present, are files beside it). Paths are written as `/etc/dovecot/...` and
  `/var/lib/dovecot-lab/...`. Each case was tried with three OpenSSL 3.5.10 clients, on IMAPS (port 10993 in the
  lab, written `imaps`) and on IMAP with STARTTLS (`imap-starttls`): `default` (`openssl s_client`, OpenSSL's
  default groups), `classical` (`-groups X25519:P-256`) and `tls12` (`-tls1_2`). Each result is the group the
  client reported (`Negotiated TLS1.3 group`, or `Peer Temp Key` in TLS 1.2, where `DH` is finite-field
  Diffie-Hellman and `?` means none was logged, as with RSA key transport) and the protocol, or `null` when the
  handshake failed. `log` is the first TLS error in the server's log; `start_error` is doveconf's message when
  Dovecot refused the configuration. The two `local-name-sni` cases were made by hand with `-servername`.
- `parse/dovecot.conf` and `parse/conf.d/`: a configuration written to test the parser, and `parse/doveconf-n.txt`,
  what `doveconf -c parse/dovecot.conf -n` (2.4.5) printed for it, with the lines for the OS and host name left
  out. `parse/broken-continuation.conf` is the same start with a comment line inside a continued line; doveconf
  refused it with "line 12: Expecting '{'".

What the runs showed, beyond what the source says:

- One group name OpenSSL does not know makes it reject the whole `ssl_curve_list`, and Dovecot then fails every
  TLS connection (its log: "Can't set curve list"). OpenSSL 3.0.13 rejects `X25519MLKEM768`, and also
  `?X25519MLKEM768`: the `?` prefix exists from OpenSSL 3.3.0 (ssl/t1_lib.c in openssl-3.2.0 and openssl-3.3.0).
- With an RSA certificate, a TLS 1.2 client got finite-field DHE when a DH file was set, and RSA key transport when
  `ssl_cipher_list` allowed it, even with only ML-KEM groups listed. Dovecot 2.3 also installs a DH callback: with no
  DH file, a client that picks a DHE suite fails ("no DH parameters"), while one offering only RSA key transport
  suites still gets them.
- `ssl_min_protocol = LATEST` allowed TLS 1.2 on Dovecot 2.4.5 and not on 2.3.21.1. Dovecot 2.4 is compiled with
  `-DOPENSSL_NO_DEPRECATED -DOPENSSL_API_COMPAT=30000`, which hides OpenSSL's `TLS_MAX_VERSION`, and
  src/lib-ssl-iostream/iostream-openssl-common.c then defines it as 0.
- In 2.4, the settings of a `group @label name { }` block applied where `@label = name` was set, but only
  those the scope did not set itself, before or after the `@label` line, and a later `@label` line replaced an
  earlier one. A group holding a `protocol` block stopped Dovecot from starting.
- `local`, `remote`, `protocol` and (2.4) `service imap-login` blocks changed the groups, wherever they stood in the
  file; `ssl_server` (2.4) changed them for every connection. `ssl_client`, `inet_listener` and `local_name` (SNI)
  blocks did not.
