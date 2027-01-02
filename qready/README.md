# Q-Ready prototype

Starrdam's first working slice of Q-Ready: point it at a codebase and it finds cryptography that a large quantum computer would break. It scores each use for priority, then writes a signed evidence bundle, a CycloneDX 1.6 CBOM and a PDF report.

This is the **month-3 prototype** from the engineering spec: code scanning plus the risk engine, enough to demo to suppliers and primes. It is not the v0.1 product. The production collector is planned in Go, and the full design is in the engineering specification doc.

## Quick start

```bash
cd qready
pip install -e .
```

```bash
qr scan path/to/repo --asset "radio firmware" --impact 4 --secrecy-years 25 --exposure external --out scan-out
```

```bash
qr verify scan-out --pubkey ~/.qready/collector_mldsa65.pub
```

Without installing, `python3 -m qready ...` works the same from inside `qready/`.

### Options for `qr scan`

| Option | Meaning | Default |
|---|---|---|
| `--asset` | Name of the product or system being scanned | required |
| `--impact` | I: impact if its crypto fails, 1 to 5 | 3 |
| `--secrecy-years` | x: years the protected data must stay secret | 10 |
| `--exposure` | `external`, `internal` or `offline` | internal |
| `--component-kind` | `application`, `library`, `pki`, `firmware` or `hardware` (sets migration time y) | application |
| `--as-of` | Score as of a date (YYYY-MM-DD), for repeatable results | today |
| `--endpoint` | Probe a live server: `tls://host:port` or `ssh://host:port` (repeatable; the folder is then optional) | none |
| `--timeout` | Seconds per endpoint probe | 8 |
| `--no-snippets` | Keep no code snippets in the evidence | off |
| `--no-binaries` | Skip compiled code and firmware images | off (binaries are scanned) |
| `--key` | Collector signing key (created on first use) | `~/.qready/collector_mldsa65.key` |
| `--out` | Empty output folder | required |

## Assessor review

An assessor reviews a scan as a spreadsheet, and Q-Ready turns that into a new signed bundle:

```bash
qr review-sheet scan-out --out review.csv
```

```bash
qr apply-review scan-out review.csv --out scan-reviewed
```

```bash
qr scan path/to/repo --asset "radio firmware" --reviews review.csv --out next-scan
```

1. `review-sheet` checks the scan's signature, then writes one row per finding: its ID, band, score, status, algorithm, location, rule and the matching line or evidence.
2. The assessor fills in four columns, in any spreadsheet:

| Column | Values | Effect |
| --- | --- | --- |
| `decision` | `confirm` | The finding is real: its confidence becomes high |
| | `false-positive` | Scores 0, left out of the CBOM, listed as dismissed at the end of the report |
| | `accept-risk` | Scored as usual and marked "risk accepted" in the report and plan |
| `exposure` | `external`, `internal`, `offline` | Replaces the asset's exposure for this finding only |
| `note`, `reviewer` | free text | Shown in the report and kept in the bundle |

3. `apply-review` checks the original scan again and writes a new bundle with the decisions applied and the sheet included as `reviews.csv`. Its manifest names the original as its parent (bundle ID and manifest hash). The original is never changed, and both bundles verify on their own.
4. `scan --reviews` carries the decisions forward to a fresh scan. It matches by finding ID and reports any rows that no longer match (fixed or moved code).

Finding IDs come from the rule, the file and the text of the matching line, not its line number. So an ID survives code moving up or down a file, and repeats of the same line in one file are told apart by order.

Malformed sheets are refused with the row number: an unknown decision or exposure, or a finding listed twice. `apply-review` also refuses rows that name findings not in the scan.

### Signed sign-off and the two-person rule

The `reviewer` column is free text, so on its own anyone could type a name. Each person who made decisions can sign the sheet with their own ML-DSA-65 key:

```bash
qr sign-review scan-out review.csv --name "R. Okafor" --key ~/.qready/okafor.key --out okafor.json
```

```bash
qr sign-review scan-out review.csv --name "M. Hughes" --role checker --key ~/.qready/hughes.key --out hughes.json
```

```bash
qr apply-review scan-out review.csv --signoff okafor.json --signoff hughes.json --out scan-reviewed
```

- A sign-off binds the signer's name to one scan (bundle ID and manifest hash), to the exact sheet (SHA-384) and, for a reviewer, to the findings whose `reviewer` cell names them. Editing the sheet after signing, or applying the sign-off to another scan, is refused.
- Given any `--signoff` (or `--require-signoff`), `apply-review` refuses the review unless every decision is signed for by the person named in its row.
- **Two-person rule:** a decision that lowers risk (`false-positive` or `accept-risk`) on a Critical or High finding also needs someone else to sign as `checker`, with a different name and a different key. Confirming a finding needs only its reviewer.
- `--roster roster.json` pins names to keys: `{"reviewers": [{"name": "R. Okafor", "public_key": "<base64>"}]}`. The public key is in each sign-off. A name not on the roster, or signed with another key, is refused.
- The sign-offs go into the reviewed bundle as `signoffs.json`, covered by its signed manifest. The manifest records each signer's name, role and key ID, and the report says who signed.
- Certification checks the sign-offs again from the bundle. In QRbD v0.9 the result is an advisory check at level 2: the assessor and panel see it, but it does not change the level. It is proposed as a level 2 requirement for v1.0. Unsigned reviews still work as before.


## QRbD certification

Q-Ready's scans are the evidence. This part is the independent proof: a named assessor checks the evidence against the five QRbD levels, a separate panel decides, and the certificate goes on a public register that buyers can check and that surveillance keeps current.

