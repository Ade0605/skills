"""Certificates and keys inside configuration files.

Configuration often carries certificates and keys as values rather than files:

* PEM blocks written inline, as in Helm values or a JSON string with \\n escapes;
* base64-encoded PEM, as in Kubernetes Secrets (data: tls.crt, tls.key, ca.crt) and kubeconfig files
  (certificate-authority-data, client-certificate-data, client-key-data);
* base64-encoded DER certificates, as in SAML metadata (<ds:X509Certificate>) and many JSON APIs.

Each certificate is parsed with the cryptography library and reported like a certificate file
(qr.pki.certificate), with the name of the setting it sits under. Public keys are reported as
qr.pki.public-key. A private key is reported as qr.pki.private-key, parsed in memory only to name its
algorithm and its public key's key_id, and never copied. Plain-text PEM private keys with the
RSA, EC, DSA or OPENSSH header are left to the any-file rules (qr.any.*), which already report them.
"""

from __future__ import annotations

import base64
import binascii
import re

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization

from ..models import Finding
from . import keyid

SUFFIXES = {".yaml", ".yml", ".json", ".toml", ".ini", ".conf", ".cfg", ".env", ".properties", ".tf",
            ".tfvars", ".hcl", ".xml", ".tpl", ".ovpn"}
NAMES = {"kubeconfig", "config"}  # a kubeconfig is often just "config" (in .kube/)
FIX_EMBEDDED_KEY = ("A private key is written into this configuration: anyone who can read the file or its history "
                    "can use it. Rotate the key and load it from a secrets manager instead.")
_PEM = re.compile(r"-----BEGIN ([A-Z0-9 ]+)-----(.*?)-----END \1-----", re.S)
_B64 = re.compile(r"(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{120,}={0,2}(?![A-Za-z0-9+/=])")
_KEY = re.compile(r"""["']?([A-Za-z0-9_.\-]{1,64})["']?\s*[:=]\s*["']?\s*$""")
_TAG = re.compile(r"<(?:[A-Za-z0-9_]+:)?([A-Za-z0-9_]{1,64})>\s*$")
_XML_CERT = re.compile(r"<(?:[A-Za-z0-9_]+:)?X509Certificate>\s*([A-Za-z0-9+/=\s]{100,}?)\s*</(?:[A-Za-z0-9_]+:)?X509Certificate>")
_LEFT_TO_ANY_RULES = {"RSA PRIVATE KEY", "EC PRIVATE KEY", "DSA PRIVATE KEY", "OPENSSH PRIVATE KEY"}
_MAX_VALUES = 2000
_LIST_KEY = re.compile(r"""^-?\s*["']?([A-Za-z0-9_.\-]{1,64})["']?\s*[:=]\s*\[?\s*$""")
_LIST_LOOKBACK = 50


def is_candidate(path) -> bool:
    return path.suffix.lower() in SUFFIXES or (path.name in NAMES and path.parent.name == ".kube") or \
        path.name == "kubeconfig"


def _setting(text: str, at: int) -> str | None:
    """The name of the YAML/JSON/INI key or XML element just before position at, on its line."""
    start = text.rfind("\n", 0, at) + 1
    before = text[start:at]
    m = _KEY.search(before) or _TAG.search(before)
    if m:
        return m.group(1)
    if before.strip() in ("", "|", ">", "|-", ">-"):  # a YAML block scalar: the key is on an earlier line
        prev = text.rfind("\n", 0, max(start - 1, 0)) + 1
        m = _KEY.search(text[prev:start - 1].rstrip().rstrip("|>-").rstrip())
        if m:
            return m.group(1)
    if before.strip() in ("", '"', "'", "-", '- "', "- '"):  # an item of a JSON or YAML list: the list's key
        end = start - 1
        for _ in range(_LIST_LOOKBACK):
            if end <= 0:
                break
            prev = text.rfind("\n", 0, end) + 1
            line = text[prev:end].strip()
            if line.startswith(("-", '"', "'")) and not _LIST_KEY.match(line):
                end = prev - 1  # another item of the same list
                continue
            m = _LIST_KEY.match(line)
            return m.group(1) if m else None
    return None


def _clean(block: str) -> bytes:
    """A PEM block as written in configuration: JSON \\n escapes, YAML indentation and quotes removed."""
    block = block.replace("\\r", "").replace("\\n", "\n")
    lines = [ln.strip().strip("\"',") for ln in block.splitlines()]
    return ("\n".join(ln for ln in lines if ln) + "\n").encode()


def _describe(key):
    from .pki import _describe_key  # (algorithm, primitive, params)
    return _describe_key(key)


def _cert_finding(cert: x509.Certificate, where: str, base: dict) -> Finding:
    from .pki import FIX_CERT, _status, describe_certificate
    algorithm, primitive, params, kid = describe_certificate(cert)
    subject = cert.subject.rfc4514_string() or "(empty subject)"
    sig = cert.signature_algorithm_oid._name
    return Finding(rule_id="qr.pki.certificate", algorithm=algorithm, primitive=primitive,
                   quantum_status=_status(algorithm), params=params, fix_hint=FIX_CERT,
                   snippet=f"certificate {where}: {subject}; signed with {sig}; "
                           f"expires {cert.not_valid_after_utc.date().isoformat()}",
                   not_after=cert.not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
                   key_id=kid, **base)


