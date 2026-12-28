# TLS settings example

Configuration for the fictional Harbour Gateway edge: an nginx front end, an Apache partner
portal and an HAProxy load balancer. `edge/` is the configuration as found; `edge-fixed/` is the
same after the changes the findings ask for. `edge-rollback/` is `edge-fixed/` after a later change
that drops the hybrid group from nginx to get an old health check connecting again: the CI gate
(`qr gate`, baseline `edge-fixed`) fails it for the post-quantum use removed and the new X25519.

```bash
qr scan examples/tls/edge --asset "Harbour Gateway edge (fictional)" --exposure external --out edge-scan
qr scan examples/tls/edge-fixed --asset "Harbour Gateway edge (fictional)" --exposure external --out edge-fixed-scan
```

What each cipher list leaves in, as OpenSSL 1.1.0 and later read it:

| File | List | Left in |
| --- | --- | --- |
| `edge/nginx/gateway.conf` | `HIGH:!aNULL:!MD5` (nginx's own default) | static RSA key exchange |
| `edge/apache/partners.conf` | `HIGH:MEDIUM:!MD5` | static RSA; 3DES and RC4 on builds with weak ciphers. Apache adds `!aNULL`, so no anonymous suites |
| `edge/haproxy/haproxy.cfg` | `ECDHE+AESGCM:ECDHE+CHACHA20` on the public side, `AES128-GCM-SHA256` to an old back end | static RSA on the back-end line only |
| `edge/nginx/admin.conf` | `HIGH:!aNULL:!kRSA` with `ssl_protocols TLSv1.3` | nothing |

`edge-fixed/` lists only ECDHE suites, prefers `X25519MLKEM768` and has no findings left but
the resistant key exchange.
