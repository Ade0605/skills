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
from . import MAX_FILE_BYTES, iter_files, looks_like_test, note_unreadable, rel_path, sha384_hex, der, dnssec, embedded, jwk, keyid, keystore, openpgp, pgpsig, sigstore, sshkeys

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


_PGP_FP = re.compile(r"; fingerprint ([0-9A-F]{40}|[0-9A-F]{64})$")
_SIG_ISSUER = re.compile(r"; issuer (fingerprint|key ID) ([0-9A-F]+)")


def link_signatures(findings: list[Finding]) -> None:
    """Give each OpenPGP signature the key that made it, when the scan found that key: by its fingerprint, or by
    its key ID (a v4 key's ID is the low 64 bits of its fingerprint, a v6 key's the high 64, RFC 9580 5.5.4). The
    signature then takes the key's key ID, algorithm and size."""
    by_fp, by_id = {}, {}
    for f in findings:
        if f.rule_id in ("qr.pgp.public-key", "qr.pgp.private-key") and f.snippet and f.key_id:
            m = _PGP_FP.search(f.snippet)
            if m:
                fp = m.group(1)
                by_fp.setdefault(fp, f)
                by_id.setdefault(fp[-16:] if len(fp) == 40 else fp[:16], f)
    for f in findings:
        if f.rule_id not in ("qr.sign.openpgp", "qr.sign.rpm") or not f.snippet:
            continue
        m = _SIG_ISSUER.search(f.snippet)
        key = (by_fp if m.group(1) == "fingerprint" else by_id).get(m.group(2)) if m else None
        if key is not None:
            f.key_id, f.algorithm, f.params, f.quantum_status = key.key_id, key.algorithm, key.params, key.quantum_status
            f.snippet += "; signer key found in this scan" + (f" ({key.path})" if key.path != f.path else "")
    by_key = {}  # a Sigstore bundle signed with one's own key names it by its key_id (cosign's hint)
    for f in findings:
        if f.key_id and not f.rule_id.startswith("qr.sign."):
            by_key.setdefault(f.key_id, f)
    for f in findings:
        if f.rule_id == "qr.sign.sigstore" and f.algorithm == "unknown signer key" and f.key_id in by_key:
            key = by_key[f.key_id]
            f.algorithm, f.primitive, f.params, f.quantum_status = key.algorithm, key.primitive, key.params, key.quantum_status
            if f.snippet:
                f.snippet += "; signer key found in this scan" + (f" ({key.path})" if key.path != f.path else "")


def scan(root: Path) -> list[Finding]:
    out: list[Finding] = []
    for path in iter_files(root):
        try:
            if keystore.is_candidate(path):  # Java keystores and PKCS#12 files
                raw = path.read_bytes()
                if len(raw) <= MAX_FILE_BYTES and keystore.recognised(raw):
                    rel = rel_path(root, path)
                    out += keystore.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
                    continue
            if dnssec.is_candidate(path):  # DNSSEC keys, DS records and signatures in master files and BIND key files
                raw = path.read_bytes()
                if len(raw) <= MAX_FILE_BYTES:
                    rel = rel_path(root, path)
                    found = dnssec.scan_file(path, rel, raw, looks_like_test(rel), sha384_hex(raw))
                    if found:
                        out += found
                        continue
            if sigstore.is_candidate(path):  # Sigstore bundles, npm attestations, PEP 740 provenance
                raw = path.read_bytes()
                if len(raw) <= sigstore.MAX_JSON_BYTES:
                    rel = rel_path(root, path)
                    found = sigstore.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
                    if found:  # the bundle's base64 certificates are its own, not configuration
                        out += found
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
                    if path.suffix == ".pub":  # an exported OpenPGP key, or a PEM key (cosign.pub), may be named *.pub
                        out += openpgp.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
                        out += embedded.key_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
                continue
            if path.suffix.lower() == ".rpm":  # RPM packages: only the signature header, near the start, is read
                with path.open("rb") as fh:
                    head = fh.read(MAX_FILE_BYTES)
                rel = rel_path(root, path)
                out += pgpsig.scan_file(rel, head, looks_like_test(rel), sha384_hex(path.read_bytes()))
                continue
            if openpgp.is_candidate(path) or pgpsig.is_candidate(path):
                # OpenPGP keys and keyrings (.asc, .gpg, .pgp, .key), and signatures (.sig, .asc, InRelease)
                raw = path.read_bytes()
                if len(raw) <= MAX_FILE_BYTES:
                    rel = rel_path(root, path)
                    out += openpgp.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
                    out += pgpsig.scan_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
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
            out += embedded.key_file(rel, raw, looks_like_test(rel), sha384_hex(raw))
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
        except OSError as err:  # unreadable after all: leave it out and list it, not fail the scan
            note_unreadable(path, err)
    link_signatures(out)
    dnssec.link(out)
    return out