def _pem_blocks(data: str, where: str, base: dict, skip_any_rule_keys: bool) -> list[Finding]:
    from .pki import _status
    out = []
    for m in _PEM.finditer(data):
        kind = m.group(1)
        pem = f"-----BEGIN {kind}-----".encode() + b"\n" + _clean(m.group(2)) + f"-----END {kind}-----\n".encode()
        try:
            if kind in ("CERTIFICATE", "TRUSTED CERTIFICATE", "X509 CERTIFICATE"):
                out.append(_cert_finding(x509.load_pem_x509_certificate(
                    pem.replace(b"TRUSTED CERTIFICATE", b"CERTIFICATE").replace(b"X509 CERTIFICATE", b"CERTIFICATE")),
                    where, base))
            elif kind in ("PUBLIC KEY", "RSA PUBLIC KEY"):
                key = serialization.load_pem_public_key(pem)
                algorithm, primitive, params = _describe(key)
                out.append(Finding(rule_id="qr.pki.public-key", algorithm=algorithm, primitive=primitive,
                                   quantum_status=_status(algorithm), params=params, fix_hint=_fix_public(),
                                   snippet=f"public key {where}", key_id=keyid.of(key), **base))
            elif kind.endswith("PRIVATE KEY"):
                if skip_any_rule_keys and kind in _LEFT_TO_ANY_RULES:
                    continue
                algorithm, primitive, params, kid = "unknown", "other", None, None
                encrypted = kind.startswith("ENCRYPTED ") or b"Proc-Type: 4,ENCRYPTED" in pem
                if not encrypted:
                    try:  # parsed in memory only, to name the algorithm; the key itself is never kept
                        public = serialization.load_pem_private_key(pem, password=None).public_key()
                        algorithm, primitive, params = _describe(public)
                        kid = keyid.of(public)
                    except (ValueError, TypeError, UnsupportedAlgorithm):
                        pass
                state = "encrypted, " if encrypted else ""
                out.append(Finding(rule_id="qr.pki.private-key", algorithm=algorithm, primitive=primitive,
                                   quantum_status=_status(algorithm) if algorithm != "unknown" else "unknown",
                                   params=params, fix_hint=FIX_EMBEDDED_KEY, key_id=kid,
                                   snippet=f"private key ({state}{kind}) {where}; only the header is kept", **base))
        except (ValueError, TypeError, UnsupportedAlgorithm):
            continue
    return out


def _fix_public() -> str:
    from .binary import FIX_VERIFY_KEY
    return FIX_VERIFY_KEY


def key_file(rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    """PEM public and private keys in a key file of their own (cosign.pub, a .pem holding a key rather than a
    certificate). Certificates are left to the certificate reader, and the private keys the any-file rules
    report to them."""
    if b"-----BEGIN " not in raw:
        return []
    text = raw.decode("utf-8", "replace")
    out = []
    for m in _PEM.finditer(text):
        if "CERTIFICATE" in m.group(1):
            continue
        base = {"module": "pki", "path": rel, "line": text.count("\n", 0, m.start()) + 1, "confidence": "high",
                "file_sha384": file_sha, "in_tests": in_tests}
        out += _pem_blocks(m.group(0), "in a key file", base, skip_any_rule_keys=True)
    return out


def scan_file(rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    if b"-----BEGIN " not in raw and b"X509Certificate>" not in raw and not _B64.search(raw.decode("latin-1")):
        return []
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return []
    out = []

    def base(at: int) -> dict:
        return {"module": "pki", "path": rel, "line": text.count("\n", 0, at) + 1, "confidence": "high",
                "file_sha384": file_sha, "in_tests": in_tests}

    for m in _PEM.finditer(text):  # inline PEM
        name = _setting(text, m.start())
        where = f"inline in {name}" if name else "inline"
        out += _pem_blocks(m.group(0), where, base(m.start()), skip_any_rule_keys=True)
    in_xml = set()
    for m in _XML_CERT.finditer(text):  # SAML and XML-DSig: base64 DER, usually wrapped over several lines
        try:
            cert = x509.load_der_x509_certificate(base64.b64decode("".join(m.group(1).split()), validate=True))
        except (binascii.Error, ValueError):
            continue
        in_xml.update(range(m.start(1), m.end(1)))
        out.append(_cert_finding(cert, "base64 DER in X509Certificate", base(m.start(1))))
    for n, m in enumerate(_B64.finditer(text)):  # base64 values
        if m.start() in in_xml:
            continue
        if n >= _MAX_VALUES:
            break
        try:
            data = base64.b64decode(m.group(0), validate=True)
        except (binascii.Error, ValueError):
            continue
        name = _setting(text, m.start())
        if data.startswith(b"-----BEGIN ") or b"\n-----BEGIN " in data[:200]:
            where = f"base64-encoded PEM in {name}" if name else "base64-encoded PEM"
            out += _pem_blocks(data.decode("latin-1"), where, base(m.start()), skip_any_rule_keys=False)
        elif data[:1] == b"\x30":
            try:
                cert = x509.load_der_x509_certificate(data)
            except ValueError:
                continue
            out.append(_cert_finding(cert, f"base64 DER in {name}" if name else "base64 DER", base(m.start())))
    return out
