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
| `--no-snippets` | Keep no code snippets in the evidence | off |
| `--key` | Collector signing key (created on first use) | `~/.qready/collector_mldsa65.key` |
| `--out` | Empty output folder | required |

## What it produces

| File | Contents |
|---|---|
| `report.pdf` | Summary by priority band, asset profile and method, first-cut migration order, top 25 findings |
| `findings.jsonl` | Every finding: rule, algorithm, parameters, location, file hash, snippet (at most 5 lines), scores under the early, central and late Q-Day scenarios |
| `cbom.json` | CycloneDX 1.6 CBOM, one cryptographic asset per algorithm, with every occurrence as evidence |
| `manifest.json` | SHA-384 hash of every file above |
| `manifest.sig` | ML-DSA-65 (FIPS 204) signature over the manifest |
| `collector.pub` | The collector's public key |

`qr verify` checks the signature and every hash, so any change after the scan is caught. Pass `--pubkey` to check against a key you trust rather than the one inside the folder.

## How it scores

P = I × V × U for each use, under three Q-Day scenarios (early 2030, central 2033, late 2037). This is exactly the formula and test vectors in section 6 of the engineering spec:

- V = base(quantum status) × exposure. Base values are: broken 1.0, unknown 0.7, weakened 0.4, resistant 0.05.
- U = min(2, max(0, 1 + ((x + y) − z) / 5)).

P runs from 0 to 10. The bands are Critical (4 or more), High (2 to 3.99), Medium (1 to 1.99) and Low (below 1). The weights are a starting calibration, to be tuned against assessor decisions.

## What it detects

There are about 75 rules covering Python, Java/Kotlin, Go, C/C++ (OpenSSL), JavaScript/TypeScript and C#, plus private keys committed to source. They cover RSA, ECC, ECDSA, ECDH, EdDSA, X25519, DH, DSA, MD5, SHA-1, SHA-256, AES, legacy TLS, and the post-quantum ML-KEM, ML-DSA and X25519MLKEM768. A certificate scanner reads PEM and DER certificates.

A classical key exchange in the same file as ML-KEM is treated as half of a hybrid. Its status becomes resistant, but its confidence drops to medium so an assessor confirms it.

## Known limits

- Pattern matching cannot see algorithms chosen at runtime or hidden inside in-house wrappers, and it can match code in comments.
- Binaries, network endpoints, SSH, dependency analysis, exposure set per use, and the assessor review workflow are not built yet (engineering spec v0.1).
- Findings in test code are labelled and ranked below production code at the same score, but they are not excluded.

## Tests

```bash
cd qready
python3 -m pytest -q
```

The tests cover:
- the spec's risk test vectors and score bounds;
- every rule family, against fixtures in each language;
- certificate parsing;
- hybrid detection;
- an end-to-end scan, including a check that tampering with the output is caught.

## Layout

```
qready/
  qready/
    rules.py          detection rules (one canonical record per rule)
    scanners/code.py  source code scanner
    scanners/pki.py   certificate scanner
    risk.py           P = I x V x U, three scenarios
    cbom.py           CycloneDX 1.6 CBOM
    evidence.py       manifest, ML-DSA-65 signing and verification
    report.py         PDF report
    cli.py            the qr command
  tests/
```
