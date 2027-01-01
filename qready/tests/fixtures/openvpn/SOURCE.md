# OpenVPN reference results

Made on 2027-01-01 with OpenVPN 2.7.10 (tag v2.7.10, commit fa51f369, 2026-12-02), built from source against
OpenSSL 3.5.10 (tag openssl-3.5.10), both from their public GitHub repositories. Server and client ran on 127.0.0.1
with `dev null`, using throwaway ECDSA P-256 certificates and a `tls-crypt` key made for the run; none of the keys
are kept here.

- `parse-reference.json`: 15 option lines, each appended to a minimal server configuration and loaded with
  `openvpn --config ... --verb 4`. `data_ciphers`, `cipher` and `tls_crypt` are what OpenVPN printed in its
  "Current Parameter Settings" (`ncp_ciphers`, `ciphername`, `tls_crypt_file`); `openvpn_refused` is true where
  OpenVPN stopped with an options error or a bad-backslash warning. The two cases with an inline key say where the
  key was; it was removed.
- `handshakes.json`: 16 handshakes (the last two, with ML-KEM alone, were added on the same day) between two OpenVPN processes, with the options added to each side, and the TLS
  version and "key agreement" OpenVPN logged for the client ("Control Channel: ..."). `null` means the handshake
  failed.
