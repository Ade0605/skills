"""PKI scanner: reads certificates and public keys in PEM or DER files."""

from __future__ import annotations

from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import dsa, ec, ed448, ed25519, rsa, x448, x25519

from ..models import Finding
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex, embedded, jwk, keyid, openpgp, sshkeys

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
    if isinstance(key, (x25519.X25519PublicKey, x448.X448PublicKey)):
        return "X25519", "key-agree", None
    name = type(key).__name__
    if "MLDSA" in name:
        return "ML-DSA", "signature", None
    return name, "unknown", None


def _status(algorithm: str) -> str:
    if algorithm.startswith("ML-") or algorithm.startswith("SLH-"):
        return "resistant"
    if algorithm in {"RSA", "ECDSA", "Ed25519", "Ed448", "DSA", "X25519"}:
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
            algorithm, primitive, params = _describe_key(cert.public_key())
            sig = cert.signature_algorithm_oid._name
            expires = cert.not_valid_after_utc.date().isoformat()
            subject = cert.subject.rfc4514_string() or "(empty subject)"
            out.append(Finding(
                rule_id="qr.pki.certificate", module="pki", algorithm=algorithm, primitive=primitive,
                key_id=keyid.of(cert.public_key()),
                quantum_status=_status(algorithm), params=params, path=rel, line=None,
                confidence="high", fix_hint=FIX_CERT, file_sha384=sha384_hex(raw),
                snippet=f"certificate #{i + 1}: {subject}; signed with {sig}; expires {expires}",
                in_tests=looks_like_test(rel), not_after=cert.not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
            ))
    return out
