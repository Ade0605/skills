"""CycloneDX 1.6 cryptography bill of materials (CBOM)."""

from __future__ import annotations

import uuid
from collections import OrderedDict
from datetime import datetime, timezone

from . import __version__
from .models import Finding

# NIST post-quantum security categories (FIPS 203 and 204, and the NIST PQC call for proposals):
# 1, 3 and 5 are as hard as key search on AES-128, -192 and -256; 2 and 4 as collision search on
# SHA-256 and SHA-384. Only exact, known parameter sets are listed.
_PQ_LEVEL = {
    ("ML-KEM", "512"): 1, ("ML-KEM", "768"): 3, ("ML-KEM", "1024"): 5,
    ("ML-DSA", "44"): 2, ("ML-DSA", "65"): 3, ("ML-DSA", "87"): 5,
    ("AES", "128"): 1, ("AES", "192"): 3, ("AES", "256"): 5,
    ("AES-128", None): 1, ("AES-192", None): 3, ("AES-256", None): 5,
    ("SHA-256", None): 2, ("SHA-384", None): 4,
    ("X25519MLKEM768", None): 3, ("SecP256r1MLKEM768", None): 3, ("SecP384r1MLKEM1024", None): 5,
}


def nist_quantum_level(f: Finding) -> int | None:
    """NIST post-quantum security category, 0 for an algorithm a quantum computer breaks. None
    when it is not known: no parameter set was found (ML-KEM in a binary, AES of unknown key length),
    several are possible, the status is unknown, or it depends on the partner in a hybrid. A CBOM
    should say nothing rather than state a wrong level."""
    if "hybrid" in (f.params or "") or f.quantum_status == "unknown":
        return None
    if f.quantum_status == "broken":
        return 0
    return _PQ_LEVEL.get((f.algorithm, f.params), _PQ_LEVEL.get((f.algorithm, None)) if f.params is None else None)


def _occurrences(items: list[Finding]) -> dict:
    return {"occurrences": [
        {k: v for k, v in {"location": f.path, "line": f.line, "additionalContext": f.rule_id}.items()
         if v is not None}
        for f in items
    ]}


def _properties(items: list[Finding]) -> list[dict]:
    return [
        {"name": "qready:quantumStatus", "value": items[0].quantum_status},
        {"name": "qready:maxPriorityCentral", "value": f"{max(i.scores.get('central', 0) for i in items):.2f}"},
    ] + [{"name": "qready:keyId", "value": k} for k in sorted({i.key_id for i in items if i.key_id})]


def _ref(label: str) -> str:
    return "crypto/" + "".join(c if c.isalnum() or c in "-." else "-" for c in label.lower())


CERT_RULES = ("qr.pki.certificate", "qr.bin.certificate")


def _certificate(f: Finding, n: int) -> dict:
    """A certificate as CycloneDX 1.6 describes one (cryptoProperties.certificateProperties). Only fields
    the finding holds: notValidAfter from the certificate's own notAfter (left out when a scan made
    before it was recorded holds only the day). subjectPublicKeyRef and signatureAlgorithmRef must point
    to a key and to the issuer's signature algorithm, which this CBOM does not list, so they are left out;
    the subject key's algorithm is a property instead."""
    props = {"certificateFormat": "X.509"}
    ext = f.path.rsplit(".", 1)[-1].lower() if f.module == "pki" and "." in f.path.rsplit("/", 1)[-1] else None
    if ext not in ("pem", "crt", "cer", "der", "cert"):  # a certificate inside a configuration file has none
        ext = None
    if ext:
        props["certificateExtension"] = ext
    if f.not_after and len(f.not_after) == 20:
        props["notValidAfter"] = f.not_after
    return {"type": "cryptographic-asset", "bom-ref": f"certificate/{f.id or n}", "name": f"X.509 certificate in {f.path}",
            "cryptoProperties": {"assetType": "certificate", "certificateProperties": props},
            "evidence": _occurrences([f]),
            "properties": _properties([f]) + [{"name": "qready:subjectPublicKeyAlgorithm", "value": f.label}]}


# the key formats each key rule finds, for relatedCryptoMaterialProperties.format
KEY_FORMATS = {
    "qr.pki.certificate": "X.509 certificate", "qr.bin.certificate": "X.509 certificate",
    "qr.bin.public-key": "SubjectPublicKeyInfo (PEM or DER)", "qr.bin.private-key": "PEM private key",
    "qr.ssh.public-key": "OpenSSH", "qr.ssh.cert-authority": "OpenSSH",
    "qr.jwk.public-key": "JWK", "qr.jwk.private-key": "JWK",
    "qr.pgp.public-key": "OpenPGP", "qr.pgp.private-key": "OpenPGP",
    "qr.pki.public-key": "PEM public key", "qr.pki.private-key": "PEM or PKCS#8 private key",
    "qr.pki.keystore-key": "Java keystore or PKCS#12",
    "qr.sign.authenticode": "Authenticode signature", "qr.sign.jar": "JAR signature",
    "qr.sign.apk": "APK signature", "qr.sign.openpgp": "OpenPGP signature", "qr.sign.rpm": "RPM signature",
    "qr.sign.sigstore": "Sigstore signature",
    "qr.dnssec.dnskey": "DNSKEY", "qr.dnssec.private-key": "BIND DNSSEC private key",
    "qr.dnssec.ds": "DNSSEC DS record", "qr.dnssec.rrsig": "DNSSEC RRSIG",
    "qr.cfg.wireguard-peer": "WireGuard public key", "qr.cfg.wireguard-private-key": "WireGuard private key",
}
PRIVATE_KEY_RULES = ("qr.bin.private-key", "qr.jwk.private-key", "qr.pgp.private-key", "qr.pki.private-key",
                     "qr.pki.keystore-key", "qr.dnssec.private-key", "qr.cfg.wireguard-private-key")


