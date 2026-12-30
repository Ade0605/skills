"""Sigstore signatures: Sigstore bundles (cosign, sigstore-python, sigstore-js, GitHub artifact attestations),
the attestations npm serves for a package version, and PyPI's PEP 740 provenance and attestation files.

A bundle is read as Sigstore's protobuf-specs define it (protos/sigstore_bundle.proto, sigstore_common.proto,
sigstore_rekor.proto), in their JSON form: a mediaType (application/vnd.dev.sigstore.bundle+json;version=0.1,
0.2 or 0.3, or application/vnd.dev.sigstore.bundle.v0.3+json); verificationMaterial holding one of a public-key
hint (publicKey.hint), a certificate chain whose first member is the signing certificate
(x509CertificateChain.certificates[].rawBytes, bundles 0.1 and 0.2) or the signing certificate alone
(certificate.rawBytes, 0.3), with tlogEntries (logIndex, integratedTime, kindVersion) and RFC 3161 timestamps
(timestampVerificationData.rfc3161Timestamps); and either a messageSignature (messageDigest.algorithm) or a
dsseEnvelope (payloadType, payload, one signature).

npm's attestations (registry.npmjs.org/-/npm/v1/attestations/<package>@<version>) are a list of
{predicateType, bundle}. PyPI's (PEP 740) carry the same material in their own JSON: an attestation is
{version: 1, verification_material: {certificate, transparency_entries}, envelope: {statement, signature}}, and
a provenance file is {version: 1, attestation_bundles: [{publisher, attestations}]}.

A certificate from Sigstore's Fulcio is short-lived: what a verifier relies on is the transparency log's
record that the signature was made while the certificate was valid, so the certificate's expiry is reported
but not counted as a deadline. Its identity comes from the Subject Alternative Name and Fulcio's extensions
(docs/oid-info.md in sigstore/fulcio): the OIDC issuer (1.3.6.1.4.1.57264.1.8, a DER UTF8String, or the
deprecated .1.1, a raw string) and the source repository (.1.12). Signatures are read, not verified.

A bundle signed with a key of one's own names the key only by a hint. cosign writes the base64 SHA-256 of the
key's SubjectPublicKeyInfo, which is the scan's own key_id, so the signature is linked to that key when the
same scan finds it (pki.link_signatures). npm's publish attestations name the registry's signing key by its
OpenSSH-style fingerprint ("SHA256:" and unpadded base64); the two keys npm lists at
registry.npmjs.org/-/npm/v1/keys (fetched 2026-12-30) are named here.
"""

from __future__ import annotations

import base64
import binascii
import json
from datetime import datetime, timezone

from cryptography import x509
from cryptography.x509.oid import ExtensionOID

from ..models import Finding

SUFFIXES = {".json", ".sigstore", ".attestation", ".provenance", ".bundle"}
BUNDLE_TYPES = ("application/vnd.dev.sigstore.bundle",)
HASHES = {"SHA2_256": "SHA-256", "SHA2_384": "SHA-384", "SHA2_512": "SHA-512", "SHA3_256": "SHA3-256",
          "SHA3_384": "SHA3-384"}
FULCIO_ISSUER_V2 = "1.3.6.1.4.1.57264.1.8"
FULCIO_ISSUER_V1 = "1.3.6.1.4.1.57264.1.1"
FULCIO_SOURCE_REPO = "1.3.6.1.4.1.57264.1.12"
MAX_JSON_BYTES = 8 * 1024 * 1024
# registry.npmjs.org/-/npm/v1/keys, fetched 2026-12-30: keyid -> (key_id of the SubjectPublicKeyInfo, expiry)
NPM_KEYS = {
    "SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA":
        ("sha256:1e908a55459fe6ddac1ccbc137ea8631ee837032fec2a2ccc528b38d81f17108", "2025-01-29"),
    "SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U":
        ("sha256:fb190a462123443500cbcdb6519623e7179e9f38d84ad4e9362b72d2b68b62c1", None),
}

