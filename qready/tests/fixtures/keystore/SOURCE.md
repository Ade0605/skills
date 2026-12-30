# Keystore fixtures

Made with OpenJDK 25.0.5.1's `keytool` (Ubuntu package `openjdk-25-jdk-headless`), store password `changeit`. They hold certificates only: each certificate's private key was made in a scratch keystore and never kept here.

- `trust.jks`, `trust.jceks`: trusted-certificate entries for five fictional certificates (RSA-3072, ECDSA P-384, Ed25519, ML-DSA-65, and an ML-KEM-768 certificate signed with the ML-DSA-65 key). `trust.jceks` also holds two secret-key entries made with `keytool -importpass` from the public strings `not-a-secret-test-value` and `another-public-test-value`; in the file, one sits between certificate entries, so the reader must skip its serialized `SealedObject` to reach the rest.
- `trust-clear.p12`: PKCS#12, three trusted certificates, written with `-J-Dkeystore.pkcs12.certProtectionAlgorithm=NONE` (certificates in the clear).
- `trust-encrypted.p12`: the same three, with keytool's default certificate encryption.

`reference.json` is what keytool reports for each: `keytool -list -rfc` for the aliases, entry types and certificates, and `keytool -list -v` for the key algorithms.
