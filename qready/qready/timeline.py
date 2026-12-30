"""When each quantum-vulnerable public-key use stops being acceptable under NIST IR 8547.

Source: NIST IR 8547, "Transition to Post-Quantum Cryptography Standards", final, October 2026
(https://doi.org/10.6028/NIST.IR.8547), Tables 2 and 4. For quantum-vulnerable digital signatures
(ECDSA, EdDSA, RSA) and key establishment (finite-field DH and MQV, elliptic-curve DH and MQV, RSA)
at 112 bits of classical security strength or more (EdDSA: 128 or more), every row's transition
is "Deprecated after 2030" and "Disallowed after 2035". In the report's words: "NIST will deprecate all
quantum-vulnerable cryptography after 2030 and disallow its use under NIST standards and guidelines
after 2035."

This replaces the initial public draft (November 2024), under which only 112-bit uses were to be
deprecated after 2030 and uses of 128 bits or more were simply disallowed after 2035.

Deprecated: "may be used, but there is some security risk" (SP 800-131A terms, quoted in the report).
Disallowed: "no longer allowed for the stated purpose". Strengths follow SP 800-57 Part 1: RSA and
finite-field DH of 2048 bits = 112, 3072 bits and above = 128 or more; elliptic curves of 224 bits =
112, 256 bits and above = 128 or more. Below 112 bits a use is outside these tables and already
disallowed (SP 800-131A). A use whose key size the scan did not record gets the same dates, since they
hold at every strength from 112 bits up, with a note that below 112 bits it is already disallowed.
Nothing here guesses a size.

US federal agencies have an earlier deadline the report also cites: OMB Memorandum M-26-15 requires
"high value assets, high impact systems, and other systems with highly sensitive data to transition to
quantum-resistant key establishment by December 31, 2030" (see deadlines.py).

Symmetric algorithms and hashes are outside these public-key tables and are left out, as are uses
already post-quantum or hybrid.
"""

from __future__ import annotations

import re

SOURCE = "NIST IR 8547 (final, October 2026), Tables 2 and 4"
DEPRECATED_AFTER, DISALLOWED_AFTER = 2030, 2035

_CURVE_112 = ("p-224", "p224", "secp224r1", "secp224k1", "brainpoolp224r1")
_CURVE_128 = ("p-256", "p256", "secp256r1", "prime256v1", "secp256k1", "brainpoolp256r1", "x25519", "ed25519", "curve25519",
              "p-384", "p384", "secp384r1", "brainpoolp384r1", "x448", "ed448", "curve448",
              "p-521", "p521", "secp521r1", "brainpoolp512r1")


def family(label: str) -> str | None:
    """rsa, ecc or ffc for quantum-vulnerable public-key algorithms; None for anything else."""
    low = label.lower()
    if "ml-kem" in low or "mlkem" in low or "ml-dsa" in low or "slh-dsa" in low:
        return None  # post-quantum or hybrid
    if low.startswith("rsa"):
        return "rsa"
    if low.startswith(("ec", "x25519", "x448", "ed25519", "ed448", "curve25519", "secp", "p-", "brainpool")):
        return "ecc"
    if low.startswith(("dh", "ffdh", "diffie", "modp", "dsa", "elgamal")):  # finite-field discrete logs
        return "ffc"
    return None


def strength(label: str, params) -> int | None:
    """Security strength in bits (SP 800-57), or None if the scan did not record the key size."""
    fam = family(label)
    text = f"{label} {params or ''}".lower()
    if fam == "ecc":
        if any(c in text for c in _CURVE_112):
            return 112
        if any(c in text for c in _CURVE_128):
            return 128
        return None
    if fam in ("rsa", "ffc"):
        # only modulus sizes: "AES_128" or "SHA256" in a cipher-suite name is not a key size
        m = re.search(r"(?<!\d)(512|768|1024|1536|2048|3072|4096|6144|7680|8192|15360)(?!\d)", text)
        if not m:
            g = re.search(r"group\s*(\d+)", text)  # IKE/MODP group numbers (RFC 3526)
            bits = {14: 2048, 15: 3072, 16: 4096, 17: 6144, 18: 8192, 1: 768, 2: 1024, 5: 1536}.get(int(g.group(1))) if g else None
        else:
            bits = int(m.group(1))
        if bits is None:
            return None
        return 80 if bits < 2048 else 112 if bits < 3072 else 128
    return None


def transition(label: str, params) -> dict | None:
    """IR 8547's transition for one use, or None if the use is outside its public-key tables."""
    fam = family(label)
    if fam is None:
        return None
    s = strength(label, params)
    low = label.lower()
    if low.startswith(("dsa", "elgamal")):  # outside IR 8547's tables: no longer, or never, NIST-approved
        return {"family": fam, "strength": s, "deprecated_after": None, "disallowed_after": None, "certain": True,
                "not_approved": True, "text": DSA_TEXT if low.startswith("dsa") else ELGAMAL_TEXT}
    dates = f"deprecated after {DEPRECATED_AFTER}, disallowed after {DISALLOWED_AFTER}"
    if s is None:
        return {"family": fam, "strength": None, "deprecated_after": DEPRECATED_AFTER, "disallowed_after": DISALLOWED_AFTER,
                "certain": False, "text": f"key size not recorded: {dates} (below 112 bits it is already disallowed)"}
    if s < 112:
        return {"family": fam, "strength": s, "deprecated_after": None, "disallowed_after": None, "certain": True,
                "text": "below 112 bits: already disallowed (SP 800-131A)"}
    return {"family": fam, "strength": s, "deprecated_after": DEPRECATED_AFTER, "disallowed_after": DISALLOWED_AFTER,
            "certain": True, "text": dates}


DSA_TEXT = ("no longer approved for creating signatures (FIPS 186-5, 2023-02-03); it may only verify "
            "signatures made before then")
ELGAMAL_TEXT = "not a NIST-approved algorithm (not in SP 800-131A), so IR 8547's dates do not apply"


def impact(scans: list[tuple[str, str, list]]) -> dict:
    """scans: (scan id, asset, live findings) for the latest scan of each asset. Every quantum-vulnerable
    public-key use, with its transition, and the counts per milestone."""
    rows = []
    for sid, asset, findings in scans:
        for f in findings:
            if f.quantum_status not in ("broken", "unknown"):
                continue
            t = transition(f.label, f.params)
            if t is None:
                continue
            rows.append({"scan": sid, "asset": asset, "id": f.id, "algorithm": f.label, "band": f.band, "path": f.path,
                         "line": f.line, **t})
    count = lambda pred: sum(1 for r in rows if pred(r))  # noqa: E731
    return {
        "source": SOURCE, "uses": rows,
        "totals": {
            "already_disallowed": count(lambda r: r.get("not_approved") or
                                        r["strength"] is not None and r["strength"] < 112),
            "deprecated_after_2030": count(lambda r: not r.get("not_approved") and
                                           r["strength"] is not None and r["strength"] >= 112),
            "size_not_recorded": count(lambda r: not r.get("not_approved") and r["strength"] is None),
            "all": len(rows)},
        "assets": len(scans),
    }