FIX = ("Sigstore signs with an ECDSA or Ed25519 key here, which a quantum computer could forge. Sigstore's "
       "protobuf-specs (sigstore_common.proto) list ML-DSA-44, ML-DSA-65 and ML-DSA-87 as key types, marked "
       "experimental: track their support in the signing and verifying clients you use, and keep the Rekor "
       "entries, which record when each signature was made.")
FIX_HINT = ("This bundle names its key only by a hint, so the key's algorithm is not in the file. Find the key "
            "the hint names (for npm, the registry's published signing keys) and check its algorithm.")


def hint_key_id(hint: str | None) -> str | None:
    """The key_id a hint names when it is a base64 SHA-256 of a SubjectPublicKeyInfo, as cosign writes it.
    (npm's registry-key hints are looked up in NPM_KEYS.)"""
    if not hint:
        return None
    raw = _b64(hint) if len(hint) == 44 and hint.endswith("=") else None
    return "sha256:" + raw.hex() if raw is not None and len(raw) == 32 else None


def is_candidate(path) -> bool:
    name = path.name.lower()
    return path.suffix.lower() in SUFFIXES or name.endswith(".sigstore.json")


def _b64(text) -> bytes | None:
    if not isinstance(text, str):
        return None
    try:
        return base64.b64decode(text + "=" * (-len(text) % 4), validate=False)
    except (binascii.Error, ValueError):
        return None


def _cert(raw: bytes | None) -> x509.Certificate | None:
    if not raw:
        return None
    try:
        return x509.load_der_x509_certificate(raw)
    except ValueError:
        return None


def _utf8(value: bytes) -> str | None:
    """A DER UTF8String (tag 0x0C, short or long length) as text."""
    if len(value) < 2 or value[0] != 0x0C:
        return None
    n, pos = value[1], 2
    if n & 0x80:
        k = n & 0x7F
        n, pos = int.from_bytes(value[2:2 + k], "big"), 2 + k
    body = value[pos:pos + n]
    return body.decode("utf-8", "replace") if len(body) == n else None


def identity(cert: x509.Certificate) -> dict:
    """The signer identity a Fulcio certificate records: the SAN, the OIDC issuer and the source repository."""
    out = {"san": None, "issuer": None, "repository": None}
    try:
        san = cert.extensions.get_extension_for_oid(ExtensionOID.SUBJECT_ALTERNATIVE_NAME).value
        names = [str(v) for v in san.get_values_for_type(x509.UniformResourceIdentifier)] + \
            [str(v) for v in san.get_values_for_type(x509.RFC822Name)]
        out["san"] = names[0] if names else None
    except (x509.ExtensionNotFound, ValueError):
        pass
    try:
        exts = {e.oid.dotted_string: e.value for e in cert.extensions}
    except ValueError:
        return out
    for oid, key in ((FULCIO_ISSUER_V2, "issuer"), (FULCIO_SOURCE_REPO, "repository")):
        v = exts.get(oid)
        if isinstance(v, x509.UnrecognizedExtension):
            out[key] = _utf8(v.value)
    if out["issuer"] is None and isinstance(exts.get(FULCIO_ISSUER_V1), x509.UnrecognizedExtension):
        out["issuer"] = exts[FULCIO_ISSUER_V1].value.decode("utf-8", "replace")  # a raw string, no DER
    return out


def _statement(payload: bytes | None) -> dict:
    """predicateType and the first subject of an in-toto statement."""
    try:
        doc = json.loads(payload) if payload else None
    except (ValueError, UnicodeDecodeError):
        return {}
    if not isinstance(doc, dict):
        return {}
    subjects = doc.get("subject") if isinstance(doc.get("subject"), list) else []
    first = subjects[0].get("name") if subjects and isinstance(subjects[0], dict) else None
    return {"predicate": doc.get("predicateType") if isinstance(doc.get("predicateType"), str) else None,
            "subject": first if isinstance(first, str) else None, "subjects": len(subjects)}


