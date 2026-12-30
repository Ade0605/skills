"""PKI scanner: reads certificates and public keys in PEM or DER files."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import dsa, ec, ed448, ed25519, rsa, x448, x25519

from ..models import Finding
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex, der, embedded, jwk, keyid, keystore, openpgp, sshkeys

CERT_SUFFIXES = {".pem", ".crt", ".cer", ".der", ".cert"}
FIX_CERT = "Plan a post-quantum certificate hierarchy (ML-DSA, with SLH-DSA for long-lived roots); issue hybrid or dual certificates during transition."


def _describe_key(key) -> tuple[str, str, str | None]:
    """Return (algorithm, primitive, params) for a public key."""
    if isinstance(key, rsa.RSAPublicKey):
        return "RSA", "pke", str(key.key_size)
    if isinstance(key, ec.EllipticCurvePublicKey):
        return "ECDSA", "signature", key.curve.name
    if isinstance(key, ed25519.Ed25519PublicKey):
        return "Ed25519", "signature", None
    if isinstance(key, ed448.Ed448PublicKey):
        return "Ed448", "signature", None
    if isinstance(key, dsa.DSAPublicKey):
        return "DSA", "signature", str(key.key_size)
    if isinstance(key, x25519.X25519PublicKey):
        return "X25519", "key-agree", None
    if isinstance(key, x448.X448PublicKey):
        return "X448", "key-agree", None
    m = re.fullmatch(r"ML(DSA|KEM)(\d+)PublicKey", type(key).__name__)  # cryptography's MLDSA65PublicKey, ...
    if m:
        return ("ML-DSA", "signature", m.group(2)) if m.group(1) == "DSA" else ("ML-KEM", "kem", m.group(2))
    return type(key).__name__, "unknown", None


# Post-quantum public key OIDs, from NIST's Computer Security Objects Register (csrc.nist.gov, algorithm
# registration): nistAlgorithms 2.16.840.1.101.3.4, sigAlgs .3, kems .4.
_SLH = ["SHA2-128s", "SHA2-128f", "SHA2-192s", "SHA2-192f", "SHA2-256s", "SHA2-256f",
        "SHAKE-128s", "SHAKE-128f", "SHAKE-192s", "SHAKE-192f", "SHAKE-256s", "SHAKE-256f"]
PQ_OIDS = {
    **{f"2.16.840.1.101.3.4.3.{17 + i}": ("ML-DSA", "signature", p) for i, p in enumerate(("44", "65", "87"))},
    **{f"2.16.840.1.101.3.4.3.{20 + i}": ("SLH-DSA", "signature", p) for i, p in enumerate(_SLH)},
    **{f"2.16.840.1.101.3.4.3.{32 + i}": ("HashML-DSA", "signature", p) for i, p in enumerate(("44", "65", "87"))},
    **{f"2.16.840.1.101.3.4.3.{35 + i}": ("HashSLH-DSA", "signature", p) for i, p in enumerate(_SLH)},
    **{f"2.16.840.1.101.3.4.4.{1 + i}": ("ML-KEM", "kem", p) for i, p in enumerate(("512", "768", "1024"))},
}


def describe_certificate(cert: x509.Certificate) -> tuple[str, str, str | None, str | None]:
    """(algorithm, primitive, params, key_id) of a certificate's key. A key type the cryptography library
    cannot load (SLH-DSA, for one) is named from its OID, and its key_id taken from the certificate's own
    SubjectPublicKeyInfo bytes."""
    oid = cert.public_key_algorithm_oid.dotted_string
    try:
        key = cert.public_key()
    except (UnsupportedAlgorithm, ValueError):
        key = None
    if key is not None:
        algorithm, primitive, params = _describe_key(key)
        if primitive == "unknown" and oid in PQ_OIDS:
            algorithm, primitive, params = PQ_OIDS[oid]
    else:
        algorithm, primitive, params = PQ_OIDS.get(oid, (f"key OID {oid}", "unknown", None))
    try:
        spki = der.certificate_spki(cert.public_bytes(serialization.Encoding.DER))
        kid = "sha256:" + hashlib.sha256(spki).hexdigest()
    except ValueError:
        kid = keyid.of(key)
    return algorithm, primitive, params, kid


def _status(algorithm: str) -> str:
    if algorithm.startswith(("ML-", "SLH-", "HashML-", "HashSLH-")):
        return "resistant"
    if algorithm in {"RSA", "ECDSA", "Ed25519", "Ed448", "DSA", "X25519", "X448"}:
        return "broken"
    return "unknown"


def _load_certs(raw: bytes) -> list[x509.Certificate]:
    if b"-----BEGIN CERTIFICATE-----" in raw:
        return x509.load_pem_x509_certificates(raw)
    try:
        return [x509.load_der_x509_certificate(raw)]
    except ValueError:
        return []


def scan(root: Path) -> list[Finding]:
    out: list[Finding] = []
    for path in iter_files(root):
        if keystore.is_candidate(path):  # Java keystores and PKCS#12 files
            raw = path.read_bytes()
            if len(raw) <= MAX_FILE_BYTES and keystore.recognised(raw):
                rel = rel_path(root, path)
                out += keystore.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
                continue
        if embedded.is_candidate(path):  # certificates and keys written into configuration
            raw = path.read_bytes()
            if len(raw) <= MAX_FILE_BYTES:
                rel = rel_path(root, path)
                out += embedded.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
        if sshkeys.is_key_file(path):  # SSH public keys: authorized_keys, known_hosts, *.pub
            raw = path.read_bytes()
            if len(raw) <= MAX_FILE_BYTES:
                rel = rel_path(root, path)
                out += sshkeys.scan_file(path, rel, raw, looks_like_test(rel), sha384_hex(raw))
                if path.suffix == ".pub":  # an exported OpenPGP key may also be named *.pub
                    out += openpgp.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
            continue
        if openpgp.is_candidate(path):  # OpenPGP keys and keyrings: .asc, .gpg, .pgp, .key
            raw = path.read_bytes()
            if len(raw) <= MAX_FILE_BYTES:
                rel = rel_path(root, path)
                out += openpgp.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
            continue
        if path.suffix.lower() in jwk.SUFFIXES:  # JSON Web Keys and key sets
            raw = path.read_bytes()
            if len(raw) <= MAX_FILE_BYTES:
                rel = rel_path(root, path)
                out += jwk.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
            continue
        if path.suffix.lower() not in CERT_SUFFIXES:
            continue
        raw = path.read_bytes()
        if len(raw) > MAX_FILE_BYTES:
            continue
        try:
            certs = _load_certs(raw)
        except ValueError:
            continue
        rel = rel_path(root, path)
        for i, cert in enumerate(certs):
            algorithm, primitive, params, kid = describe_certificate(cert)
            sig = cert.signature_algorithm_oid._name
            expires = cert.not_valid_after_utc.date().isoformat()
            subject = cert.subject.rfc4514_string() or "(empty subject)"
            out.append(Finding(
                rule_id="qr.pki.certificate", module="pki", algorithm=algorithm, primitive=primitive,
                key_id=kid,
                quantum_status=_status(algorithm), params=params, path=rel, line=None,
                confidence="high", fix_hint=FIX_CERT, file_sha384=sha384_hex(raw),
                snippet=f"certificate #{i + 1}: {subject}; signed with {sig}; expires {expires}",
                in_tests=looks_like_test(rel), not_after=cert.not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            ))
    return out
