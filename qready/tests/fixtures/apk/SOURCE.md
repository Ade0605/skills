# APK signature fixtures

Made for these tests on 2026-12-30 with apksigner (Ubuntu's apksigner 31.0.2-1ubuntu1) and keys from
OpenJDK 25's keytool. Every signer name is fictional. The private keys were deleted after signing: none is
in this repository. The APK holds a placeholder AndroidManifest.xml and classes.dex.

- `rsa-v1v2v3.apk`: RSA-3072, v1, v2, v3 (and v4, `.idsig`).
- `ec-v2only.apk`: ECDSA P-256, v2 only (and v4).
- `dsa.apk`: DSA-2048, v1, v2, v3 (and v4).
- `expired.apk`: RSA-2048 with a certificate valid 2020-01-01 to 2020-01-31; apksigner verifies it.
- `rotated.apk`: v1 and v2 by the RSA-3072 key, v3 and v4 by an RSA-4096 key, with a proof of rotation
  (`apksigner rotate`, then `sign --next-signer --lineage`).
- `aosp-testkey.x509.pem`: AOSP's public test certificate, `build/target/product/security/testkey.x509.pem`
  (Apache License 2.0), byte-identical in the aosp-mirror/platform_build repository (master) and in Ubuntu's
  android-platform-build 10.0.0+r36 source.
- `reference.json`: what `apksigner verify --verbose --print-certs` reports for each APK.