def _time(seconds) -> datetime | None:
    try:
        return datetime.fromtimestamp(int(seconds), tz=timezone.utc)
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _tlog(entries) -> list[dict]:
    out = []
    for e in entries if isinstance(entries, list) else []:
        if not isinstance(e, dict):
            continue
        kv = e.get("kindVersion") or {}
        index = e.get("logIndex")
        out.append({"index": int(index) if isinstance(index, (int, str)) and str(index).isdigit() else None,
                    "time": _time(e.get("integratedTime")),
                    "kind": f"{kv.get('kind')} {kv.get('version')}" if isinstance(kv, dict) and kv.get("kind") else None})
    return out


def bundle(doc: dict) -> dict | None:
    """One Sigstore bundle, in protobuf-specs' JSON form."""
    media = doc.get("mediaType")
    vm = doc.get("verificationMaterial")
    if not isinstance(media, str) or not media.startswith(BUNDLE_TYPES) or not isinstance(vm, dict):
        return None
    version = media.split("version=", 1)[1] if "version=" in media else \
        media.split(".bundle.v", 1)[1].split("+", 1)[0] if ".bundle.v" in media else None
    sig = {"format": f"Sigstore bundle {version}" if version else "Sigstore bundle", "hint": None, "chain": 0,
           "cert": None}
    if isinstance(vm.get("certificate"), dict):
        sig["cert"] = _cert(_b64(vm["certificate"].get("rawBytes")))
        sig["chain"] = 1
    elif isinstance(vm.get("x509CertificateChain"), dict):
        certs = vm["x509CertificateChain"].get("certificates") or []
        certs = [c for c in certs if isinstance(c, dict)]
        sig["chain"] = len(certs)
        sig["cert"] = _cert(_b64(certs[0].get("rawBytes"))) if certs else None
    elif isinstance(vm.get("publicKey"), dict):
        sig["hint"] = vm["publicKey"].get("hint") if isinstance(vm["publicKey"].get("hint"), str) else ""
    sig["tlog"] = _tlog(vm.get("tlogEntries"))
    ts = (vm.get("timestampVerificationData") or {}).get("rfc3161Timestamps") if isinstance(
        vm.get("timestampVerificationData"), dict) else None
    sig["timestamps"] = len(ts) if isinstance(ts, list) else 0
    if isinstance(doc.get("dsseEnvelope"), dict):
        env = doc["dsseEnvelope"]
        sig["content"] = f"DSSE envelope ({env.get('payloadType')})"
        sig.update(_statement(_b64(env.get("payload"))))
        sig["digest"] = None
    elif isinstance(doc.get("messageSignature"), dict):
        md = doc["messageSignature"].get("messageDigest") or {}
        sig["content"] = "message signature"
        sig["digest"] = HASHES.get(md.get("algorithm"), md.get("algorithm")) if isinstance(md, dict) else None
    else:
        return None
    return sig


def pep740(doc: dict) -> dict | None:
    """One PEP 740 attestation: {version, verification_material, envelope}."""
    vm, env = doc.get("verification_material"), doc.get("envelope")
    if doc.get("version") != 1 or not isinstance(vm, dict) or not isinstance(env, dict):
        return None
    entries = []
    for e in vm.get("transparency_entries") or []:
        entries.append(e if isinstance(e, dict) else {})
    sig = {"format": "PEP 740 attestation", "hint": None, "chain": 1, "cert": _cert(_b64(vm.get("certificate"))),
           "tlog": _tlog(entries), "timestamps": 0, "content": "DSSE envelope (application/vnd.in-toto+json)",
           "digest": None}
    sig.update(_statement(_b64(env.get("statement"))))
    return sig


