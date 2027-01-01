# Postfix reference results

Made on 2027-01-01 with Postfix 3.11.8 (tag v3.11.8 of the public mirror at github.com/vdukhovni/postfix), built
from source against OpenSSL 3.5.10 (tag openssl-3.5.10). The lab server ran on 127.0.0.1 with a throwaway ECDSA
P-256 certificate; the key was not kept.

- `handshakes.json`: 31 STARTTLS handshakes with the lab `smtpd`. `server` is what was added to its `main.cf`
  (`compatibility_level = 3.11`, `smtpd_tls_security_level = may` unless the case sets it). The client is
  `openssl s_client -starttls smtp` (3.5.10) with the arguments shown, or Postfix's own `posttls-finger` with `-o`
  settings (`p:` marks its `-p` protocols option). `tls` and `key_exchange` are what the client reported
  (`Negotiated TLS1.3 group` or `Peer Temp Key` for OpenSSL, `key-exchange` for posttls-finger, or the cipher
  where it logged no group); `server_logged` is the `key-exchange` in the server's own log line (Postfix logs none
  for TLS 1.2). `null` means the handshake failed. For the `openssl-conf` case, the OpenSSL configuration file
  used is in `openssl_cnf`; its path is written as `/etc/postfix/openssl.cnf`.
- `parse/main.cf` and `parse/master.cf`: files written to test the parser, and `parse/postconf-reference.json`,
  what `postconf -c parse -h NAME`, `postconf -c parse -hx NAME` and `postconf -c parse -P` printed for them.
