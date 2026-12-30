# Albion payments (fictional)

A fictional Java service's trust store, `conf/truststore.jks` (JKS, password `changeit`, made with OpenJDK 25's keytool): the Albion Payments Root CA (RSA-4096, valid to 2046-01-01) and a partner bank's API certificate (ECDSA P-256, valid to 2028-12-31). Certificates only; their private keys were never written here.

`lib/albion-payments-client.jar` is a one-class JAR signed twice with OpenJDK 25's jarsigner: by "Albion JAR Signing rsa" (RSA-3072) and "Albion JAR Signing ec" (ECDSA P-384), both with SHA-384 manifest digests and no timestamp; both signer certificates expire on 2029-12-29. The signing keys were deleted after signing.
