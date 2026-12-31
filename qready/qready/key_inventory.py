"""The estate's keys, one row per key, wherever and in whatever format each was found.

Every key finding in the latest scan of each asset (X.509 certificates, SSH, JWK, OpenPGP, keys in
firmware, DNSSEC) is grouped by its key_id: the SHA-256 of the key's SubjectPublicKeyInfo (scanners/keyid.py).
The same key in a certificate on one asset and an SSH file on another is therefore one row with two
uses. A key used by more than one asset is shared: one compromise reaches all of them, and all of them
have to move together when the key is replaced. A key whose private half was found in a file is exposed.
"""

from __future__ import annotations

KINDS = {
    "qr.pki.certificate": "X.509 certificate", "qr.bin.certificate": "X.509 certificate in firmware",
    "qr.bin.public-key": "public key in firmware", "qr.bin.private-key": "private key in firmware",
    "qr.ssh.public-key": "SSH key", "qr.ssh.cert-authority": "SSH certificate authority",
    "qr.jwk.public-key": "JSON Web Key", "qr.jwk.private-key": "JSON Web Key with private part",
    "qr.pgp.public-key": "OpenPGP key", "qr.pgp.private-key": "OpenPGP secret key",
    "qr.pki.public-key": "PEM public key", "qr.pki.private-key": "private key in a file",
    "qr.pki.keystore-key": "private key in a keystore",
    "qr.sign.authenticode": "Authenticode signature", "qr.sign.jar": "JAR signature",
    "qr.sign.apk": "APK signature", "qr.sign.openpgp": "OpenPGP signature", "qr.sign.rpm": "RPM signature",
    "qr.sign.sigstore": "Sigstore signature",
    "qr.dnssec.dnskey": "DNSSEC key", "qr.dnssec.private-key": "DNSSEC private key file",
    "qr.dnssec.ds": "DNSSEC DS record", "qr.dnssec.rrsig": "DNSSEC signatures",
    "qr.cfg.wireguard-peer": "WireGuard peer key", "qr.cfg.wireguard-private-key": "WireGuard private key in a config",
}
PRIVATE = {"qr.bin.private-key", "qr.jwk.private-key", "qr.pgp.private-key", "qr.pki.private-key", "qr.dnssec.private-key",
           "qr.cfg.wireguard-private-key"}
LIMITS = [
    "Keys are matched by their public key (SubjectPublicKeyInfo SHA-256), so a renewed certificate with the "
    "same key is the same key, and the same key in two formats is one key.",
    "Keys with no SPKI encoding (ElGamal, the composite post-quantum OpenPGP keys, SLH-DSA), symmetric JWKs, "
    "private keys that could not be parsed, and findings from scans made before key IDs were recorded "
    "are listed as not identified, and are not matched.",
    "Only keys in the files scanned are seen: keys held in HSMs, cloud key stores or on devices not scanned "
    "are not.",
]


def _use(scan: dict, f) -> dict:
    return {"asset": scan["asset"], "scan": scan["id"], "path": f.path, "line": f.line, "kind": KINDS[f.rule_id],
            "private": f.rule_id in PRIVATE, "expires": (f.not_after or "")[:10] or None, "finding": f.id}


def build(scans: list[tuple[dict, list]]) -> dict:
    """scans: (scan, its findings) for the latest scan of each asset."""
    keys: dict[str, dict] = {}
    unidentified = []
    for scan, findings in scans:
        for f in findings:
            if f.rule_id not in KINDS or f.dismissed:
                continue
            if not f.key_id:
                unidentified.append({**_use(scan, f), "algorithm": f.label, "quantum_status": f.quantum_status})
                continue
            k = keys.setdefault(f.key_id, {"key_id": f.key_id, "algorithm": f.label, "quantum_status": f.quantum_status,
                                           "uses": []})
            k["uses"].append(_use(scan, f))
    rows = []
    for k in keys.values():
        assets = sorted({u["asset"] for u in k["uses"]})
        expiries = sorted(u["expires"] for u in k["uses"] if u["expires"])
        rows.append({**k, "assets": assets, "formats": sorted({u["kind"] for u in k["uses"]}),
                     "shared": len(assets) > 1, "private_exposed": any(u["private"] for u in k["uses"]),
                     "latest_expiry": expiries[-1] if expiries else None})
    rows.sort(key=lambda r: (not r["private_exposed"], not r["shared"], r["quantum_status"] != "broken",
                             -len(r["uses"]), r["key_id"]))
    vulnerable = [r for r in rows if r["quantum_status"] == "broken"]
    return {
        "keys": rows, "unidentified": unidentified,
        "totals": {"keys": len(rows), "quantum_vulnerable": len(vulnerable),
                   "shared_between_assets": sum(r["shared"] for r in rows),
                   "in_more_than_one_format": sum(len(r["formats"]) > 1 for r in rows),
                   "private_exposed": sum(r["private_exposed"] for r in rows),
                   "uses": sum(len(r["uses"]) for r in rows), "unidentified_uses": len(unidentified)},
        "assets": len(scans), "limits": LIMITS,
    }
