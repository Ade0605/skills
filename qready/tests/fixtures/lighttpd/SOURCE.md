# lighttpd reference results

Made on 2027-01-02 from these tags of github.com/lighttpd/lighttpd1.4:

| Release | Commit |
| --- | --- |
| 1.4.67 | fc4cdb76479f10b2c0712f386ca5e405581ed0fc |
| 1.4.68 | 6f6837d07698296b294ee1aff6ae89cbef2c1db8 |
| 1.4.76 | f6c1ec2292d789f3aef3fe4d273cdf836b5d75ed |
| 1.4.77 | 48532013aff12606e6dedb13bbff1bb5d9395550 |
| 1.4.82 | 95a86758ed084efd2654418f1fca780c4fc6f300 |
| 1.4.83 | 421079a51af0b99f8e5f182d8631fdad81166078 |
| 1.4.85 | 4852959e67ef51ea68084984400d3264b854c97d |

Each was built with `./configure --with-openssl=<prefix> --without-pcre --without-pcre2 --without-zlib
--without-bzip2 --without-brotli` against OpenSSL 3.5.10 (tag openssl-3.5.10). 1.4.76 and 1.4.85 were also built
against the system's OpenSSL 3.0.13 (Ubuntu). 1.4.69 (662710a99f4289e8a56436d0b5766b562af5a535) was built for the
parser only. `mod_openssl.c` was also read at every tag from 1.4.50 to 1.4.85.

The servers listened on 127.0.0.1, ports 18443 to 18445, with a throwaway ECDSA P-256 certificate, or an RSA 2048 one
where a case sets `"cert": "rsa"`. The keys were not kept.

- `handshakes.json`: 125 cases, each run on the nine builds.
  - `conf` is `lighttpd.conf` and `files` are files beside it. `@PEM@` stands for the certificate file and `@LAB@` for
    the folder of `lighttpd.conf`.
  - Every port in `ports` (18443 if not given) was tried with OpenSSL 3.5.10's `s_client`: with its default groups
    (`default`), with `-groups X25519:P-256` (`classical`) and with `-tls1_2` (`tls12`). RSA cases also used TLS 1.2
    clients that offer only RSA key transport (`kRSA`) or only DHE (`DHE`). `clients` lists any others.
  - Each result is the group the client reported and the protocol, or `null` when the handshake failed (a port without
    TLS included). `DH` is finite-field Diffie-Hellman, and `?` means no group was logged, as with RSA key transport.
  - `start_error` is the server's first error when it did not start.
- `parse.json`: 300 random configurations. `1.4.85` is what `lighttpd -p` printed for each block, or `null` when it
  refused the file; `1.4.67` says whether that release read or refused it. The scanner's reader was compared in the
  same way on 32,000 more, for 1.4.67, 1.4.68, 1.4.69, 1.4.76, 1.4.77, 1.4.82 and 1.4.85. The only differences were
  four files with two names in a row (`a b = 1`), which 1.4.69 accepts and the others refuse.

What the source says and the runs confirmed:

- With no groups set, the release decides (`default`):
  - up to 1.4.76 lighttpd leaves it to OpenSSL: X25519MLKEM768 with 3.5.10, X25519 with 3.0.13;
  - 1.4.77 to 1.4.82 set `X25519:P-256:P-384:X448`: X25519, even with OpenSSL 3.5.10;
  - from 1.4.83, built with OpenSSL 3.5 or later, X25519MLKEM768 comes before them. Built with 3.0.13, 1.4.85 gave
    X25519.
- The oldest TLS version is 1.2 from 1.4.56 to 1.4.76, and 1.3 from 1.4.77. Up to 1.4.55 lighttpd sets none (read in
  the source only).
- The default TLS 1.2 cipher list changed twice:
  - from 1.4.56 to 1.4.67 it is `HIGH`, and an RSA server gave DHE and RSA key transport;
  - from 1.4.68 to 1.4.74 it is `EECDH+AESGCM:AES256+EECDH:CHACHA20:!SHA1:!SHA256:!SHA384`, whose `CHACHA20` brings in
    DHE-RSA-CHACHA20-POLY1305: with only X25519MLKEM768 set, a TLS 1.2 client got DHE from 1.4.68
    (`rsa-cipher-list-empty`);
  - from 1.4.75 it is `EECDH+AESGCM:CHACHA20:!PSK:!DHE`. 1.4.76 gave that client nothing.
- `ssl.openssl.ssl-conf-cmd` goes to OpenSSL's `SSL_CONF_cmd` in order, so the last of Groups, Curves and ECDHParameters
  wins, and a bad one stops the server even when a later one is good. Command names take any case; the version names in
  MinProtocol and MaxProtocol do not (`tlsv1.2` is refused). ECDHParameters takes one group, or `Automatic`, which is
  ignored.
- An empty CipherString means `HIGH`, and lighttpd adds `:!aNULL:!eNULL:!EXP` to every one. `ssl.cipher-list` is used
  as written, and a CipherString replaces it.
- With `MaxProtocol` at TLS 1.2 and no MinProtocol, 1.4.77 and later accept nothing (`proto-max12-only`).
- `"MinProtocol" => "TLSv1"` alone did not get a TLS 1.1 client in. With `@SECLEVEL=0` it did.
- `ssl.ec-curve` sets the one curve in 1.4.67. From 1.4.68 it is an unknown setting and ignored.
- TLS settings count in the global scope and in `$SERVER["socket"] == "..."`, and are ignored elsewhere. A socket block
  with its own `ssl.pemfile` takes each setting it lacks from the global scope. One with other ssl.* settings and no
  `ssl.pemfile` stops the server, and one with only `ssl.engine` takes everything from the global scope.
- From 1.4.69 the parser drops a token it does not expect and goes on: a stray `}` or `(, "x")` is read. 1.4.67 and
  1.4.68 refuse such a file. `if`, `elif`, `elsif` and `elseif` came in 1.4.74.

Not checked: lighttpd built with GnuTLS, mbedTLS, NSS or wolfSSL, which the scanner does not rate, and builds with PCRE
(the lab's refuse every `=~`).