It implements **QRbD v0.9**, a consultation draft of the standard ([read it](https://claude.ai/artifact/JfT4ecN8Yu5UThDSfLRkR4)). Assessments and certificates record `"standard": "QRbD v0.9 (consultation draft)"`. The standard marks each requirement the tool checks with **[Q-Ready]**; the rest are for the assessor. QRbD is not recognised by any government or accreditation body.

```bash
# 1. Applicant: one signed, reviewed bundle per product in scope, plus an application (see examples/qrbd/application.json)
qr scan examples/qrbd/fieldlink --asset FieldLink --impact 4 --secrecy-years 15 --exposure external --out fl-scan
qr review-sheet fl-scan --out sheet.csv     # review every finding, then:
qr apply-review fl-scan sheet.csv --out fl-reviewed

# 2. Assessor: verify the evidence, check each level, rescan a sample; signs with the assessor key
qr assess examples/qrbd/application.json --bundle fl-reviewed --assessor "R. Okafor" \
   --resample fl-reviewed=examples/qrbd/fieldlink --out assessment.json

# 3. Panel (never the assessor): approve or refuse; an approval is signed with the issuer key
qr certify assessment.json --assessor-pub ~/.qready/assessor_mldsa65.pub --panel "M. Hughes" \
   --decision approve --out certificate.json

# 4. Publish, check, verify
qr register publish certificate.json --register register/
qr register status QRBD-2026-9366A3072C --register register/
qr register verify --register register/ --issuer-pub ~/.qready/issuer_mldsa65.pub

# 5. Surveillance: compare a fresh scan with the certified baseline (at least every 90 days)
qr surveil QRBD-2026-9366A3072C --bundle fl-rescan --register register/

# Appeal a refusal within 30 days, before a panel with no member from the refusal
qr certify assessment.json --assessor-pub ~/.qready/assessor_mldsa65.pub --panel "J. Adeyemi" \
   --decision approve --appeal-of refusal.json --out certificate.json

# Withdraw a certificate for good (false evidence, or surveillance refused)
qr register withdraw QRBD-2026-9366A3072C --reason "Evidence found to be false" --register register/
```

What each level needs from the evidence (QRbD v0.9 section 4, checked automatically):

| Level | Checks |
|---|---|
| 1 Aware | Named owner; policy reference; signed evidence for every product in scope; evidence no more than 90 days old |
| 2 Inventoried | Every finding reviewed, with the reviewer named; data classes with a secrecy life; risk scored with the longest of them; the assessor's sample rescan finds nothing the evidence missed |
| 3 Agile | Crypto abstraction evidenced; an algorithm swap tested in the last 12 months; hybrid or PQC key exchange on every external interface |
| 4 Migrated | No Critical or High use left on quantum-broken or unknown crypto, unless a legacy exception names it and ends by 2031 |
| 5 Quantum-native | No broken or unknown crypto at all, counting declared binary or firmware components with no evidence of their own as unknown; enrolled in surveillance; every supplier certified at level 4+ on the register |

Rules the tool enforces:
- **Conflict of interest.** Anyone listed as an adviser to the applicant in the previous 24 months cannot assess or sit on the panel, and the panel member cannot be the assessor.
- **No level inflation.** The panel cannot award a level above what the signed assessment found. Edit the assessment and its signature fails.
- **Refusals list the gaps** and are never published.
- **Appeals (v0.9 6.6).** `certify --appeal-of REFUSAL.json` checks that the refusal carries the issuer's signature and names the same applicant. The appeal must be decided within 30 days, and by a panel member who was not on the refusal. The new decision records the refusal it answers.
- **Surveillance.** A new Critical, quantum-broken finding not in the certified baseline opens a 90-day fix window. If it is still there after the window, the next surveillance run suspends the certificate. A clean rescan closes the window or reinstates the certificate. Status shows `overdue` once the window has passed, even before that run. Every run is recorded on the register, including one that finds nothing new (`surveyed`).
- **Fresh evidence (v0.9 7.4).** A certificate whose latest evidence is more than 120 days old counts as `suspended` ("no fresh evidence since ..."), with no register entry needed. A clean rescan reinstates it. A rescan that shows a new critical weakness records the suspension.
- **Withdrawal (v0.9 7.5).** `register withdraw` needs a reason and is final: a withdrawn certificate cannot be surveyed or reinstated.
- **Disclosed exceptions (v0.9 8.3).** A certificate states how many legacy exceptions are in force and when the last one ends. An assessment records the risk-model version it used (Annex B.3).
- **Binary components (v0.9 5.3).** The application can list `"binary_components": [{"name", "product", "evidence", "sha384"}]`. A component counts as unknown cryptography, and blocks level 5, until `evidence` names a bundle in the assessment. If the component gives the SHA-384 of its shipped image, that bundle must have scanned exactly that file (it is listed in the bundle's signed `binaries.json`) and read all of it: an image with a partition Q-Ready could not open still counts as unknown.
- **Tamper-evident register.** `register.jsonl` is append-only. Each entry is signed with ML-DSA-65 and holds the hash of the one before it. Changing, reordering or removing an entry breaks `register verify`, and only the register's own issuer key can add to it. `index.html` is the public view: holder, scope, level, dates and status.

Certificates are valid for two years. Assessments, certificates and register entries are JSON. Each carries its signer's role, key ID and public key, and is checked against a key you pin.

The example applicant in `examples/qrbd` is fictional. Its FieldLink product uses hybrid ML-KEM key exchange and ML-DSA signing, with one RSA export under a legacy exception to 2029. It reaches level 4. `python3 examples/qrbd/make_samples.py OUT` rebuilds `examples/qrbd/sample/` (the assessment, certificate, a refusal, and a register with a routine surveillance run and a fix window) through the real commands.

### Supply-chain view for primes

A prime running a QRbD programme sees all its suppliers at once. The programme file (see `examples/qrbd/sample/supply-chain/programme.json`) holds the dated level requirements and the supplier tree. For each supplier it gives what they supply, how critical that is (1 to 5) and the certificate they claim.

```bash
qr supply-chain programme.json --register register/ --issuer-pub issuer.pub \
   --bundle S1=fieldlink-reviewed --out kestrel-view
```

It verifies the register first and refuses one that fails. It then writes `supply-chain.pdf`, `supply-chain.json` and `suppliers.csv`:
- **Each supplier's standing.** Its certificate status on the register, and whether the certificate's scope covers what it supplies. A certificate counts only while active or in a fix window.
- **Effective level.** A supplier's own level, capped by the weakest supplier beneath it (QRbD principle 6), naming the sub-supplier that holds it back.
- **Standing against the requirement in force and the next one.** Each supplier is non-compliant, at risk (next deadline within 12 months), behind plan, or meets the requirement. The view also gives a readiness figure for the whole programme, weighted by criticality.
- **One line of actions per supplier, most urgent first.** This covers suspended or overdue certificates, missing or unregistered certificates, scope gaps, levels below target, sub-supplier limits, open fix windows, and expiry within 180 days or before the next deadline.
- **Shared cryptography.** From bundles suppliers chose to share: which quantum-broken algorithms recur across suppliers, so one migration pattern can be agreed for the programme.

- **No-cryptography exemption.** A supplier that holds no cryptography, such as a paper-based logistics firm, can be marked with `"no_crypto": {"reason", "approved_by", "review_by"}`; all three are required. While the exemption applies, the supplier is shown as `exempt`. It does not cap the supplier above it and is left out of the readiness figure. The exemption lapses on its review date, or as soon as that supplier's shared Q-Ready evidence shows any cryptography. The supplier then counts in full and is flagged for re-approval. The level 5 supplier-tree check in `qr assess` (and the Q-Proof readiness check) applies the same rule: an exempt supplier needs no certificate, and a lapsed exemption counts in full.

The view names the register head it was built from, and the same inputs always give the same view.

`python3 examples/qrbd/supply_chain_demo.py OUT` builds a whole demo. Seven fictional suppliers are each scanned, reviewed, assessed, approved and published through the real commands. Harbour Radar's 2025 certificate stays valid only because SeaWatch is surveyed on fresh evidence every few months. One of those runs opens a fix window when its legacy RSA export becomes Critical, and the window closes once the export is gone. Kestrel's LinkBox then regresses into a fix window, and the demo ends with the prime's view. The output is in `examples/qrbd/sample/supply-chain/`.

## What it produces

| File | Contents |
|---|---|
| `report.pdf` | Summary by priority band, asset profile and method, migration order with prerequisites, top 25 findings |
| `findings.jsonl` | Every finding: rule, algorithm, parameters, location, file hash, snippet (at most 5 lines), scores under the early, central and late Q-Day scenarios |
| `cbom.json` | CycloneDX 1.6 CBOM: one cryptographic asset per algorithm, libraries as library components, unreadable content as a file component, each with every occurrence as evidence. A NIST quantum security level is given only where the parameter set is known. The tests validate it against the official CycloneDX 1.6 schema |
| `plan.json` | The migration plan: work items in order, each with its workstream, phase, prerequisites, what needs it, and why it moved up |
| `binaries.json` | Only when binaries were scanned: each file read, its SHA-384 and whether all of it could be read |
| `manifest.json` | SHA-384 hash of every file above |
| `manifest.sig` | ML-DSA-65 (FIPS 204) signature over the manifest |
| `collector.pub` | The collector's public key |

`qr verify` checks the signature and every hash, so any change after the scan is caught. Pass `--pubkey` to check against a key you trust rather than the one inside the folder.

### Migration order

The plan has one work item per algorithm and kind of change: rotate an exposed key, upgrade a library, replace a trust anchor (certificates, embedded public keys), change a protocol setting, change application code, change firmware, or investigate content the scan could not read. The phase comes from the score: Phase 1 for Critical and High, Phase 2 for Medium, Phase 3 to monitor. Three rules then decide what has to come first:

1. **Libraries first.** A library without post-quantum algorithms comes before the code, settings, certificates and firmware that use public-key cryptography through it.
2. **Trust anchors before what relies on them.** Certificates come before the TLS and SSH settings that present them and the code that checks signatures.
3. **The firmware update key first.** Devices must trust a post-quantum update-signing key, delivered by an update still signed the old way, before other firmware changes can be delivered safely.

A prerequisite moves up to the phase of the most urgent item that needs it, and the report says why ("moved up: needed first by ECDH (application code), Critical"). Within a phase, prerequisites come before what needs them, and otherwise the highest score comes first. Rotating an exposed key, investigating unread content, and replacing a hash or TLS version that is already broken need nothing first (except in firmware, where every fix travels through the update channel). Resistant items take no part.

### CI gate

```bash
qr gate scan-change --baseline scan-main --policy .qready/policy.json --out gate
```

`qr gate` is the secure-by-design check: run it on every pull request so new quantum-vulnerable cryptography is stopped before it merges, not found at the next assessment. It compares the change's signed scan with a signed baseline, usually the base branch, and exits 1 if the policy is broken:

- **new Critical or High use** (bands set by `fail_on_new`). It matches findings the same way as `qr progress`, so an edited line that keeps the same use is not new;
- **post-quantum use removed** (`fail_on_pq_removed`, on by default), which may be a rollback;
- **too many open** in a band (`max_open`, for example `{"Critical": 3}`), to ratchet a legacy product down.

An `allow` list accepts a named finding for a while. Each entry matches by `id` or `rule_id` (with an optional `path` glob) and must give a `reason`, `approved_by` and `expires`. An expired exception stops applying, and the gate says so. An exception that matched nothing is reported, so it can be removed. Findings in test code are ignored unless `ignore_tests` is false. With no baseline, every open finding counts, which suits a product that starts clean.

`gate.sarif` (SARIF 2.1.0) puts the findings into GitHub code scanning. Only what fails the gate is an `error`. Other findings are warnings or notes by band, and allowed findings are marked suppressed, with the reason. `examples/ci/qready-gate.yml` is a GitHub Actions workflow that scans the base branch and the change and uploads the SARIF. `examples/ci/policy.json` is a sample policy, and `python3 examples/ci/make_demo.py OUT` runs the gate on the Harbour Gateway scans: one regression fails, the same change passes with an approved exception, and a scan with no baseline fails on every open finding.

### Migration progress

```bash
qr progress --bundle scan-2026-03 --bundle scan-2026-06 --bundle scan-2026-09 --target 2027-12-31 --out progress
```

`qr progress` reads two or more signed scans of the same product, verifies each, and sorts them by date. Between each pair it matches findings by their stable ID:

- **fixed:** a quantum-vulnerable use in one scan and not the next;
- **new:** one that appeared (a regression);
- **edited but still there:** an ID gone and another arrived with the same rule, file and algorithm, so neither fixed nor new;
- **post-quantum added or removed:** resistant uses, counted apart. A removal is flagged, because it can mean a rollback.

It also tracks the migration plan's open work items, which are done once no finding of them is left. With `--target`, it projects when the Critical and High findings reach zero at the pace from the first scan to the last. The projection is a straight line, labelled as such, not a forecast. It says whether that is before the target and what pace the target needs. `progress.json` names every bundle it used, so the same bundles always give the same figures. `progress.pdf` has the verdict, a chart of findings by band at each scan, what changed between scans, new Critical and High findings, and the evidence used.

`python3 examples/progress/make_demo.py OUT` builds a fictional product, "Harbour Gateway", through four quarterly scans: fixes, one edited line that is not a fix, and one regression. `examples/progress/sample/` is its output.

## How it scores

P = I × V × U for each use, under three Q-Day scenarios (early 2030, central 2033, late 2037). This is the formula and test vectors in section 6 of the engineering spec, plus one confidence weight:

- V = base(quantum status) × exposure × confidence. Base values are: broken 1.0, unknown 0.7, weakened 0.4, resistant 0.05.
- Confidence: high and medium 1.0, low 0.4. Low confidence marks a type check or annotation rather than a key operation, so on the most exposed asset it falls from Critical to High. High and medium findings score exactly as in the spec. The risk model version is 2026.12.1.
- U = min(2, max(0, 1 + ((x + y) − z) / 5)).

P runs from 0 to 10. The bands are Critical (4 or more), High (2 to 3.99), Medium (1 to 1.99) and Low (below 1). The weights are a starting calibration, to be tuned against assessor decisions.

## What it detects

There are 111 rules covering Python (the `cryptography` package, PyCryptodome, `hashlib` and `ssl`), Java/Kotlin (the JCA names), Go (the standard library and `x/crypto/curve25519`), C/C++ (OpenSSL), JavaScript/TypeScript (Node `crypto` and WebCrypto) and C# (including keys taken from certificates), plus private keys committed to source. They cover RSA, ECC, ECDSA, ECDH, EdDSA, X25519, DH, DSA, MD5, SHA-1, SHA-256, AES, the classically broken RC4, DES and Triple DES, legacy TLS, and the post-quantum ML-KEM, ML-DSA and X25519MLKEM768. Signing and verifying both count: a verifier must move to a new algorithm too.

A private key counts only when key material follows its `BEGIN` line, whether in a file, split across string literals or C line continuations, or quoted in a comment; a parser's bare header constant, or a placeholder such as `XXXX`, is not a key. MD5 or SHA-1 given as the hash of an HMAC (`HMAC_Init_ex(..., EVP_md5(), ...)`, `hmac.new(key, msg, hashlib.sha1)`) is reported as HMAC-MD5 or HMAC-SHA-1, weakened rather than broken, because HMAC does not rely on collision resistance. In Java, a JCA signature name held in a constant (`"SHA256withRSA"`) is reported at medium confidence, since the call that uses it cannot be followed.

Third-party folders (`node_modules`, `vendor`, `third_party`) are left to the dependency scanner. Build output (`dist`, `build`, `target`) is skipped only when the source or build file it was made from sits beside it (`src`, `lib`, `pom.xml`, `setup.py` and the like), so a package delivered as built code is still read. Every folder left out is listed with the reason, in the terminal, the report and the signed manifest. Files under `test`, `tests`, `__tests__`, `testdata`, `fixtures`, `regress` and `t`, and test-named files, are labelled as tests. A certificate scanner reads PEM and DER certificates, and a binary scanner reads compiled code and firmware images (see below).

### Binaries and firmware

Source scanning cannot see code a supplier ships only as a binary, so `qr scan` also reads compiled files: shared libraries, executables, object files and firmware images, by extension or because the file is not text. Images, documents, fonts and certificate files are left to the other scanners. It looks for four kinds of evidence:

- **Algorithm constants.** Tables an implementation cannot do without: the AES S-box, SHA-256, SHA-512 and SHA-3 round constants, the P-256, P-384, P-521, secp256k1 and Curve25519/Ed25519 parameters, and the NTT roots of ML-KEM and ML-DSA. The NTT roots are computed from their definitions in every encoding common implementations use, and the tests check them against the tables published in the reference implementations. MD5 and SHA-1 are often compiled into instructions rather than tables, so they count when most of their constants are present. Constants survive stripping, so they find cryptography in firmware with no symbol table.
- **Library versions:** OpenSSL, LibreSSL, BoringSSL, mbed TLS, wolfSSL, GnuTLS, libgcrypt, liboqs. OpenSSL is scored against 3.5.0, the first release with ML-KEM and ML-DSA; for the others the version is reported for an assessor to check.
- **API names** left in symbol tables and strings, for example `RSA_sign`, `mbedtls_ecdh_calc_secret`, `wc_ecc_sign_hash`, `OQS_KEM_ml_kem_768_keypair` or the `X25519MLKEM768` TLS group, and DER algorithm identifiers (OIDs) outside any key or certificate.
- **SSH public keys.** `authorized_keys`, `known_hosts` and `*.pub` files (`qready/scanners/sshkeys.py`). A line counts only if it parses as an OpenSSH public key, with the algorithm and size read from the key blob itself (RSA modulus, RFC 4253; ECDSA curve, RFC 5656; Ed25519, RFC 8709), OpenSSH certificates and FIDO security-key types included. `@cert-authority` keys and the `cert-authority` option are reported as SSH certificate authorities; `@revoked` keys are not in use and are skipped. The key comment (usually `user@host`) is never copied; the evidence is the type, size and SHA256 fingerprint, which match `ssh-keygen -l`, a certificate's being the fingerprint of the key it certifies. Scans made before this scanner existed (the OpenSSH source review below among them) did not see these files.
- **OpenPGP keys.** Armored (`.asc`) and binary (`.gpg`, `.pgp`) public and secret keys and keyrings, apt repository keys included, and OpenPGP keys named `.key` or `.pub` (`qready/scanners/openpgp.py`). The packets are parsed as RFC 9580 defines them: every primary key and subkey with its algorithm (RSA, DSA and ElGamal sizes from their first MPI; ECDSA, ECDH and legacy EdDSA curves from their OIDs; X25519, X448, Ed25519, Ed448; and, as quantum-resistant, the ML-DSA and ML-KEM composites and SLH-DSA of draft-ietf-openpgp-pqc, plus GnuPG's own ML-KEM identifiers). The algorithm numbers agree in RFC 9580, the PQC draft, GnuPG's `openpgpdefs.h` and Sequoia's source. Signing or encryption comes from the key flags of the self-signatures, and the expiry from the newest self-signature; signatures are read, not verified. Fingerprints are computed as RFC 9580 defines them (v4 SHA-1, v5 and v6 SHA-256). A secret key is reported as exposed private key material, passphrase-protected or not, without reading its secret part; user IDs (names and email addresses) are never copied. Checked against GnuPG 2.4.4 (41 keys: RSA, DSA, ElGamal, NIST P-256/384/521, brainpool, secp256k1, Ed25519/X25519, Ed448/X448 v5 keys, secret keys, a binary keyring; and expiry for 43 keys) and Sequoia (96 keys, v4 and v6: RSA, NIST curves, Ed25519, Ed448, ML-DSA-65+Ed25519, ML-DSA-87+Ed448, SLH-DSA-SHAKE-128s/128f/256s, ML-KEM-768+X25519, ML-KEM-1024+X448). Every algorithm, fingerprint, size, capability and expiry matched. The test keys and what each tool reported for them are in `tests/fixtures/openpgp`.
- **Certificates and keys inside configuration.** YAML, JSON, TOML, INI, `.env`, `.properties`, Terraform/HCL, XML and template files, and kubeconfig files (`qready/scanners/embedded.py`): inline PEM blocks (Helm values, JSON strings with `\n` escapes), base64-encoded PEM (Kubernetes Secrets and ConfigMaps under `tls.crt`, `tls.key`, `ca.crt`; kubeconfig `certificate-authority-data`, `client-certificate-data`, `client-key-data`) and base64 DER certificates (SAML and XML-DSig `X509Certificate`, wrapped or not, and JSON settings). Each certificate is reported like a certificate file, with the setting it sits under (for a list item, the list's key); a public key as `qr.pki.public-key`; a private key as `qr.pki.private-key`, parsed in memory only to name its algorithm and key_id (an encrypted one by its header alone), never copied. Plain `RSA`/`EC`/`DSA`/`OPENSSH PRIVATE KEY` blocks stay with the any-file rules, so nothing is counted twice; symbolic links are not followed, as everywhere. Checked against files `kubectl` v1.38.0 wrote itself (`create secret tls`, `create secret generic`, `create configmap`, `config set-cluster/set-credentials --embed-certs`), whose key IDs matched `openssl`'s, and against python3-saml's test data: all 34 certificates in its 14 metadata files and all 16 in its 11 JSON settings files, matched by key ID with an independent XML and JSON parse.
- **Java keystores and PKCS#12 files.** JKS and JCEKS (`.jks`, `.jceks`, `.keystore`, `.truststore`, `cacerts`, or any file by its magic number) and PKCS#12 (`.p12`, `.pfx`, or by content), read without their passwords (`qready/scanners/keystore.py`). JKS and JCEKS are read as OpenJDK's `JavaKeyStore` and `JceKeyStore` write them: trusted certificates and the certificate chains of private-key entries are in the clear; JCEKS secret-key entries (serialized `SealedObject`s) are skipped with a reader of the Java serialization format, so the entries after them are read too. PKCS#12 is walked as DER or BER (`qready/scanners/der.py`): certificate bags in the clear are read, and an encrypted part, which needs the password, is reported as `qr.pki.keystore-locked` (to investigate) when no certificate could be read. A private key in a keystore takes its certificate's algorithm and key_id (for PKCS#12, through `localKeyId`) and is reported as `qr.pki.keystore-key`: kept where keys are meant to be kept, encrypted, so it moves with its certificate rather than counting as exposed; an unencrypted PKCS#12 key bag is `qr.pki.private-key`, exposed. No key's bytes are kept; aliases with `@` are not shown. The integrity digest and MAC need the password and are not checked. Checked against `keytool` (OpenJDK 25): the same certificates (by key ID) and private-key entries for JKS, JCEKS and PKCS#12 stores with RSA, ECDSA, Ed25519, ML-DSA-65 and ML-KEM-768 keys, for this system's Java trust store (`cacerts`, 120 certificates) and for all 15 of Apache Tomcat's test keystores; and against `openssl pkcs12` for OpenSSL's PKCS#12 files (default, legacy, unencrypted, certificates in the clear) and for BER re-encodings of them that OpenSSL accepts with their MAC.
- **Code signatures.** Authenticode signatures on Windows executables and libraries (any PE file, found by its headers, also inside archives and firmware), Windows catalog files (`.cat`), and JAR signatures (`META-INF/NAME.SF` with its `.RSA`, `.DSA` or `.EC` block) are reported as `qr.sign.authenticode` and `qr.sign.jar` (`qready/scanners/codesign.py`), with the signer's key algorithm, key ID and certificate expiry, the digests (Authenticode: the file's and the signature's; JAR: the manifest's and the signature's), and whether the signature is timestamped (RFC 3161 or a countersignature), with the timestamp authority's key. Nested Authenticode signatures are reported as signatures of their own. An MD5 or SHA-1 digest is also reported as `qr.sign.weak-digest`. Each signer's certificate is on the certificate horizon (`/api/certificates`), with its subject and last valid day. The PE certificate table is read as osslsigncode reads it, and the signature's bytes are not searched again for certificates and algorithm OIDs, so a signed file's certificates are counted once, as its signer. The block file's extension does not say the algorithm (OpenJDK puts EdDSA in `.EC` and ML-DSA in `.DSA`), so the signer's certificate does. Signatures are read, not verified. Checked against `osslsigncode verify` 2.8 (the same digests, signer serial number, signer expiry and timestamp for all 15 Microsoft-signed executables and libraries in the Win32-OpenSSH release, its catalog, and RSA and ECDSA signatures with SHA-1, SHA-256 and SHA-384, nested and timestamped) and `jarsigner -verify` (OpenJDK 25: the same signers and manifest digests for RSA, ECDSA, Ed25519, SHA-1 and two-signer JARs, and Bouncy Castle's signed `bcprov-jdk18on-1.80.jar`, DSA-2048 with an RFC 3161 timestamp). OpenJDK 25's `jarsigner` cannot yet sign with ML-DSA ("Cannot extract digest algorithm"), so no ML-DSA JAR was checked.
- **Android APK signatures.** All four signing schemes are read (`qready/scanners/codesign.py`) and reported as `qr.sign.apk`: v1 (the JAR signature in `META-INF`, in an APK or any ZIP file with an `AndroidManifest.xml`), APK Signature Schemes v2, v3 and v3.1 (the "APK Sig Block 42" block before the ZIP central directory) and v4 (the separate `NAME.apk.idsig` file). The layouts are AOSP's apksig 35.0.2 (`ApkUtilsLite`, `V2SchemeVerifier`, `V3SchemeVerifier`, `V4Signature`). Each signature gives the signer's key, key ID and certificate expiry, the signature algorithm (from the algorithm IDs in `SignatureAlgorithm`), the API levels a v3 signer declares, and whether it carries a proof of key rotation. APK signatures carry no timestamp, and apksigner accepts a signer whose certificate has expired (checked with a certificate that expired in 2020), so no timestamp is claimed and APK signers are not put on the certificate horizon. An APK signed with one of AOSP's test keys (testkey, platform, shared, media, networkstack: their private keys are published with the Android source) is also reported as `qr.sign.apk-test-key`; the five certificates are the same in the aosp-mirror/platform_build repository and in Ubuntu's android-platform-build 10.0.0+r36 source. Checked against `apksigner verify` (Ubuntu's 31.0.2): the same schemes and signer keys at API levels 21-23, 24-27 and 28 on, v4 included, for RSA-2048, RSA-3072, ECDSA P-256, DSA-2048, v2-only, expired-certificate and key-rotation APKs, and for the three APKs published in the Appium npm packages `appium-uiautomator2-server` 11.10.10 and `io.appium.settings` 9.2.37 (two signed with AOSP's testkey, one with an Android debug key). No v3.1 signature was checked: this apksigner does not write one.
- **DNSSEC keys and signatures.** DNS zone files (`*.zone`, `*.signed`, `*.db`, `db.*`), BIND key files (`K<zone>.+<algorithm>+<key tag>.key` and `.private`), DS sets (`dsset-*`, `keyset-*`, `*.ds`) and trust anchor files (`root.key`, `*.anchor`) are read (`qready/scanners/dnssec.py`) as DNS master files: comments, quoted strings, records continued in parentheses, records that take the owner of the one before, and `$ORIGIN`, `@` and relative names, which are made absolute. DNSKEY and CDNSKEY records are `qr.dnssec.dnskey`, with the zone, the role (key-signing or zone-signing key, from the flags), the algorithm and the key tag; the public key is decoded so the finding has its size or curve and its key ID. DS and CDS records are `qr.dnssec.ds`, and each zone's RRSIGs are summarised per signing key as `qr.dnssec.rrsig`, with how many there are and when they expire (and whether any already have). Each DS record and signature is linked to the key it names (zone, algorithm and key tag) when the same scan finds it, so the key inventory shows one DNSSEC key with its DS record and signatures. A BIND `.private` file is `qr.dnssec.private-key` and goes to the migration plan's rotate-key work; only its `Algorithm:` line is read, never the key. Keys and DS records that use MD5 or SHA-1 (RSAMD5, DSA, RSASHA1 and their NSEC3 variants, and SHA-1 DS digests) are also `qr.dnssec.weak-digest`. Algorithm numbers, names and recommendations are IANA's (the "DNS Security Algorithm Numbers" registry, updated 2026-12-03, and the DS "Digest Algorithms" registry, updated 2026-01-13): a finding notes where IANA says an algorithm MUST NOT or is NOT RECOMMENDED for signing, or a DS digest MUST NOT be used for delegation (SHA-1, after RFC 9905 deprecated RSASHA1 and RSASHA1-NSEC3-SHA1; ECC-GOST, retired by RFC 9906). Every registered algorithm but two is RSA, DSA, Diffie-Hellman or elliptic-curve (ECDSA, EdDSA, GOST R 34.10-2001 and -2012, SM2), so quantum-vulnerable. The two are post-quantum and registered from Internet-Drafts, which their findings say: ML-DSA-44 (18, draft-westerbaan-dnssec-mldsa-03), whose key is decoded as dnspython 2.9.2 decodes it, and MTL-ML-DSA-44 (19, draft-kaizer-dnsop-ml-dsa-mtl-dnssec-05), whose key is not decoded. An unregistered number is unknown. The record layouts are RFC 4034's. Signatures are read, not verified. Checked against dnspython 2.9.2 (key tag and decoded public key, 15 of 15 the same, and the same key tags BIND and ldns put in each file name) for keys made with BIND 9.18.39 (RSASHA1, NSEC3RSASHA1, RSASHA256, RSASHA512, ECDSA P-256 and P-384, Ed25519, Ed448) and ldns (RSAMD5, DSA, DSA-NSEC3-SHA1); against dnspython's zone parser for a zone signed with `dnssec-signzone` (each signing key's RRSIG count and expiry times the same), which `dnssec-verify` reports fully signed; for an ML-DSA-44 zone signed with dnspython, whose signatures dnspython validates (key tag 25634); and against the root zone's trust anchors in Ubuntu's `dns-root-data` package (2024071801), where the scan reads key tags 20326 and 38696, both RSASHA256, and dnspython's DS for each key equals the published `root.ds`.
- **Sigstore signatures: cosign, npm provenance and PyPI attestations.** Sigstore bundles (`*.sigstore.json`, `*.sigstore`, `*.bundle`, versions 0.1 to 0.3), the attestations npm serves for a package version (`registry.npmjs.org/-/npm/v1/attestations/<package>@<version>`) and PyPI's PEP 740 provenance and `.attestation` files are read (`qready/scanners/sigstore.py`, following Sigstore's protobuf-specs) and reported as `qr.sign.sigstore`. Each gives the bundle version, the signer, whether it signs a message or a DSSE envelope (with the in-toto predicate type and subject), the Rekor log index and integrated time, and any RFC 3161 timestamps. A keyless signature's signer is its Fulcio certificate: its key, the identity in its Subject Alternative Name, the OIDC issuer and source repository from Fulcio's extensions (`docs/oid-info.md` in sigstore/fulcio), and its validity window. That certificate lasts minutes and the transparency log is what dates the signature, so it is not counted as a certificate deadline. A bundle signed with one's own key names the key by a hint: cosign's hint is the SHA-256 of the key, so the signature is linked to the key when the same scan finds it (PEM keys in `.pub` and `.pem` files, such as `cosign.pub`, are now read as keys). npm's publish attestations name one of the two ECDSA P-256 registry keys listed at `registry.npmjs.org/-/npm/v1/keys`. A bundle's base64 certificates are not reported again as configuration. Signatures are read, not verified. Checked against sigstore-python 4.6.0 (signing certificate key, Rekor log index and integrated time, key hint: 8 of 8 the same) for npm's attestations of `sigstore` 3.0.0, `@sigstore/cli` 0.9.0 and `semver` 7.7.3 (bundles 0.2 and 0.3) and PyPI's provenance for both `sigstore` 4.6.0 files; against OpenSSL for each Fulcio identity (5 of 5); against `ssh-keygen -lf` for npm's key hints; and against cosign v3.1.7 for bundles it signed with ECDSA P-256 and P-384, RSA-3072 and Ed25519 keys (cosign verifies the first three; it writes the Ed25519 bundle with an empty digest and then refuses it, and OpenSSL verifies that signature).
- **OpenPGP signatures: releases, APT repositories and RPM packages.** Signatures that stand on their own are read (`qready/scanners/pgpsig.py`) and reported as `qr.sign.openpgp`: detached signatures (`.sig`, `.asc`), clearsigned files and APT repository files (`InRelease`, `Release.gpg`). RPM packages' signatures (the signature header's tags 267, 268, 1002 and 1005, and the OPENPGP tag 278, a list of base64 packets, in newer rpm source) are `qr.sign.rpm`. Each gives the signature's version (3, 4 or 6), public-key algorithm, hash, type, issuer fingerprint or key ID, and creation and expiry times; v4 and v6 packets are read as Sequoia reads them, the numbers are GnuPG's `openpgpdefs.h` and Sequoia's, and RPM's layout is rpm's own source (`lib/header.c`, `lib/rpmlead.c`, `lib/rpmvs.cc`, `rpmtag.h`). A signature does not say its key's size or curve, so each one is linked to its signer's key when the same scan finds that key (by fingerprint, or by key ID: the low 64 bits of a v4 fingerprint, the high 64 of a v6 one), and then takes that key's key ID, algorithm and size; apt keyrings, `.asc` keys, Apache `KEYS` files and `RPM-GPG-KEY-*` files are all read as keys. MD5 and SHA-1 digests are also `qr.sign.weak-digest`; ML-DSA and SLH-DSA signatures count as quantum-resistant. Signatures are read, not verified. Checked against `gpg --list-packets` (GnuPG 2.4.4: version, algorithm, hash, type, issuer key ID and fingerprint, and creation time, all the same) for Ubuntu 24.04's `InRelease` and `Release.gpg` (RSA-4096, linked to `ubuntu-archive-keyring.gpg`; `gpgv` reports a good signature by the same key), Node.js's `SHASUMS256.txt.asc` and `.sig`, Apache httpd 2.4.62's `.asc` (RSA-4096, linked through Apache's `KEYS` file), and RSA-3072, RSA with SHA-1, DSA-2048, Ed25519 and ECDSA P-256 and P-384 signatures made with GnuPG; against Sequoia (pysequoia 0.1.37) for v6 Ed25519 and ML-DSA-65+Ed25519 signatures; and against `rpm` 4.18.2 (algorithm, hash, key ID and time) for three Microsoft packages from packages.microsoft.com (RSA-2048, linked to `microsoft.asc`) and for packages signed with rpmsign by RSA, EdDSA and DSA keys, which `rpmkeys -Kv` verifies.
- **Post-quantum certificate keys.** A certificate's key is named from its OID where the `cryptography` library cannot load it, so SLH-DSA (all twelve parameter sets), ML-DSA-44/65/87 and ML-KEM-512/768/1024 certificates, and the pre-hash HashML-DSA and HashSLH-DSA ones, are named with their parameter set and counted as quantum-resistant; the OIDs are NIST's (Computer Security Objects Register, `nistAlgorithms` 2.16.840.1.101.3.4: signatures .3.17–46, KEMs .4.1–3). The key ID is taken from the certificate's own SubjectPublicKeyInfo bytes, so it needs no library support. This also fixed X448 keys, which were labelled X25519, and certificates the library cannot load (an SLH-DSA certificate file, or one inside firmware), which made the whole scan fail.
- **DSA and ElGamal** now count as quantum-vulnerable finite-field public keys, which they always were. Before, DSA findings (from SSH keys and configuration, for example) were filed in the migration plan as "not public-key". They are not given NIST IR 8547's 2030/2035 dates. DSA is "no longer approved for digital signature generation" (FIPS 186-5, 2023-02-03, Appendix E), and ElGamal is not in NIST's approved list (SP 800-131A). Both count as already disallowed.
- **JSON Web Keys.** JWK and JWK Set files such as `.well-known/jwks.json`, and JWKs embedded in other `.json`, `.jwk` and `.jwks` files (`qready/scanners/jwk.py`, RFC 7517/7518). Sizes come from the key material: the RSA modulus, the EC curve with coordinates of that curve's length (P-256/384/521, secp256k1), the OKP curve (Ed25519, Ed448, X25519, X448, RFC 8037), and ML-DSA-44/65/87 keys of the AKP type (post-quantum, public key length checked against FIPS 204). `alg` and `use` decide signature, encryption or key agreement; a JWE `epk` is an ECDH key. A key holding private material (`d`, `priv`, or a symmetric `k`) is reported as an exposed private key to rotate, without its value. A key repeated in a file counts once. The evidence carries the RFC 7638 thumbprint (none for symmetric keys, whose thumbprint is a hash of the secret) and leaves out a `kid` that holds an email address. Checked against the `jwcrypto` library for every key type, against RFC 7638's example thumbprint, and against all 33 files of the RFC 7520 JOSE Cookbook (41 distinct keys, the same as `jwcrypto` finds).
- **Embedded keys and certificates.** PEM and DER certificates and public keys, and PEM private keys with a key body (a parser's bare header string is not a key). A public key in firmware often verifies updates or secure boot, so its fix hint says what a forged signature would let an attacker do. A private key in firmware is shared by every device that runs it. Of a private key only its header line is kept; the key is parsed in memory only to name its algorithm and size.

It opens the containers firmware ships in: zip, tar, gzip, xz/LZMA, bzip2, U-Boot uImage, cpio, Intel HEX and Motorola S-record, and compressed streams found inside a raw flash image. A finding's location shows the path through them, for example `rc7-update-4.2.zip!/rc7-4.2.img!/@0x3040` (the gzip stream at offset 0x3040 of the image). What it cannot open (SquashFS, CramFS, UBI, or data that looks encrypted) becomes an `unchecked content` finding with unknown status, so a gap in coverage shows in the report instead of passing as clean. Each scan writes `binaries.json`, signed with the rest of the bundle, listing every binary read, its SHA-384, how many members were unpacked and whether all of it could be read.

One finding is made per rule per file. A constant table or symbol shows that an algorithm is implemented in that file, not that the product calls it, so the fix hint says to find the calling code. Use `--component-kind firmware` (5 years to migrate) or `hardware` (10) so the score reflects how long a device in the field takes to change.

Tested against the system's OpenSSL 3.0.13 and GnuTLS 3.8.3 libraries and the `cryptography` package's bundled OpenSSL 4.0.2 (which has ML-KEM, ML-DSA and SLH-DSA): every finding was a real use, and `/bin/ls` gave none. GnuTLS turned out to have ten private keys built in, which the scanner reported (it also skipped the bare header strings GnuTLS's PEM parser uses). `examples/firmware/build_image.py` builds a fictional update package for a fictional vendor; `examples/firmware/sample/` is its signed scan (the image itself is not kept, because it holds a generated private key).

### Dependencies

A dependency scanner reads `requirements*.txt`, `pyproject.toml` (PEP 621 and Poetry), `package.json`, `go.mod`, `pom.xml`, `build.gradle(.kts)` and `Cargo.toml`. A dependency is not a use, so its findings are low confidence. It reports two things:

- **Upgrade needed:** a library that gained post-quantum support in a known version, but whose declared version allows an older one, or isn't pinned. These versions were checked against each project's changelog, API file or release tags in December 2026:

| Package | Post-quantum from | What it adds |
| --- | --- | --- |
| `cryptography` (PyPI) | 48.0.0 | ML-KEM and ML-DSA in the published wheels |
| `paramiko` (PyPI) | 5.1.0 | `mlkem768x25519-sha256` SSH key exchange |
| Go toolchain (`go` line in `go.mod`) | 1.24 | `crypto/mlkem` and the `X25519MLKEM768` TLS key exchange |

- **Classical only:** a library that implements only classical public-key cryptography. These are packages named after RSA or a curve (`rsa`, `ecdsa`, `elliptic`, `node-rsa`, `p256`, `x25519-dalek`, ...) and JOSE/JWT libraries, since JOSE has no standard post-quantum algorithm yet.

On paramiko this finds a real gap: the project ships an ML-KEM key exchange but still declares `cryptography>=3.3`.

#### Lockfiles and transitive dependencies

Lockfiles give the version actually installed, and the packages nobody declared. Read: `package-lock.json` and `npm-shrinkwrap.json` (v1 to v3), `yarn.lock` (v1 and Berry), `pnpm-lock.yaml`, `poetry.lock`, `uv.lock`, `Pipfile.lock` (and `Pipfile` as a manifest), `Cargo.lock`, `go.sum` and `gradle.lockfile`. Lockfiles up to 64 MB are read.

| Finding | When | Confidence |
| --- | --- | --- |
| `qr.dep.pq-upgrade-locked` | The lockfile installs a version below the first post-quantum release | medium |
| `qr.dep.classical-transitive` | A classical-only library is in the lockfile but not declared in the manifest beside it | low |
| `qr.dep.classical-locked` | The same, but there is no manifest beside the lockfile, so direct and transitive cannot be told apart | low |

- Libraries declared in the manifest are reported once, from the manifest.
- Go requirements marked `// indirect` count as transitive.
- The project's own packages are skipped: workspace and path crates in `Cargo.lock`, and editable or local packages in `uv.lock`.

Checked against real lockfiles:
- an npm v3 lockfile generated from the registry (347 packages): it found exactly the two classical-only packages, `elliptic` and `jose`, both transitive;
- HashiCorp Vault's nested Go modules: `golang-jwt` is direct in the root module and transitive in the nested ones;
- the RustCrypto `rsa` crate and Flask: nothing to report.

### Live endpoints

`--endpoint tls://host:443` or `--endpoint ssh://host:22` (repeatable) asks a running server which key exchange it uses. A folder is optional, so `qr scan --endpoint tls://example.internal:443 --asset ... --out ...` probes only. Probe only systems you own or are authorised to test.

- **TLS:** one TLS 1.3 ClientHello offering the hybrid X25519MLKEM768, with a real key share, and the classical X25519, P-256 and P-384. The ServerHello, or a HelloRetryRequest, shows the server's pick. Hybrid is resistant; a classical pick is broken; a server that only does TLS 1.2 is broken.
- **SSH:** reads the server's KEXINIT, which is sent in clear before any key exchange. It reports whether a hybrid key exchange is accepted and whether a classical fallback still is. The client's order picks the algorithm (RFC 4253), so the server's order is not scored. Host key algorithms are reported too.

The probe sends one message, reads one reply and disconnects, with no credentials and no completed handshake. Tested against a local OpenSSL 3.5 TLS server (hybrid, P-256 only and TLS 1.2 only) and a local paramiko 5.1.0 SSH server.

### Configuration files

A configuration scanner reads the settings that decide key exchange whatever the code does:

| File | Settings read |
| --- | --- |
| `sshd_config`, `sshd_config.d/*.conf` | `KexAlgorithms` (with `+`, `-` and `^`), `HostKey` |
| `ssh_config`, `ssh_config.d/*.conf`, `~/.ssh/config` | `KexAlgorithms` |
| nginx | `ssl_protocols`, `ssl_ecdh_curve`, `ssl_ciphers`, `proxy_ssl_ciphers`, `ssl_conf_command Groups`, `CipherString` or `MinProtocol` |
| Apache httpd | `SSLProtocol`, `SSLCipherSuite`, `SSLProxyCipherSuite`, `SSLOpenSSLConfCmd Curves`, `Groups`, `CipherString` or `MinProtocol` |
| HAProxy | `ssl-default-bind-ciphers`, `ssl-default-server-ciphers`, `ciphers` on `bind` and `server` lines, `ssl-min-ver`, `force-tlsv13` |
| `openssl.cnf` | `Groups`, `Curves`, `MinProtocol`, `CipherString` |
| strongSwan `swanctl.conf`, `swanctl/conf.d/*.conf` | `connections.<name>.proposals`, `children.<name>.esp_proposals` and `ah_proposals` |
| strongSwan `ipsec.conf` | `ike=` and `esp=` in each `conn`, with `%default` and `also=` |
| WireGuard (`wg0.conf` and other files with `[Interface]` or `[Peer]` and a key) | `PrivateKey`, `PublicKey`, `PresharedKey` |
| Postfix `main.cf` and `master.cf` | `tls_eecdh_auto_curves`, `tls_ffdhe_auto_groups`, `tls_config_file`, `smtpd_tls_security_level`, `smtpd_tls_protocols`, `smtpd_tls_mandatory_protocols`, `smtpd_tls_wrappermode`, `smtp_tls_security_level`, `smtp_tls_protocols`, `smtp_tls_mandatory_protocols`, `compatibility_level`, and `-o` overrides in `master.cf` |
| Dovecot `dovecot.conf` and the files it includes | `ssl`, `ssl_curve_list`, `ssl_min_protocol`, `ssl_cipher_list`, `ssl_server_dh_file` (2.4) or `ssl_dh` (2.3), in the top level and in `local`, `remote`, `protocol`, `service` (2.4) and `ssl_server` (2.4) blocks |
| PostgreSQL `postgresql.conf`, the files it includes and `postgresql.auto.conf` | `ssl`, `ssl_groups` (18 and later) or `ssl_ecdh_curve`, `ssl_min_protocol_version`, `ssl_max_protocol_version`, `ssl_ciphers` |
| Redis and Valkey `redis.conf`, `valkey.conf` and the files they include | `tls-port`, `tls-groups` (Redis 8.12 and later, Valkey 9.2.2 and later), `tls-protocols`, `tls-ciphers` |
| lighttpd `lighttpd*.conf` and the files they include | `ssl.openssl.ssl-conf-cmd` (`Groups`, `Curves`, `ECDHParameters`, `MinProtocol`, `MaxProtocol`, `Protocol`, `CipherString`), `ssl.cipher-list`, `ssl.ec-curve` |
| OpenVPN (`*.ovpn`, and `*.conf` files with `dev tun` or `dev tap` and an OpenVPN option, or two OpenVPN options) | `tls-groups`, `tls-version-min`, `tls-version-max`, `tls-crypt`, `tls-crypt-v2`, `tls-auth`, `secret`, `cipher`, `data-ciphers`, `data-ciphers-fallback`, `ncp-ciphers` |

A key exchange list with only hybrid post-quantum entries (`mlkem768x25519-sha256`, `sntrup761x25519-sha512`, `X25519MLKEM768`, ...) is resistant. One that still allows a classical fallback is resistant at medium confidence, with a note to remove the fallback. A list with no hybrid is broken.

A TLS cipher list (an OpenSSL cipher string) is read the way OpenSSL reads it, word by word (`qready/scanners/ciphers.py`): `!` removes for good, `-` removes until a later word adds back, `+` only reorders, `A+B` keeps the suites in both, a leading `DEFAULT` or `SUITEB128` is special, and `@SECLEVEL=n` applies OpenSSL's security-level rules wherever it stands. Apache's own addition of `:!aNULL:!eNULL:!EXP` to every list is applied, and Apache `TLSv1.3` lists are left out (TLS 1.3 suites are all AEAD and never use RSA key transport). What the list still allows is reported:

| Finding | When | Confidence |
| --- | --- | --- |
| `qr.cfg.tls-cipher-rsa-kex` (RSA key exchange) | static RSA suites remain, e.g. through `HIGH`, `ALL`, `DEFAULT`, `RSA` or `AES128-GCM-SHA256`; they have no forward secrecy, so a recording can be decrypted once the server's RSA key is recovered | high; medium or low when only suites some builds have bring it in (`RC4+RSA`, `DES-CBC3-SHA`, `MEDIUM`) |
| `qr.cfg.tls-cipher-anon`, `-null` | anonymous or unencrypted suites remain | low, because OpenSSL 1.1.0 and later refuse them at the default security level; high with `@SECLEVEL=0` |
| `qr.cfg.tls-cipher-3des`, `-rc4` | named, or through `MEDIUM`, `ALL` or `COMPLEMENTOFDEFAULT` | medium when named, low through `MEDIUM` or `ALL`: OpenSSL 1.1.1 and 3.x build them only with `enable-weak-ssl-ciphers`, so `MEDIUM` is empty in a default build |
| `qr.cfg.tls-cipher-des`, `-export` | single-DES or export suites remain | low: OpenSSL removed them in 1.1.0 |
| `qr.cfg.tls-ciphers-default` (RSA key exchange) | an nginx TLS server (`listen ... ssl` or `ssl_certificate`) with no `ssl_ciphers` or `ssl_conf_command CipherString` in its file, its top-level folder or at the top of the scan: nginx then applies its built-in `HIGH:!aNULL:!MD5`, which allows static RSA. Not raised when the file allows only TLS 1.3 | medium: a distribution package may change the default, and a list in a file outside the scan applies too |

The finding names the word that brings the suites in (for example "HIGH brings in static RSA key exchange suites"). `examples/tls/` has a fictional edge gateway (nginx, Apache and HAProxy) as found and after the fix. If every protocol setting in the file allows only TLS 1.3, cipher findings drop to low confidence, since a block without its own setting may still allow TLS 1.2.

Where nothing is set, the result depends on the installed version. For example, OpenSSH is hybrid by default from 9.0 (with ML-KEM first from 10.0), and OpenSSL 3.5 offers X25519MLKEM768 by default. The scanner can't see the version, so it reports "unknown" at medium confidence: an SSH server config without `KexAlgorithms`, or a TLS server block without groups.

**VPN.** IPsec and WireGuard configurations are read by `qready/scanners/vpn.py`. Each strongSwan IKE connection is one `qr.cfg.ike-kex` finding, read as strongSwan reads it: proposals separated by commas, keywords by dashes and matched exactly (strongSwan's `proposal_keywords_static.txt`), `ke1_` to `ke7_` for additional key exchanges (RFC 9370) and `keX_none` for an optional one, and a proposal refused where strongSwan refuses it (no PRF, no key exchange, no encryption, AEAD mixed with classic ciphers, or classic encryption without integrity). It is resistant when every proposal requires ML-KEM in one of its key exchanges; resistant with medium confidence and a "remove the fallback" hint when ML-KEM is offered but a classical-only exchange is still accepted (`keX_none`, a proposal without ML-KEM, `default`, or an `ipsec.conf` list that does not end in `!`, to which strongSwan adds its default proposals); quantum-vulnerable otherwise. A connection with no proposals, or `default`, gets strongSwan's default proposals, which offer only classical key exchanges (ECP, Brainpool, Curve25519 and Curve448, and MODP 2048 to 8192), even with ML-KEM support built in. Section references (`b : connections.a {`) are followed as swanctl follows them. A keyword strongSwan does not know is unknown (strongSwan would not load the connection; Libreswan's syntax is not read), and so is an ESP or AH proposal strongSwan would refuse (`qr.cfg.ipsec-proposal`), for example two settings on one line, since a value runs to the end of the line. Algorithms the IPsec RFCs rule out are also `qr.cfg.ipsec-weak`: in IKE (RFC 8247) DES, NULL encryption, HMAC-MD5 and the MD5 PRF, and the MODP groups 1, 22 (MUST NOT), 2, 5, 23 and 24 (SHOULD NOT); in ESP (RFC 8221) DES, Blowfish and HMAC-MD5 (MUST NOT); and Triple DES in both (SHOULD NOT for ESP; RFC 8247 still lists it as MAY for IKEv2, but NIST SP 800-131A Rev. 2 disallows it for encryption). Group numbers are those of the "Transform Type 4 - Key Exchange Method Transform IDs" table in IANA's "Internet Key Exchange Version 2 (IKEv2) Parameters" registry (last updated 2026-11-13). Checked against strongSwan master (b969ce45, 2026-12-11): for 72 IKE proposal strings, and 39 more IKE, ESP and AH ones written to test its rules, it refused or loaded the same ones, with the same key exchange in each slot as `swanctl --list-conns` shows; and the connections in `tests/fixtures/vpn/` and `examples/ssh/bastion/`, and the section-reference cases, parse as swanctl parsed them.

A WireGuard peer is `qr.cfg.wireguard-peer`, with its X25519 public key's key ID: quantum-vulnerable without a `PresharedKey`, resistant with one, since `wg(8)` says the preshared key is mixed in "for post-quantum resistance". A preshared key set by `wg set ... peer <key> preshared-key <file>` in a `PreUp` or `PostUp` hook (as `wg-quick(8)` shows for the private key) also counts, with medium confidence, as the key file is not read. Sections and keys are matched in any case, as `wg` matches them. A `PrivateKey` stored in the file is `qr.cfg.wireguard-private-key`, with the public key derived from it (the same as `wg pubkey` for 50 of 50 keys), and goes to the rotate-key work; a stored `PresharedKey` is `qr.cfg.wireguard-psk-stored`. Neither key is ever shown in a finding. The fictional bastion in `examples/ssh/bastion/` (the `albion-bastion` demo) has both: a `swanctl.conf` with one connection that requires ML-KEM, one that still allows a classical fallback, and an old partner link (MODP 1024 and Triple DES), and a `wg0.conf` with one peer whose preshared key is set by `wg set` and one with none.

**OpenVPN.** OpenVPN configurations are read by `qready/scanners/openvpn.py`, line by line as OpenVPN's `parse_line` reads them: double and single quotes, a backslash escaping only a backslash, a double quote or a space, `#` and `;` starting a comment only where a parameter would start, a leading `--` dropped, inline blocks such as `<tls-crypt>` ... `</tls-crypt>`, and a later option replacing an earlier one; a line OpenVPN would refuse (an unclosed quote, a bad escape) sets nothing. Each file is one `qr.cfg.openvpn-kex` finding for the key exchange of its TLS control channel. It is resistant when every group in `tls-groups` is post-quantum: a hybrid with ML-KEM (`X25519MLKEM768`, `SecP256r1MLKEM768`, `SecP384r1MLKEM1024`) or ML-KEM alone (`MLKEM512`, `MLKEM768`, `MLKEM1024`), in any case; resistant with medium confidence and a "remove the fallback" hint when a classical group is listed too; quantum-vulnerable when no ML-KEM group is listed, or when `tls-version-max` is below 1.3 (ML-KEM groups are TLS 1.3 only); and unknown, with medium confidence, when `tls-groups` is not set, because OpenVPN then leaves the choice to its TLS library (with OpenSSL 3.5 that was X25519MLKEM768; older libraries offer only classical groups). `tls-crypt` and `tls-crypt-v2` wrap the control channel in a pre-shared key, which the OpenVPN manual calls ""poor-man's" post-quantum security, against attackers who will never know the pre-shared key (i.e. no forward secrecy)": a classical or unknown exchange with one is resistant with medium confidence. `tls-auth` only authenticates ("It is not used to encrypt or authenticate any tunnel data") and changes nothing. Static key mode (`secret` without TLS) is resistant with medium confidence, as it uses no public-key exchange at all, with a hint that it has no forward secrecy and is removed in OpenVPN 2.8. `tls-version-min` below 1.2 is `qr.cfg.legacy-tls`. DES, Triple DES and the 64-bit block ciphers (Blowfish, CAST5, IDEA, RC2, which the OpenVPN manual deprecates; `reneg-bytes` notes SWEET32) in `cipher`, `data-ciphers`, `data-ciphers-fallback` or `ncp-ciphers` are `qr.cfg.openvpn-cipher`. An inline `<tls-crypt>`, `<tls-crypt-v2>`, `<tls-auth>` or `<secret>` key is `qr.cfg.openvpn-static-key-stored`, never shown; an inline `<key>` is found by the private key scanners like any other. Checked against OpenVPN 2.7.10 (fa51f369, 2026-12-02) built with OpenSSL 3.5.10: the 15 parsing cases in `tests/fixtures/openvpn/parse-reference.json` give the options OpenVPN's own parameter dump showed, and in 16 real handshakes between two OpenVPN processes (`tests/fixtures/openvpn/handshakes.json`), no side rated quantum-vulnerable got an ML-KEM key agreement, and every pair both rated resistant with high confidence did. The bastion has a staff server that offers `X25519MLKEM768` with an X25519 fallback behind `tls-crypt`, and a contractor profile for an old router limited to TLS 1.2 with Blowfish allowed.

**Postfix.** Postfix mail servers are read by `qready/scanners/postfix.py`. `main.cf` is read as Postfix reads it: a line starting with `#` (after any blanks) is a comment, a line starting with a blank continues the one before it, even across comment lines, `name = value` with blanks trimmed, and a later definition replaces an earlier one; `$name`, `${name}` and `$(name)` are expanded from the file, and any other form, or a name the file does not set, leaves the value unknown. The SMTP server and the SMTP client each get a `qr.cfg.postfix-kex` finding for their TLS key exchange, or one finding when both come out the same. A role without TLS gets none: the server unless `smtpd_tls_security_level` is `may` or `encrypt` (or `smtpd_tls_wrappermode`, or the obsolete `smtpd_use_tls` and `smtpd_enforce_tls`), and the client when its level is `none`, the default below `compatibility_level = 3.11`. The groups come from `tls_eecdh_auto_curves` and `tls_ffdhe_auto_groups`, which both roles share. Their names are split at commas, blanks and colons, names OpenSSL does not know are skipped, and OpenSSL 3.5 syntax is followed (`?`, `*`, `-` to remove a group, `/` between tuples, and `DEFAULT`, OpenSSL's built-in list). The finding is:
- resistant when every group left is post-quantum (the ML-KEM hybrids or ML-KEM alone) and `tls_ffdhe_auto_groups` is set (empty);
- resistant with medium confidence when classical groups or `DEFAULT` are left too, or when `tls_ffdhe_auto_groups` is not set (builds before OpenSSL 3.5 then add `ffdhe2048` and `ffdhe3072`);
- quantum-vulnerable when only classical groups are left, or when `DEFAULT` has X25519MLKEM768 removed;
- unknown, with medium confidence, when neither is set, because Postfix's compiled-in default applies: `?X25519MLKEM768:DEFAULT` for Postfix 3.11 built with OpenSSL 3.5 or later, classical groups with earlier releases or libraries;
- unknown, with medium confidence, when no name is one OpenSSL knows (Postfix then uses the same default), or when both are set empty (OpenSSL then chooses, from `tls_config_file` if one is named).

The hybrid groups are TLS 1.3 only, so a protocol list that leaves TLS 1.3 out is quantum-vulnerable, whatever the groups. That list is `smtpd_tls_mandatory_protocols` when the server requires TLS (`encrypt` or wrapper mode) and `smtpd_tls_protocols` otherwise, and for the client `smtp_tls_protocols` at level `may` and `smtp_tls_mandatory_protocols` above it (`dane` can use either, so a limit in one of them gives medium confidence). A `master.cf` service that sets any of these with `-o` (as `-o name=value`, `-oname=value` or `-o { name = value }`) gets its own finding, worked out over the `main.cf` beside it. Without one, Postfix's defaults are assumed, and a result that rests on them has low confidence. Per-destination `smtp_tls_policy_maps`, the LMTP client, TLS versions below 1.2 and Postfix's cipher grades are not rated.

All of this was checked against Postfix 3.11.8 built with OpenSSL 3.5.10:
- The values `postconf` printed for a `main.cf` and `master.cf` written to test the parser (`tests/fixtures/postfix/parse/`) match what the scanner reads. The exceptions are undefined names and `${name?value}`, which `postconf` expands and the scanner leaves unknown.
- In 31 real SMTP handshakes with the lab server (`tests/fixtures/postfix/handshakes.json`), no side rated quantum-vulnerable got ML-KEM, and every side rated resistant with high confidence got ML-KEM or refused a classical-only peer.

The Harbour Gateway edge demo has a mail relay: `edge/` pins `X25519 prime256v1` from an old hardening guide, and `edge-fixed/` puts `X25519MLKEM768` first, with the classical curves kept for older mail servers.

**Dovecot.** Dovecot IMAP, POP3 and submission servers are read by `qready/scanners/dovecot.py`, from `dovecot.conf` and the files its `!include` and `!include_try` lines name (in name order, relative to the including file; an absolute path such as `/etc/dovecot/conf.d/*.conf` is matched by its longest ending found beside the including file or the main `dovecot.conf`, as in a copy of `/etc/dovecot`, never on the scanning host). A file beside a `dovecot.conf` that does not include it is not read, as Dovecot does not read it. Lines are read as Dovecot reads them: `#` outside quotes starts a comment, a line ending in `\` continues on the next (an empty or comment line in between drops what came before), quoted values are unquoted, `key = <<MARK` takes the lines up to `MARK`, a value from a file (`<path`) or a variable (`$...`) cannot be read, and a later value wins. Dovecot 2.4 is told from 2.3 by `dovecot_config_version`.

Each server gets a `qr.cfg.dovecot-kex` finding for its TLS key exchange, placed on the line that decides it (usually `ssl_curve_list`), or on the first TLS setting when nothing does. A `local`, `remote`, `protocol` or (2.4) `service` block that gives a different result from the settings around it gets its own finding; `ssl_client`, `inet_listener` and `local_name` blocks do not change the server's groups. In 2.4, a `group @label name { }` block's settings apply where `@label = name` is set, filling in only what that scope does not set itself. `ssl = no` turns TLS off. `ssl_curve_list` goes to OpenSSL whole, so OpenSSL 3.5 syntax applies, and one name OpenSSL does not know makes Dovecot fail every TLS connection. The finding is:
- resistant when only post-quantum groups are listed and no TLS 1.2 client can get a classical exchange;
- resistant with medium confidence when classical groups are listed too, or when TLS 1.2 is allowed and a server with an RSA certificate could give a TLS 1.2 client finite-field DHE (a DH file is set) or RSA key transport (`ssl_cipher_list` allows it). `ssl_min_protocol = TLSv1.3` closes both; `LATEST` does too in 2.3, but sets no minimum in 2.4;
- quantum-vulnerable when only classical groups are listed, or `DEFAULT` with X25519MLKEM768 removed;
- unknown, with medium confidence, when `ssl_curve_list` is empty (OpenSSL chooses: X25519MLKEM768 first from 3.5, classical groups before) or is `DEFAULT`;
- unknown, with high confidence, when the list or `ssl_min_protocol` makes Dovecot fail every TLS connection.

A post-quantum group needs OpenSSL 3.5 or later: OpenSSL 3.0 to 3.2 reject a list that names one, and 3.3 and 3.4 accept it only as `?X25519MLKEM768`, and then skip it. Each fix says so. `ssl_cipher_list` also gets the TLS 1.2 cipher checks nginx and Apache lists get, where TLS 1.2 is allowed. The client side (`ssl_client`, used for proxying and `imapc`) is not rated; certificate files are left to the certificate scanner.

All of this was checked against Dovecot 2.4.5 and 2.3.21.1, each built with OpenSSL 3.5.10:
- The values `doveconf -n` (2.4.5) printed for a configuration written to test the parser (`tests/fixtures/dovecot/parse/`) match what the scanner reads, for the top level and every block.
- In 93 cases (`tests/fixtures/dovecot/handshakes.json`), each tried with three clients over IMAPS and over IMAP with STARTTLS (two SNI cases with one client and two server names): no server rated quantum-vulnerable gave any client ML-KEM; every server rated resistant with high confidence refused classical-only and TLS 1.2 clients, and gave ML-KEM to any client it accepted; and every configuration rated as failing TLS had no handshake at all. Three configurations Dovecot refused to start with are rated but not checked.

The mail relay in the Harbour Gateway edge demo also holds the staff mailboxes: `edge/dovecot/dovecot.conf` pins `X25519:prime256v1` from the same old guide, and `edge-fixed/` puts `X25519MLKEM768` first.

**PostgreSQL.** PostgreSQL servers are read by `qready/scanners/postgres.py`, from `postgresql.conf`, the files its `include`, `include_if_exists` and `include_dir` lines name, and `postgresql.auto.conf` (what `ALTER SYSTEM` writes), which is read last and wins. Includes follow PostgreSQL's rules:
- a path is relative to the including file;
- an absolute path such as `/etc/postgresql/18/main/tls.conf` is matched by its longest ending found beside the including file or the main `postgresql.conf`, as in a copy of `/etc/postgresql`, never on the scanning host;
- `include_dir` takes the `*.conf` files whose names do not start with a dot, in name order.

A `.conf` file in the same folder as a `postgresql.conf`, or up to two folders below it, is not read unless that `postgresql.conf` includes it, since PostgreSQL does not read it either. A `.conf` file with PostgreSQL settings and no `postgresql.conf` nearby is read on its own, with PostgreSQL's defaults for the rest and lower confidence.

Lines are read as PostgreSQL's lexer reads them: `name [=] value`, one value per line, `#` outside quotes starts a comment, names are case-insensitive, and a quoted value takes `''` and backslash escapes. A line it cannot read (such as `ssl_groups = X25519 X448`, or `a.b` as a value) stops PostgreSQL from starting. So does an `ssl_*` setting the version does not know, such as `ssl_groups` before PostgreSQL 18, or `ssl_sni` before 19.

The version comes from `PG_VERSION` in the data folder, or from the path (`/etc/postgresql/17/main`, `pgsql-18`). A file that sets `ssl_groups` is taken to be for 18 or later, because 17 does not start with it.

Each server with `ssl = on` (it is off by default) gets a `qr.cfg.postgres-kex` finding for its TLS key exchange. The finding sits on the line that decides it (`ssl_groups`, `ssl_ecdh_curve` or a protocol version), or on the `ssl` line when nothing does. The rules differ by version:
- PostgreSQL 18 and later pass `ssl_groups` to OpenSSL whole, so OpenSSL 3.5's syntax applies. `ssl_ecdh_curve` is another name for it, and the later of the two wins. The default is `X25519:prime256v1`, which is classical only.
- PostgreSQL 17 and earlier take one curve in `ssl_ecdh_curve` (default `prime256v1`), which is then the only group, in TLS 1.3 too. They cannot offer a post-quantum group. `X25519`, a list or `X25519MLKEM768` stops them from starting.

The finding is:
- resistant when only post-quantum groups are set and no TLS 1.2 client can get a classical exchange. `ssl_min_protocol_version = 'TLSv1.3'` ensures that, and so does an `ssl_ciphers` list that allows neither DHE nor RSA key transport;
- resistant with medium confidence in two cases:
  - classical groups are set too;
  - TLS 1.2 is allowed, so a TLS 1.2 client of a server with an RSA certificate can get finite-field DHE (PostgreSQL has built-in DH parameters) or RSA key transport, as the default `ssl_ciphers` allows;
- quantum-vulnerable in three cases:
  - only classical groups are set, as with the default;
  - the server runs PostgreSQL 17 or earlier;
  - `ssl_max_protocol_version` is below `TLSv1.3`;
- unknown, with medium confidence, when `ssl_groups` is `DEFAULT` (OpenSSL chooses);
- unknown, with high confidence, when the settings stop PostgreSQL from starting, or leave no group, so that every TLS connection fails.

A post-quantum group needs OpenSSL 3.5 or later. OpenSSL 3.0 to 3.2 reject the list, and then PostgreSQL does not start. 3.3 and 3.4 skip a name written as `?X25519MLKEM768`. Each fix says so.

Where TLS 1.2 is allowed, `ssl_ciphers` gets the TLS 1.2 cipher checks that nginx and Apache lists get. When it is not set, a `qr.cfg.postgres-ciphers-default` finding says that the default `HIGH:MEDIUM:+3DES:!aNULL` allows RSA key transport with an RSA certificate. The client side (libpq connection settings, and `postgresql.conf` settings for outgoing connections such as replication) is not rated.

All of this was checked against PostgreSQL 17.12, 18.7 and 19.0, each built with OpenSSL 3.5.10. For 14.25, 15.20 and 16.16 the source was compared with 17's: the same lexer, include rules and TLS group code.
- The values `postgres -C` (19.0) printed for a configuration written to test the parser (`tests/fixtures/postgres/parse/`) match what the scanner reads. So do its verdicts on 13 one-line files.
- 70 cases (`tests/fixtures/postgres/handshakes.json`), among them the list the fixes recommend, were run on all three versions, with four clients: STARTTLS with OpenSSL's default groups, with classical groups only and with TLS 1.2 only, and direct TLS. Where a case needed them, they included TLS 1.2 clients asking for RSA key transport, Triple DES or DHE. The results:
  - no server rated quantum-vulnerable gave any client ML-KEM;
  - every server rated resistant with high confidence refused the classical-only and TLS 1.2 clients;
  - every configuration rated as not starting did not start, and every one rated as failing TLS had no handshake.

  The one exception is a missing `include` file. PostgreSQL does not start without it, while the scanner, which may be reading a copy that lacks the file, lowers its confidence instead.

The Harbour Gateway edge demo has the partner portal's database: `edge/postgresql/` is PostgreSQL 16 with TLS on and the defaults (prime256v1, and RSA key transport allowed), and `edge-fixed/` is PostgreSQL 18 with `ssl_groups = 'X25519MLKEM768:X25519'` and `ssl_min_protocol_version = 'TLSv1.3'`.

**Redis and Valkey.** Redis and Valkey servers are read by `qready/scanners/redis.py`, from `redis.conf`, `valkey.conf` or `sentinel.conf` (any name starting with those and ending in `.conf`) and the files their `include` lines name. The file is read as the server reads it:
- one directive per line, and a line starting with `#` is a comment. A `#` later in a line is not: `tls-groups X25519MLKEM768 # hybrid` has three arguments, which stops the server;
- names are case-insensitive, and a later line wins;
- `"..."` takes `\xHH` and `\n`-style escapes, and `'...'` takes `\'`;
- Redis, and Valkey before 9.0, refuse a closing quote followed by anything but a blank. Valkey 9.0 and later join it to the rest of the word. Where the two readings differ, the finding gives both, with medium confidence;
- `include` reads a file in place, or every file a wildcard in its last part matches, in name order and joined with nothing between them (a file without a final newline runs into the next). The server opens a relative path from its working folder, which a copy does not show, so it is looked for beside the including file and then beside the main file. An absolute path is matched by its longest ending found there.

A `.conf` file with Redis TLS settings in the same folder as a `redis.conf`, or up to two folders below it, is not read unless that file includes it. With no main file nearby it is read on its own, with the server's defaults for the rest. OpenVPN, which also has `tls-groups`, is read by its own scanner first.

Each server with a `tls-port` other than 0 (it is 0 by default) gets a `qr.cfg.redis-kex` finding, on the line that decides it (`tls-groups` or `tls-protocols`) or on the `tls-port` line:
- `tls-groups` goes to OpenSSL whole, so OpenSSL 3.5's syntax applies. It exists only in Redis 8.12 and later and Valkey 9.2.2 and later: Redis 8.10 and earlier and Valkey 9.2.1 and earlier do not start with it. Each finding on a `tls-groups` line says so;
- without `tls-groups`, OpenSSL's own default applies, so the finding is unknown with medium confidence. From OpenSSL 3.5 that puts X25519MLKEM768 first, with classical groups as a fallback. Before 3.5 it is classical only (X25519, with OpenSSL 3.0.13);
- the verdicts for `tls-groups` are those PostgreSQL's `ssl_groups` gets: resistant when only post-quantum groups are set and no TLS 1.2 client can get a classical exchange, resistant with medium confidence when classical groups are set too or TLS 1.2 is allowed, quantum-vulnerable when only classical groups are set or `tls-protocols` leaves out TLS 1.3, and unknown with high confidence when the settings stop the server or leave no group;
- with TLS 1.2 allowed (the default `tls-protocols` is `TLSv1.2 TLSv1.3`), a TLS 1.2 client of a server with an RSA certificate still gets finite-field DHE (the server sets automatic DH parameters) or RSA key transport, as OpenSSL's default cipher list allows. `tls-ciphers` gets the TLS 1.2 cipher checks that nginx and Apache lists get, and when it is not set, a `qr.cfg.redis-ciphers-default` finding says that RSA key transport is allowed.

The server does not start, and the finding says so, when:
- a `tls-*` setting has more than one argument or a name no release knows;
- `tls-protocols` has a word other than TLSv1, TLSv1.1, TLSv1.2 or TLSv1.3, or two spaces in a row;
- OpenSSL rejects `tls-groups`;
- a quote is unbalanced;
- `tls-port` is not a port number.

A `tls-ciphers` list with no word the scanner knows is unknown with medium confidence, since the server does not start if OpenSSL matches no suite.

All of this was checked against Redis 8.12.2 and 7.2.17 and Valkey 9.2.2 and 8.1.13, each built with OpenSSL 3.5.10, and Redis 7.2.17 built with OpenSSL 3.0.13. The source of the last patch of every other Redis line from 7.0 and Valkey line from 7.2 was read for `tls-groups`. In 51 cases (`tests/fixtures/redis/handshakes.json`), among them the list the fixes recommend, each tried with a default, a classical-only and a TLS 1.2 client, the scanner's verdict, read as Redis 8.12.2 and as Valkey 9.2.2 read the file, matches what those servers did. There are three exceptions:
- a missing `include` stops the server, while the scanner lowers its confidence;
- the scanner does not read the certificate, so it warns about TLS 1.2 where the lab's ECDSA certificate let no TLS 1.2 client in;
- `tls-ciphers NOPE` is unknown, not "does not start".

The older releases refused every case that sets `tls-groups`, and otherwise behaved the same.

The Harbour Gateway edge demo has the partner portal's session cache: `edge/redis/redis.conf` is Redis 7.2 with TLS and no group setting, and `edge-fixed/` is Redis 8.12 with `tls-groups X25519MLKEM768:X25519` and `tls-protocols TLSv1.3`.

**lighttpd.** lighttpd servers are read by `qready/scanners/lighttpd.py`, from any `.conf` file whose name starts with `lighttpd` and the files it includes. The file is read with lighttpd's own grammar: variables, `+`, `+=` and `:=`, arrays, nested conditions, `global` blocks, and `include` with wildcards and braces. Includes are relative to the main file's folder, and an absolute one is matched by its longest ending found there, as in a copy of `/etc/lighttpd`.

Each place that serves TLS (the global scope, and each `$SERVER["socket"] == "..."` block with its own settings) gets a `qr.cfg.lighttpd-kex` finding, on the line that decides it or on its `ssl.engine` line:
- resistant when only post-quantum groups are set and no TLS 1.2 client can get a classical exchange;
- resistant with medium confidence when classical groups are set too, or when a server with an RSA certificate could still give a TLS 1.2 client finite-field DHE or RSA key transport;
- quantum-vulnerable when only classical groups are set, or when TLS 1.3 is turned off;
- unknown, with medium confidence, when no groups are set, because the file does not say which release reads it. lighttpd 1.4.83 and later built with OpenSSL 3.5 or later offers X25519MLKEM768 first. lighttpd 1.4.77 to 1.4.82 offers classical groups only, even with OpenSSL 3.5. Up to 1.4.76 OpenSSL's own default applies;
- unknown, with high confidence, when lighttpd would not start with the file, with the line and the reason.

Other checks and limits:
- `CipherString` and `ssl.cipher-list` get the TLS 1.2 cipher checks. Confidence is at most medium when `MinProtocol` is not set, because TLS 1.2 is off by default from 1.4.77.
- A `MinProtocol` below TLS 1.2 is `qr.cfg.legacy-tls`.
- From 1.4.69 lighttpd ignores a word or sign it does not expect, where earlier releases do not start. The finding names the first such line.
- `include_shell` is not run. Findings that rest on it, or on an include outside the scan, have low confidence. A part such as Debian's `conf-available/10-ssl.conf` is then read on its own.
- Only `mod_openssl` is rated. A server that uses another TLS module is unknown.

All of this was checked against lighttpd 1.4.67, 1.4.68, 1.4.76, 1.4.77, 1.4.82, 1.4.83 and 1.4.85 built with OpenSSL 3.5.10, and 1.4.76 and 1.4.85 built with OpenSSL 3.0.13: 125 configurations with real handshakes, and 300 random ones compared with what `lighttpd -p` prints (`tests/fixtures/lighttpd/`, `SOURCE.md` there).

The Harbour Gateway edge demo has a downloads host: `edge/lighttpd/lighttpd.conf` pins `X25519:P-256` from an old hardening guide, and `edge-fixed/` puts `X25519MLKEM768` first.

### How it avoids false positives

Rules run on a "code view" of each file (`qready/lexer.py`). This is the same text with the parts that do not run replaced by spaces, so line numbers stay exact:
- comments are blanked in every language;
- Python strings and docstrings are blanked;
- in C-family languages and JavaScript, strings that read like prose are blanked, while identifier-like strings such as `"SHA256withECDSA"` are kept, because rules read algorithm names from them;
- import lines are blanked in Python, Java/Kotlin/Scala and C#.

Private-key rules still read the raw text, so a key pasted into a string is caught.

Module-qualified patterns need a word boundary, so `myrsa.generate_private_key(` does not match. ML-KEM and ML-DSA need a key class name, so a class called `MLKEM768X25519Test` does not match.

A bare class name inside `isinstance`, `issubclass`, a type annotation or a typing subscript such as `Union[...]` is kept at low confidence, because it is a type check rather than a key operation. This holds however many lines the brackets span. It counts for 0.4 of a key operation in the score (see "How it scores").

Python imports are read, so `from cryptography.hazmat.primitives.asymmetric.ec import ECDSA` followed by `ECDSA(...)` is found, as are aliases such as `import hashlib as hl`. Only imports from the real packages count (`cryptography`, `Crypto`/`Cryptodome`, `hashlib`, `ssl`), so a module of your own called `ec` does not trigger a rule. A bare imported function must be called to count, so a variable that happens to be named `md5` is not reported.

A hash called with `usedforsecurity=False` is kept at low confidence. The flag is Python's way of saying the hash is not for security (cache keys, checksums), but some code sets it only to run on FIPS-mode systems, so the hint asks the reviewer to check what it protects.

`ssl.PROTOCOL_SSLv23` and `ssl.PROTOCOL_TLS` negotiate the highest version both sides support, so they are reported as "unknown", not as legacy TLS. A version constant used as a lookup-table key or in a comparison, rather than set on a context, is kept at low confidence.

Key sizes are read from the call, from a single integer constant in the same file (`key_size=KEY_BITS`), or from Java's `initialize(n)` after `KeyPairGenerator.getInstance("RSA")`. RSA, DSA or DH below 2048 bits gets a warning that it is weak already, before any quantum computer.

A classical key exchange in the same file as ML-KEM is treated as half of a hybrid. Its status becomes resistant, but its confidence drops to medium so an assessor confirms it.

## Q-Platform app and API (`qr serve`)

The Q-Platform app is the web front end (strategy section 6.1): ten modules for a fictional bank, Albion
Mutual, following the 20-minute demo script. Its source is in `platform-ui/` (React, TypeScript, Vite);
`npm run build` there writes it into `qready/web/app/`, which ships in the package. Opened on any static
host it is a guided demo on sample data. Served by `qr serve`, Q-Scan and Q-Lab gain live panels that run
this engine. The earlier single-page console is still served at `/classic`.

What is real and what is illustrative in the app:
- Real: Q-Risk's scores (the engine's P = I x V x U, checked against `/api/risk` when served), the
  live Q-Code plan and review (with signed sign-off: each person's ML-DSA-65 key is made and kept in their
  own browser, and a second person signs as checker where the two-person rule needs one), the Q-Proof readiness check (the QRbD v0.9 level checks of `qr assess`
  run on the server's signed scans, with the sample rescan and, when configured, the Q-Supply
  register for the supplier tree; nothing is signed or awarded), Q-Sentinel's NIST IR 8547 impact on the estate's signed scans, migration progress between dated signed scans on the Overview, a certification desk in Q-Proof where an assessor and a separate panel member each sign in their own browser before the engine issues a certificate, and then keeps it under surveillance, the programme's certificate register in Q-Supply with a check for any certificate someone presents, a Q-Proof evidence pack signed with ML-DSA-65 that anyone can check, a Q-Risk priority queue of the estate's own open findings, ranked by the score the engine gave each one for 2030, 2033 or 2037 when it scanned, an Overview counted from the latest signed scan of each asset (scans the CI gate makes of proposed changes are marked `gate: true` and left out of these estate views), the Q-Agile CI gate (the TLS edge's migration passes; a later rollback that drops the hybrid group
  is blocked), live Q-Device (a binary scan of a firmware update package and a real
  ML-DSA-65 update signature, checked, next to RSA-2048 for size), Q-Supply's standings (the engine's supply-chain view of a register built
  through the full certification flow, saved for static hosts, recomputed for any date when served), the levels (QRbD v0.9; the progress score never awards one), the dated deadlines and signals with
  their sources (checked 27 Dec 2026), the Q-Lab byte counts and times (a reference run, or a live one),
  the SHA-256 seal and PDF in Q-Proof, and everything in the live panels.
- Illustrative, and labelled so: Albion's assets, counts, score history, compatibility
  percentages and service path.

Rebuild after changing `platform-ui/src`:

```bash
cd platform-ui && npm ci --ignore-scripts && npm run build
```

Served by `qr serve`, it scans real folders with this engine:

```bash
qr serve --workspace ./qp --scan-root ./estate --supply examples/qrbd/albion
```

Then open http://127.0.0.1:8765/#scan. Each scan runs the same code as `qr scan`, writes a signed bundle
to `./qp/scans/<asset>-<n>/` and shows its bands, findings, report, CBOM, plan and signature check.

| Method and path | What it does |
| --- | --- |
| `GET /api/health` | version, risk model version, number of scans |
| `GET /api/scans` | the signed scans, newest first |
| `POST /api/scans` | scan a folder: `{"path", "asset", "impact"?, "secrecy_years"?, "exposure"?, "component_kind"?, "as_of"?}` |
| `GET /api/scans/<id>` | one scan with its findings, worst first |
| `GET /api/scans/<id>/verify` | check the signature and every file hash |
| `GET /api/scans/<id>/report`, `/cbom`, `/plan`, `/manifest`, `/reviews` | the bundle's files (`/reviews` only on a reviewed scan) |
| `POST /api/scans/<id>/review` | apply assessor decisions, as `qr apply-review` does: `{"reviewer", "decisions": [{"id", "decision"?, "exposure"?, "note"?}]}`; writes a new signed bundle `<id>-rN` whose manifest names this scan as parent. The name is recorded as typed, not signed by the reviewer (`qr sign-review` does that) |
| `GET /api/risk?impact=&secrecy_years=&migration_years=&status=&exposure=` | P = I x V x U for one asset |
| `POST /api/scans/<id>/drafts` | `{reviewer, decisions}` as for a review: fixes the sheet as a draft for signing, returns its state (signers, two-person count, problems, ready) |
| `GET /api/drafts`, `GET /api/drafts/<id>` | drafts awaiting sign-off; one draft with its decisions |
| `POST /api/drafts/<id>/payload` | `{name, role}`: what that person signs (`signoff.payload`) and its exact bytes, base64. Not counted as a write |
| `POST /api/drafts/<id>/signoffs` | `{signoff}`: a sign-off made in the signer's browser; it must verify and be exactly the payload the server builds for that signer |
| `POST /api/drafts/<id>/apply` | applies a draft whose every decision is signed for, as `qr apply-review --signoff ... --require-signoff` |
| `DELETE /api/drafts/<id>` | discards a draft |
| `POST /api/assess` | `{scans, level_sought, owner, policy, data_classes, agility, monitoring, resample}`: the QRbD v0.9 level checks on those signed scans, as `qr assess` runs them, dated today. Unsigned: a readiness check, never a level award (QRbD 4.1.1) |
| `GET /api/register?on=` | with `--supply`: the programme's QRbD certificate register, its whole hash chain re-verified against the pinned issuer key, and each certificate's status on the date (active, fix window, overdue, suspended, including for lapsed evidence, expired, withdrawn), replayed by `certify.status` |
| `GET /api/register/<certificate id>` | the signed certificate as the register published it |
| `POST /api/register/check` | `{certificate, on?}`: a certificate someone presents. Is it signed by the pinned issuer key, is it the same document the register published, and what is its status on the date |
| `POST /api/desk` | certification desk: `{scans, level_sought, owner, policy, …, assessor, applicant?}` opens a case with `certify.assess` in the assessor's name, dated today, and returns the exact bytes to sign. `GET /api/desk`, `GET /api/desk/<id>` list and read cases (an unsigned case carries its bytes to sign; a decided one its signed certificate or refusal) |
| `POST /api/desk` with `appeal_of` | an appeal (v0.9 6.6) against a refused case, opened within 30 days of the refusal for the same applicant: a fresh assessment that keeps its own copy of the signed refusal. The panel member signs the refusal's hash with their decision; `certify.decide` refuses anyone from the refusing panel, and an approval records `appeal_of` |
| `POST /api/desk/<id>/assessment` | `{signature}`: the assessor's ML-DSA-65 signature, made in their browser over the server's bytes. Only the signature is taken from the request; the payload is the one the server built |
| `POST /api/desk/<id>/panel-payload`, `POST /api/desk/<id>/decision` | the panel member's decision `{panel, decision: approve or refuse, level?}`, signed in their browser with a key other than the assessor's. `certify.decide` then refuses a panel member who is the assessor or advised the applicant, and any level above what was met. An approval is signed by the workspace's issuer key (`desk/issuer.key`) and published on `desk/register`, with the panel's key id; a refusal is signed and kept with the case |
| `POST /api/desk/register/<certificate id>/surveil` | surveillance (`certify.surveil`): the latest signed scan of each product in the certificate's scope, verified, compared with the certified baseline. A new critical weakness opens a 90-day fix window; unfixed by then, the certificate is suspended; fixed, the window closes. Every run is signed onto the desk register |
| `POST /api/statement`, `POST /api/statement/verify` | a statement of intent, as the UK NCSC suggests organisations share with suppliers and customers: the threat (the engine's standard wording), the chosen source's timelines (quoted), the planned work from `/api/plan`, and the organisation's own ambition and end state (marked as theirs, not checked), signed with ML-DSA-65 by the collector key; verify checks the signature and each scan it cites. The NCSC wording it quotes is checked by `scripts/check_deadline_quotes.py`. In Q-Proof |
| `GET /api/supply/requests?reply_by=` | a draft letter to each supplier the programme says needs action (`qready/supplier_requests.py`): the programme's requirement, what the register shows, the engine's action restated to the supplier rule for rule (a test checks every date, level and name carries over), and five questions every migration needs answered; sub-suppliers are addressed through their parent; suppliers that meet the requirement with nothing pending, or hold a sound exemption, get none. Drafts only: nothing is sent. In Q-Supply, with copy and download |
| `GET /api/keys` | the estate's key inventory (`qready/key_inventory.py`): every certificate, SSH, JWK, OpenPGP and firmware key in the latest scans, one row per key, matched across assets and formats by `key_id`, the SHA-256 of the key's SubjectPublicKeyInfo DER (`qready/scanners/keyid.py`; also in the CBOM, where each identified key is a CycloneDX 1.6 `related-crypto-material` asset: `type` public-key or private-key, `id` the key_id, `algorithmRef` its algorithm component, `format` the formats it was found in, `size` only for RSA, DSA and ElGamal, and `expirationDate` only for OpenPGP keys, whose expiry is the key's own; a key found in several places is one asset with every occurrence, validated against the official schema with date-time formats checked). Rows show each use (asset, file, line, format, expiry), whether the key is shared by more than one asset, found in more than one format, or has its private part in a file; those come first. Keys with no SPKI encoding (ElGamal, composite post-quantum OpenPGP keys, SLH-DSA), symmetric JWKs and findings from older scans are listed as not identified. Checked across formats with the tools themselves: GnuPG's own SSH exports of its keys (RSA, DSA, P-256/384/521, Ed25519 and its Ed448), `ssh-keygen -e -m PKCS8`, the `cryptography` SSH loader, `jwcrypto`'s SPKI for every JWK type (ML-DSA-65 included) and for SSH keys converted to JWKs, and `openssl` for 44 certificates; all agree. In Q-Sentinel |
| `GET /api/certificates?source=` | certificates in the latest scans whose own last valid day falls after a milestone of the chosen source (`qready/cert_horizon.py`): a quantum-vulnerable certificate valid past a milestone stays in use after it unless replaced early. "Past" means later than the milestone's deadline date (a certificate ending 2035-12-31 is not past "after 2035"); priority milestones are marked as applying to high-priority systems only; scoped milestones (OMB key establishment) are left out. The PKI and binary scanners now record each certificate's `not_after` (its exact UTC notAfter), and the CBOM lists every certificate as a CycloneDX 1.6 `certificate` asset with `notValidAfter`, `certificateFormat` and, for certificate files, `certificateExtension` (validated against the official schema, date-time format included); older scans fall back to the expiry date in their evidence text, or say it is unknown. In Q-Sentinel |
| `GET /api/plan?source=` | an initial migration plan (`qready/estate_plan.py`) against one source's milestones (`uk-ncsc`, `ca-gc`, `us-nist`, `eu`): the engine's work items for the latest signed scan of each asset (`plan.py`: per algorithm and workstream, prerequisites first), each labelled a quantum-vulnerable public key or not; Phase 1 and all firmware work due by the source's priority milestone, the rest by its completion milestone (the engine's rule, stated in the plan); the pace each phase needs; and the programme's suppliers that neither meet its requirement nor hold a sound exemption. Q-Risk shows it and downloads it as CSV or JSON |
| `GET /api/deadlines` | official post-quantum migration deadlines by country or body (`qready/deadlines.py`): the UK NCSC, the Government of Canada, NIST (with the US federal 2030 deadline it cites from OMB M-26-15) and the EU, each milestone quoted from the official source with its date and link, read on 2026-12-29 (the EU's from its roadmap PDF, NIST's from the final report). `python scripts/check_deadline_quotes.py` downloads every source again and checks each quotation word for word. In Q-Sentinel, an asset's Critical and High findings can be projected to a priority or completion milestone with `/api/progress?target=` |
| `GET /api/desk/roster` | the desk roster (names, roles, key ids, its SHA-384), or `enforced: false` when there is none. The operator edits it with `qr desk-roster add NAME --role assessor|panel --public-key B64 --workspace WS` (and `list`, `remove`); while it exists, only pinned keys may sign as assessor or panel, for their roles, and each certificate records the roster's SHA-384 |
| `GET /api/desk/register?on=` | the desk's demo register, verified and replayed as for `/api/register` |
| `POST /api/pack` | `{purpose?}`: a signed evidence pack. Lists the latest signed scan of each asset (manifest SHA-384, whether it verifies, open findings, review state) and the NIST IR 8547 counts, signed with ML-DSA-65 under the workspace's collector key. It records evidence; it is not a certificate and awards no level (QRbD 4.1.1). Counted as a write |
| `POST /api/pack/verify` | `{pack}`: checks the pack's signature against this server's collector key, then each scan it lists against the scan held here (same manifest bytes, still verifies) |
| `GET /api/progress?asset=&target=` | migration progress of one product (`progress.build`, as `qr progress` runs it): one scan per as-of date, the newest of that day, CI gate scans left out, each verified against the collector key; fixed, new, post-quantum added or removed, work items done, and a straight-line projection to an optional target date. Same result as the CLI on the same bundles |
| `GET /api/timeline` | every quantum-vulnerable public-key use in the latest signed scan of each asset, with its NIST IR 8547 transition (final, October 2026, Tables 2 and 4): at 112 bits or more, deprecated after 2030 and disallowed after 2035; below 112 bits already disallowed. A key size the scan did not record is never guessed (`qready/timeline.py`). The November 2024 draft, which deprecated only 112-bit uses after 2030, is replaced |
| `POST /api/gate` | `{baseline, candidate}`: two folders, scanned as one product, then `qr gate` with the default policy (fail on new Critical or High quantum-vulnerable uses and on any post-quantum use removed). Returns the verdict, what the change removed, and the SARIF |
| `POST /api/device` | `{"path"}`: scan a firmware folder as firmware, then sign each update file at its top (.zip, .img, .bin, .fw, .hex) with the workspace's ML-DSA-65 update key and check it; returns the scan, what was unpacked, the plan, and signature sizes beside RSA-2048 |
| `GET /api/supply?on=YYYY-MM-DD` | with `--supply DIR`: the supply-chain view on a date (default: the sample's), from a register verified against the pinned issuer key |

On the Q-Lab view, the same panel runs real TLS 1.3 handshakes (see Q-Lab below).

Without `--public`, it is built for one person's machine, not the internet:
- It listens on 127.0.0.1 only and refuses any other Host header, which blocks DNS rebinding.
- Writes must be `application/json`, and it answers no CORS preflight, so other websites cannot start a scan.
- It scans only inside `--scan-root`, never probes live endpoints, and keeps no code snippets.

To host it as a public demo, build the `Dockerfile`: `qr serve --public HOST` limits scans to a
fixed sample estate and caps writes. Steps and limits are in [deploy/README.md](deploy/README.md).

| Method and path | What it does |
| --- | --- |
| `GET /api/lab` | the newest Q-Lab result, or `null` |
| `POST /api/lab` | run Q-Lab: `{"rounds"?}`, 5 to 1000 (40 with `--public`) |
| `GET /healthz` | liveness for a host's health check; answers any Host |

## Q-Lab (`qr lab`)

```bash
qr lab --out lab-run
```

It runs real TLS 1.3 handshakes over loopback with the OpenSSL inside Python's `ssl` module, which must
be 3.5 or later. It tries three key exchanges (X25519, X25519MLKEM768 and MLKEM768) against three
server certificates (ECDSA P-256, RSA-2048 and ML-DSA-65). For each pair it records:
- the group the server chose and both key-share sizes, read from the bytes on the wire;
- the ClientHello size, and how many TCP segments it needs: 1,460 bytes each, or 1,448 with TCP
  timestamps, which Linux turns on by default. A ClientHello that splits is what trips some old
  middleboxes;
- the bytes each side sent;
- the median and 95th-percentile handshake time.

Loopback has no network delay, so the times are computing cost only. The result is written as
`lab.json` and signed like a scan bundle.

One run on OpenSSL 3.5.9 (bytes are exact for that build; times vary by machine):

| Key exchange | Certificate | ClientHello | Server sent |
| --- | --- | --- | --- |
| X25519 | ECDSA P-256 | 217 B | 679 B |
| X25519MLKEM768 | ECDSA P-256 | 1,393 B | 1,765 B |
| MLKEM768 | ECDSA P-256 | 1,361 B | 1,733 B |
| X25519 | ML-DSA-65 | 217 B | 9,042 B |

The key shares are 32/32 bytes for X25519, 1,216/1,120 for X25519MLKEM768 and 1,184/1,088 for
MLKEM768 (FIPS 203). The tests check these exactly.

## Known limits

- Pattern matching cannot see algorithms chosen at runtime or hidden inside in-house wrappers. A key size passed in as a function argument is reported as unknown.
- The configuration scanner reads files only: it cannot see installed versions, `Include` chains or settings passed on the command line.
- An endpoint probe records one reply at scan time, seen from where the scan ran: a proxy or load balancer in the path can change it.
- Binary scanning finds standard tables, symbols, version strings, keys and certificates. A binary written without them (an in-house cipher, tables computed at start-up, obfuscated or encrypted code) can hide its cryptography. It does not disassemble code, so it cannot tell whether the product calls an algorithm a library implements. SquashFS, CramFS and UBI images and encrypted firmware are reported as unchecked, not opened.
- Dependency findings name the library, not the code path that reaches it: whether the project calls the classical functions of a transitive library is not checked.
- The migration order works from what one scan can see. It links work items by kind (library, certificate, setting, code, firmware), not by tracing which code uses which library or which service presents which certificate, so a prerequisite may be listed for an item that does not in fact depend on it. Dependencies across products or suppliers are not modelled: the supply-chain view covers those by certificate level.
- Review sign-off proves which key signed each decision, and a roster ties names to keys, but the roster itself is a file the applicant supplies. An accredited scheme would need reviewer keys issued and held by the scheme, ideally in hardware. Signed sign-off is advisory in v0.9, so an unsigned review still reaches every level.
- QRbD certification is a prototype of the QRbD v0.9 consultation draft, not an accredited scheme. The standard has not been through a steering group. One issuer key signs both certificates and register entries, and it is a file, not held in an HSM. Names of assessors and panel members are free text. Requirements the tool cannot see, such as the abstraction layer and the swap test, are checked only as declared references for the assessor to examine. Some v0.9 rules are left to people, not the tool: notifying a change of scope (7.6), appeals against a suspension (6.6 covers refusals only in the tool), assessor competence (6.5), and the default schedule's "level 3 at contract award" (10.2), which a programme file can only express as a date. Certification cannot find undeclared binary components: they count only if the application declares them, although a scan lists every binary it read in `binaries.json`.
- Findings in test code are labelled and ranked below production code at the same score, but they are not excluded.
- The code scanner does not see a cipher written by hand (pdfminer's own RC4, for example), an algorithm named in a variable (`hashlib.new(name)`, JJWT's `JcaTemplate`, a Node or WebCrypto name chosen at runtime), or calls inside f-string expressions. It does not read names re-exported through your own modules. A Go package with the same name as a standard one (pion's own `elliptic`) is read only by what it calls.
- It reports that an algorithm is used, not what for: a SHA-1 used only to name image files is reported like one used in a signature, and the reviewer marks it a false positive.
- Cipher lists are read as OpenSSL 1.1.0 and later define their words; LibreSSL, BoringSSL, GnuTLS and Java use other names and rules, and OpenSSL 1.0.2, which has no security levels (they came in 1.1.0), defines some words differently. A list is checked file by file, not per server block. An unset list is reported only for nginx, whose default is fixed in its source; Apache and HAProxy then use the TLS library's or system default, which the scanner cannot see. When a whole repository is scanned, one cipher list anywhere under the same top-level folder counts as covering every nginx server there, so a server that does not in fact include it can be missed. TLS 1.3 lists (`Ciphersuites`) are not read. 3DES and RC4 are reported when the list names them or uses `MEDIUM`, `ALL` or `COMPLEMENTOFDEFAULT`; on a build with weak ciphers enabled, other words such as `ECDHE` or `kRSA` also bring them in, and that is not reported. Where an alias removes only part of a kind (for example `!SHA1` removes the anonymous ECDH suites but not anonymous DH), the scanner keeps the kind, so it can over-report but does not miss; the same holds after a bare `kRSA`, which also brings the static-RSA NULL suites that a later `!kRSA` would remove.

## Tests

```bash
cd qready
python3 -m pytest -q
```

The tests cover:
- the spec's risk test vectors and score bounds;
- every rule family, against fixtures in each language;
- real code we did not write: the Python scanner was checked by hand, finding by finding, on PyJWT 2.15.0, pypdf 6.17.0, reportlab 5.0.1, pdfminer.six 20260107, requests 2.34.2, urllib3 2.8.0, mcp 2.3.0, httpx2 2.13.1, protobuf 7.36.1, starlette 1.7.0, python-docx 1.2.0, python-pptx 1.0.2 and mypy 2.3.1. That review found PyJWT's ECDSA signing, pypdf's RC4 and reportlab's PDF encryption missed, and type checks and lookup tables reported at high confidence. All are fixed, with a regression test for each pattern (`tests/test_code_imports.py`), and the tests fail if any of the fixes is undone;
- the same review for the other languages: Node `jose` 6.3.1, `ssh2` 2.0.0, `sshpk` 1.18.0, `web-push` 4.0.0, `jsonwebtoken` 9.0.3 and `http-signature` 1.4.0; Go `go-jose` v4.0.4, `golang-jwt` v5.2.1 and `pion/dtls` v2.2.12; Java `jsch` 0.2.20, `nimbus-jose-jwt` 9.40 and `jjwt` 0.12.6; C OpenSSH 9.9p1, curl 8.11.1 and libssh2 1.11.1; and C# `jwt` 13.0.0 (jwt-dotnet). Every change to the findings was checked by hand. It found and fixed: `jose` read as empty because its code ships in `dist/`; WebCrypto names chosen by a condition; Go verify, decrypt, DSA and curve25519 calls; Java EdDSA, XDH, RC4, Triple DES, `RSASSA-PSS`, KeyFactory key loading and signature names held in constants; C# keys from certificates and RSA paddings; 16 PEM header constants in parsers reported as private keys (while keeping test keys split across C line continuations or quoted in transcripts); 51 files under OpenSSH's `regress/` and `testdata/` not labelled as tests; and libssh2's HMAC-MD5 reported as a broken hash. Findings went from 344 to 420; the same scan of every installed Python package lost one finding (the `cryptography` package's own PEM header constant) and gained none (`tests/test_code_js.py`, `tests/test_code_java_go.py`);
- TLS cipher lists (`tests/test_config_ciphers.py`): the reading of each word was checked against the OpenSSL 1.1.1 and 3.0 source (`ssl/ssl_ciph.c`, `ssl/s3_lib.c`, `ssl/ssl_cert.c`), httpd 2.4's `ssl_engine_config.c` and `openssl ciphers -s -v`. A differential test compares the reading with the local `openssl` on real-world lists (they must match exactly) and on random strings (nothing may be missed); in a run of about 24,000 random strings it missed nothing. The test fails if any of 29 deliberate breakages of the reader is made. The scanner was also run on the cipher lists in the nginx, Apache httpd, certbot (including its Debian, CentOS 7 and Gentoo Apache samples), h5bp server-configs and HAProxy example configurations, and every finding was checked by hand. That found and fixed Apache's appended exclusions, `RC4+RSA` losing RC4, `EXPORT56` read as all export suites, `@SECLEVEL` written after a word, and TLS 1.3-only files hiding findings;
- CBOM validity: every CBOM is checked against the official CycloneDX 1.6 schema (vendored in `tests/fixtures/cyclonedx-1.6`), and quantum security levels are stated only when known;
- detection accuracy on a labelled corpus (`tests/fixtures/bench`). It mixes real calls with decoys: the same calls in comments, docstrings, prose strings, imports and look-alike names. The test requires precision and recall of 1.0. The previous scanner scored precision 0.32 and recall 0.78 on it. We wrote this corpus ourselves, so it is a regression guard, not an independent benchmark;
- the lexer, key-size resolution and the weak-key warning;
- dependency manifests in five ecosystems, version comparison and unpinned versions;
- lockfiles in ten formats, direct versus transitive, the project's own packages, and a 3 MB lockfile;
- signed review sign-off: two signers passing, one person alone refused for a risk-lowering Critical decision (including a second name with the same key), confirmations needing one signer, unsigned rows, an edited sheet, another scan, the roster (impostor key, unlisted name), the advisory certification check leaving the level unchanged, `--require-signoff`, and tampered sign-offs;
- the migration plan: a low-scoring library pulled into Phase 1 by a Critical fix, certificates before the settings and signature code that use them, the firmware update key before firmware fixes, key rotation and unread content with no prerequisites, resistant items taking no part, and `plan.json` in the signed bundle;
- the CI gate: a new Critical use failing, an approved exception passing it, an expired exception no longer applying, fixes and edited lines passing, ceilings, post-quantum removal, test code ignored unless the policy says otherwise, SARIF with only violations as errors, malformed policies refused, and the workflow example parsing;
- migration progress: the four-scan worked example, edited lines not counted as fixes, post-quantum removals flagged, projections that are on track, too slow, or never reach zero, input order not mattering, and refusal of one scan, duplicate dates, mixed assets and a tampered bundle;
- the review round trip: IDs stable across line moves, sheet validation, score effects, the CLI flow, carry-forward, and refusal of tampered scans or unknown IDs;
- endpoint probes against local TLS servers and a fake SSH server, and an endpoint-only scan through the CLI;
- certificate parsing;
- binary scanning: each constant table, ML-KEM and ML-DSA NTT roots checked against the reference implementations' published tables, library versions, symbols and parameter sets, embedded certificates and keys (with no key material in the output and no duplicate from a certificate's own key), a bare PEM header, nested containers (zip, xz, tar), Intel HEX and S-record, unreadable and encrypted content, files that are not binaries, the fictional firmware package end to end through the CLI, `--no-binaries`, the signed inventory carried through a review, and binary-component evidence pinned by SHA-384;
- SSH and TLS configuration files;
- hybrid detection;
- the supply-chain view: inheritance through the tree, the no-cryptography exemption and the two ways it lapses, scope gaps, unregistered claims, fix windows, expiry, shared cryptography, determinism, refusal of a tampered register, and programme validation including cycles;
- QRbD certification end to end: assessment, approval, publication, a fix window, suspension, reinstatement and expiry. The v0.9 rules too: suspension after 120 days without fresh evidence and reinstatement by rescan, recording every surveillance run, final withdrawal, appeals (deadline, new panel, forged refusal), declared binary components, and disclosed exceptions. Also conflict-of-interest and panel rules, level inflation, tampered assessments and registers, a foreign issuer key, evidence the scan missed, stale evidence, understated secrecy life, legacy exception end dates, and the supplier tree;
- an end-to-end scan, including a check that tampering with the output is caught.

## Layout

```
qready/
  qready/
    rules.py          detection rules (one canonical record per rule)
    lexer.py          code view: comments, prose strings and imports blanked
    scanners/code.py  source code scanner
    scanners/pki.py   certificate scanner (and SSH public keys, scanners/sshkeys.py; JSON Web Keys, scanners/jwk.py; OpenPGP keys, scanners/openpgp.py; certificates and keys in configuration, scanners/embedded.py; Java keystores and PKCS#12, scanners/keystore.py with scanners/der.py; OpenPGP signatures and RPM packages, scanners/pgpsig.py; Sigstore bundles and attestations, scanners/sigstore.py; DNSSEC keys and signatures, scanners/dnssec.py)
    scanners/config.py SSH and TLS configuration scanner (and strongSwan and WireGuard, scanners/vpn.py; OpenVPN, scanners/openvpn.py; Postfix, scanners/postfix.py; Dovecot, scanners/dovecot.py; PostgreSQL, scanners/postgres.py; Redis and Valkey, scanners/redis.py; lighttpd, scanners/lighttpd.py)
    scanners/deps.py  dependency manifest scanner
    scanners/binary.py compiled code and firmware scanner (code signatures: scanners/codesign.py)
    probe.py          live TLS and SSH endpoint probe
    review.py         finding IDs, review sheet, applying decisions
    signoff.py        signed review sign-off and the two-person rule
    plan.py           migration plan: workstreams, prerequisites, order
    progress.py       migration progress across signed scans
    gate.py           CI gate: policy, exceptions, SARIF
    risk.py           P = I x V x U, three scenarios
    cbom.py           CycloneDX 1.6 CBOM
    evidence.py       manifest, ML-DSA-65 signing and verification
    report.py         PDF report
    certify.py        QRbD assessment, certificate, register, surveillance
    supply.py         a prime's supply-chain view over the register
    cli.py            the qr command
    server.py         qr serve: the Q-Platform JSON API on 127.0.0.1
    lab.py            Q-Lab: classical, hybrid and post-quantum TLS handshakes measured
    web/app/          the built Q-Platform app, served by qr serve at /
    web/index.html    the classic single-page console, served at /classic
  examples/qrbd/      a fictional applicant and product for the certification flow
  examples/firmware/  a fictional firmware update package and its signed scan
  examples/progress/  a fictional product scanned quarterly, and its progress report
  examples/ci/        CI gate policy, GitHub Actions workflow and demo
  platform-ui/        the Q-Platform app's source (React, TypeScript, Vite)
  deploy/             hosting the demo: steps, settings and limits (Dockerfile at the top)
  tests/
```