def _keys(findings: list[Finding]) -> list[dict]:
    """Each key the scan identified (by key_id, scanners/keyid.py) as a CycloneDX 1.6 related-crypto-material
    asset: its public half, and its private half too where that was found in a file. Only what the scan
    knows is set: the size only for RSA, DSA and ElGamal, whose modulus size is unambiguous; the expiry only
    for OpenPGP keys, whose expiry is the key's own (a certificate's validity is the certificate's)."""
    groups: "OrderedDict[tuple[str, str], list[Finding]]" = OrderedDict()
    for f in sorted(findings, key=lambda f: (f.key_id or "", f.path, f.line or 0)):
        if f.dismissed or not f.key_id or f.rule_id not in KEY_FORMATS:
            continue
        kind = "private-key" if f.rule_id in PRIVATE_KEY_RULES else "public-key"
        groups.setdefault((f.key_id, kind), []).append(f)
    out = []
    for (key_id, kind), items in groups.items():
        first = items[0]
        props: dict = {"type": kind, "id": key_id, "algorithmRef": _ref(first.label),
                       "format": " / ".join(sorted({KEY_FORMATS[i.rule_id] for i in items}))}
        if first.algorithm in ("RSA", "DSA", "ElGamal") and (first.params or "").isdigit():
            props["size"] = int(first.params)
        expiries = sorted(i.not_after for i in items if i.rule_id.startswith("qr.pgp.") and i.not_after
                          and len(i.not_after) == 20)
        if expiries:
            props["expirationDate"] = expiries[-1]
        out.append({"type": "cryptographic-asset", "bom-ref": f"key/{kind}/{key_id.split(':', 1)[1]}",
                    "name": f"{first.label} {kind.replace('-', ' ')}",
                    "cryptoProperties": {"assetType": "related-crypto-material", "relatedCryptoMaterialProperties": props},
                    "evidence": _occurrences(items), "properties": _properties(items)})
    return out


def build(findings: list[Finding], asset: str, as_of: datetime | None = None) -> dict:
    """One component per distinct algorithm and parameter set, with every occurrence. Findings an
    assessor dismissed as false positives are left out of the inventory."""
    groups: "OrderedDict[str, list[Finding]]" = OrderedDict()
    for f in sorted((f for f in findings if not f.dismissed), key=lambda f: (f.label, f.path, f.line or 0)):
        groups.setdefault(f.label, []).append(f)

    components = []
    for label, items in groups.items():
        first = items[0]
        if first.primitive == "library":
            # A library is a software component, not an algorithm: CycloneDX has a type for it.
            lib = {"type": "library", "bom-ref": "library/" + _ref(label).split("/", 1)[1], "name": first.algorithm}
            if first.params:
                lib["version"] = first.params
            components.append({**lib, "evidence": _occurrences(items), "properties": _properties(items)})
            continue
        if first.rule_id in ("qr.bin.unopened", "qr.pki.keystore-locked"):
            # Content the scan could not read: a file whose cryptography is unknown, not an algorithm.
            components.append({"type": "file", "bom-ref": "file/" + _ref(label).split("/", 1)[1], "name": label,
                               "evidence": _occurrences(items), "properties": _properties(items)})
            continue
        algo_props = {"primitive": first.primitive}
        level = nist_quantum_level(first)
        if level is not None:
            algo_props["nistQuantumSecurityLevel"] = level
        if first.params:
            algo_props["parameterSetIdentifier"] = first.params
        components.append({
            "type": "cryptographic-asset",
            "bom-ref": _ref(label),
            "name": label,
            "cryptoProperties": {"assetType": "algorithm", "algorithmProperties": algo_props},
            "evidence": _occurrences(items),
            "properties": _properties(items),
        })

    # each certificate as well, with its validity (the algorithm components above already count its key)
    certs = [f for f in findings if not f.dismissed and f.rule_id in CERT_RULES]
    components += [_certificate(f, n) for n, f in enumerate(sorted(certs, key=lambda f: (f.path, f.id)), 1)]
    components += _keys(findings)  # and each identified key, once however many times it appears

    stamp = (as_of or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "serialNumber": f"urn:uuid:{uuid.uuid4()}",
        "version": 1,
        "metadata": {
            "timestamp": stamp,
            "tools": {"components": [{"type": "application", "name": "qready-prototype", "version": __version__}]},
            "component": {"type": "application", "bom-ref": "asset", "name": asset},
        },
        "components": components,
    }