def read(raw: bytes) -> list[tuple[str, dict]]:
    """(where in the file, signature) for every bundle or attestation in a JSON document."""
    if len(raw) > MAX_JSON_BYTES or b"erification" not in raw and b"verification_material" not in raw:
        return []
    try:
        doc = json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        return []
    out = []
    if isinstance(doc, dict) and isinstance(doc.get("attestations"), list) and not isinstance(doc.get("version"), int):
        for n, a in enumerate(doc["attestations"], 1):  # npm: [{predicateType, bundle}]
            s = bundle(a.get("bundle")) if isinstance(a, dict) and isinstance(a.get("bundle"), dict) else None
            if s:
                out.append((f"attestation {n}", s))
    elif isinstance(doc, dict) and isinstance(doc.get("attestation_bundles"), list):
        for n, b in enumerate(doc["attestation_bundles"], 1):  # PEP 740 provenance
            pub = b.get("publisher") if isinstance(b, dict) else None
            for m, a in enumerate(b.get("attestations") or [] if isinstance(b, dict) else [], 1):
                s = pep740(a) if isinstance(a, dict) else None
                if s:
                    if isinstance(pub, dict) and pub.get("kind"):
                        s["publisher"] = " ".join(str(pub[k]) for k in ("kind", "repository", "workflow")
                                                  if pub.get(k))
                    out.append((f"bundle {n} attestation {m}", s))
    elif isinstance(doc, dict):
        s = bundle(doc) or pep740(doc)
        if s:
            out.append(("", s))
    return out


def scan_file(rel: str, raw: bytes, in_tests: bool, digest: str, snippets: bool = True) -> list[Finding]:
    from .pki import _status, describe_certificate
    out = []
    for where, s in read(raw):
        cert = s["cert"]
        parts = [s["format"]]
        if cert is not None:
            algorithm, primitive, params, kid = describe_certificate(cert)
            who = identity(cert)
            signer = ", ".join(f"{k} {who[k]}" for k in ("san", "issuer", "repository") if who[k]).replace(
                "san ", "identity ", 1)
            parts.append(f"signed by {signer or cert.subject.rfc4514_string() or 'an unnamed certificate'}")
            parts.append(f"certificate issued by {cert.issuer.rfc4514_string()}, valid "
                         f"{cert.not_valid_before_utc.strftime('%Y-%m-%dT%H:%M:%SZ')} to "
                         f"{cert.not_valid_after_utc.strftime('%Y-%m-%dT%H:%M:%SZ')}")
            status = _status(algorithm)
        elif s["hint"] in NPM_KEYS:  # both of npm's registry keys are ECDSA P-256 (ecdsa-sha2-nistp256)
            algorithm, primitive, params, status = "ECDSA", "signature", "secp256r1", "broken"
            kid, expires = NPM_KEYS[s["hint"]]
            parts.append(f"signed by the npm registry key {s['hint']}"
                         + (f" (listed by npm as expiring {expires})" if expires else ""))
        else:
            algorithm, primitive, params, status = "unknown signer key", "signature", None, "unknown"
            parts.append(f"key named by hint {s['hint']}" if s["hint"] else "no signing certificate or key")
            kid = hint_key_id(s["hint"])
        parts.append(s["content"])
        if s.get("predicate"):
            parts.append(f"predicate {s['predicate']}")
        if s.get("subject"):
            more = s["subjects"] - 1
            parts.append(f"subject {s['subject']}" + (f" and {more} more" if more > 0 else ""))
        if s.get("digest"):
            parts.append(f"{s['digest']} message digest")
        if s.get("publisher"):
            parts.append(f"publisher {s['publisher']}")
        for t in s["tlog"]:
            parts.append("Rekor entry" + (f" {t['index']}" if t["index"] is not None else "")
                         + (f" ({t['kind']})" if t["kind"] else "")
                         + (f", integrated {t['time'].strftime('%Y-%m-%dT%H:%M:%SZ')}" if t["time"] else ""))
        if not s["tlog"]:
            parts.append("no transparency log entry")
        if s["timestamps"]:
            parts.append(f"{s['timestamps']} RFC 3161 timestamp" + ("s" if s["timestamps"] > 1 else ""))
        text = (f"{where}: " if where else "") + "; ".join(parts)
        out.append(Finding(rule_id="qr.sign.sigstore", module="pki", algorithm=algorithm, primitive=primitive,
                           quantum_status=status, params=params, path=rel, line=None, confidence="high",
                           fix_hint=FIX if cert is not None else FIX_HINT, snippet=text if snippets else None,
                           file_sha384=digest, in_tests=in_tests, key_id=kid))
    return out
