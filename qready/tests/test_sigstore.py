"""Sigstore signatures (scanners/sigstore.py): Sigstore bundles 0.1 to 0.3, npm's attestations and PyPI's
PEP 740 provenance. The fixtures and what sigstore-python, OpenSSL and cosign report for them are described in
tests/fixtures/sigstore/SOURCE.md and reference.json."""

from __future__ import annotations

import base64
import hashlib
import json
import shutil
from pathlib import Path

from qready import cbom, cert_horizon, key_inventory, plan
from qready.scanners import pki, sigstore

FIX = Path(__file__).parent / "fixtures" / "sigstore"
REF = json.loads((FIX / "reference.json").read_text())["files"]


def _iso(t) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def test_fetched_bundles_match_sigstore_python_and_openssl():
    for name in ("npm-sigstore-3.0.0.json", "npm-semver-7.7.3.json", "sigstore-4.6.0-py3-none-any.whl.provenance"):
        got = sigstore.read((FIX / name).read_bytes())
        assert len(got) == len(REF[name]), name
        for (where, s), ref in zip(got, REF[name]):
            assert [[t["index"], int(t["time"].timestamp())] for t in s["tlog"]] == ref["tlog"], name
            if "hint" in ref:
                assert (s["hint"], s["cert"]) == (ref["hint"], None)
                continue
            cert = s["cert"]
            from qready.scanners.pki import describe_certificate
            assert describe_certificate(cert)[3] == ref["certificate_key_id"]
            assert (_iso(cert.not_valid_before_utc), _iso(cert.not_valid_after_utc)) == \
                (ref["not_before"].replace("+00:00", "Z"), ref["not_after"].replace("+00:00", "Z"))
            assert sigstore.identity(cert) == {"san": ref["san"], "issuer": ref["issuer"], "repository": ref["repository"]}
    formats = [s["format"] for _, s in sigstore.read((FIX / "npm-semver-7.7.3.json").read_bytes())]
    assert formats == ["Sigstore bundle 0.2", "Sigstore bundle 0.3"]
    (_, chain), = [x for x in sigstore.read((FIX / "npm-sigstore-3.0.0.json").read_bytes()) if x[1]["cert"]]
    assert chain["chain"] == 1 and chain["predicate"] == "https://slsa.dev/provenance/v1"  # a chain of the leaf alone
    (_, pep), = sigstore.read((FIX / "sigstore-4.6.0-py3-none-any.whl.provenance").read_bytes())
    assert (pep["format"], pep["subject"], pep["publisher"]) == \
        ("PEP 740 attestation", "sigstore-4.6.0-py3-none-any.whl", "GitHub sigstore/sigstore-python release.yml")


def test_npm_registry_keys():
    keys = json.loads((FIX / "npm-registry-keys.json").read_text())["keys"]
    assert {k["keyid"] for k in keys} == set(sigstore.NPM_KEYS)
    for k in keys:
        spki = base64.b64decode(k["key"])
        assert sigstore.NPM_KEYS[k["keyid"]] == ("sha256:" + hashlib.sha256(spki).hexdigest(),
                                                  k["expires"][:10] if k["expires"] else None)
        assert k["keytype"] == "ecdsa-sha2-nistp256"


def test_generated_bundles_and_hints():
    for name, ((ref),) in ((n, r) for n, r in REF.items() if n.endswith(".sigstore.json")):
        (where, s), = sigstore.read((FIX / name).read_bytes())
        der = base64.b64decode("".join((FIX / ref["signer_key_file"]).read_text().split("\n")[1:-2]))
        assert s["hint"] == ref["hint"] and sigstore.hint_key_id(s["hint"]) == "sha256:" + hashlib.sha256(der).hexdigest()
        assert s["tlog"] == [] and s["format"] == "Sigstore bundle 0.3"
    (_, p384), = sigstore.read((FIX / "release-notes.txt.p384.sigstore.json").read_bytes())
    (_, ed), = sigstore.read((FIX / "release-notes.txt.ed25519.sigstore.json").read_bytes())
    (_, att), = sigstore.read((FIX / "release-notes.txt.provenance.sigstore.json").read_bytes())
    assert (p384["content"], p384["digest"]) == ("message signature", "SHA-384")
    assert ed["digest"] is None  # cosign wrote an empty messageDigest
    assert (att["content"], att["predicate"], att["subject"]) == \
        ("DSSE envelope (application/vnd.in-toto+json)", "https://slsa.dev/provenance/v1", "release-notes.txt")
    assert sigstore.hint_key_id("not a hint") is None and sigstore.hint_key_id(None) is None
    assert sigstore.hint_key_id("A" * 42 + "==") is None  # 31 octets: not a SHA-256
    pep = json.loads((FIX / "sigstore-4.6.0-py3-none-any.whl.provenance").read_text())["attestation_bundles"][0]["attestations"][0]
    assert sigstore.read(json.dumps(pep).encode())[0][1]["format"] == "PEP 740 attestation"
    assert sigstore.read(json.dumps({**pep, "version": 2}).encode()) == []


def test_scan_links_and_reports(tmp_path):
    for p in FIX.iterdir():
        shutil.copy(p, tmp_path / p.name)
    found = pki.scan(tmp_path)
    sigs = sorted((f.path, f.label, f.quantum_status) for f in found if f.rule_id == "qr.sign.sigstore")
    assert sigs == [
        ("npm-semver-7.7.3.json", "ECDSA-secp256r1", "broken"),
        ("npm-semver-7.7.3.json", "ECDSA-secp256r1", "broken"),
        ("npm-sigstore-3.0.0.json", "ECDSA-secp256r1", "broken"),
        ("npm-sigstore-3.0.0.json", "ECDSA-secp256r1", "broken"),
        ("release-notes.txt.ed25519.sigstore.json", "Ed25519", "broken"),
        ("release-notes.txt.p384.sigstore.json", "ECDSA-secp384r1", "broken"),
        ("release-notes.txt.provenance.sigstore.json", "ECDSA-secp256r1", "broken"),
        ("release-notes.txt.rsa3072.sigstore.json", "RSA-3072", "broken"),
        ("release-notes.txt.sigstore.json", "ECDSA-secp256r1", "broken"),
        ("sigstore-4.6.0-py3-none-any.whl.provenance", "ECDSA-secp256r1", "broken"),
    ]
    # the bundles' base64 certificates are not also reported as configuration certificates
    assert not [f for f in found if f.rule_id == "qr.pki.certificate"]
    keys = {f.key_id: f.path for f in found if f.rule_id == "qr.pki.public-key"}
    assert sorted(keys.values()) == ["cosign.pub", "imp-ed25519.pub", "imp-p384.pub", "imp-rsa3072.pub"]
    rsa = next(f for f in found if f.path == "release-notes.txt.rsa3072.sigstore.json")
    assert keys[rsa.key_id] == "imp-rsa3072.pub" and rsa.snippet.endswith("signer key found in this scan (imp-rsa3072.pub)")
    npm = [f for f in found if f.path == "npm-sigstore-3.0.0.json"]
    assert "signed by the npm registry key SHA256:jl3bwswu80PjjokCgh0o2w5c2U4LhQAE57gj9cz1kzA (listed by npm as " \
           "expiring 2025-01-29)" in npm[0].snippet
    assert "certificate issued by CN=sigstore-intermediate,O=sigstore.dev, valid 2024-10-14T16:13:45Z to " \
           "2024-10-14T16:23:45Z" in npm[1].snippet
    assert npm[1].snippet.endswith("Rekor entry 139985224 (intoto 0.0.2), integrated 2024-10-14T16:13:45Z")  # no RFC 3161
    # a Fulcio certificate lasts ten minutes: it is not a certificate deadline
    assert all(f.not_after is None for f in found if f.rule_id == "qr.sign.sigstore")
    assert {plan.workstream(f) for f in found if f.rule_id == "qr.sign.sigstore"} == {"trust-anchor"}
    assert not [f for f in found if f.rule_id == "qr.sign.sigstore" and f.rule_id in cert_horizon.CERT_RULES]
    inv = key_inventory.build([({"id": "a", "asset": "A"}, found)])
    rsa_key = next(k for k in inv["keys"] if k["key_id"] == rsa.key_id)
    assert sorted(rsa_key["formats"]) == ["PEM public key", "Sigstore signature"]
    assert any(c.get("cryptoProperties", {}).get("relatedCryptoMaterialProperties", {}).get("format") ==
               "PEM public key / Sigstore signature" for c in cbom.build(found, "A")["components"])


def test_unknown_hint_and_unrelated_json(tmp_path):
    doc = json.loads((FIX / "release-notes.txt.sigstore.json").read_text())
    doc["verificationMaterial"]["publicKey"]["hint"] = "an-opaque-name"
    (tmp_path / "x.sigstore.json").write_text(json.dumps(doc))
    (tmp_path / "package.json").write_text('{"name": "albion", "verificationMaterial": "no"}')
    (tmp_path / "other.json").write_text(json.dumps({"mediaType": "application/vnd.dev.sigstore.bundle.v0.3+json",
                                                      "verificationMaterial": {"publicKey": {"hint": "h"}}}))
    found = pki.scan(tmp_path)
    (f,) = [f for f in found if f.rule_id == "qr.sign.sigstore"]
    assert (f.algorithm, f.quantum_status, f.key_id) == ("unknown signer key", "unknown", None)
    assert "key named by hint an-opaque-name" in f.snippet and f.fix_hint == sigstore.FIX_HINT
    assert sigstore.read(b"[1, 2]") == [] and sigstore.read(b"{not json verificationMaterial") == []


def _fulcio_like(extensions):
    """A self-signed certificate carrying the given (oid, value) extensions, as a stand-in for a Fulcio one."""
    from datetime import datetime, timedelta, timezone
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID, ObjectIdentifier
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Albion test (fictional)")])
    now = datetime(2026, 1, 1, tzinfo=timezone.utc)
    b = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
         .serial_number(1).not_valid_before(now).not_valid_after(now + timedelta(minutes=10))
         .add_extension(x509.SubjectAlternativeName([x509.RFC822Name("release@albion.example")]), critical=False))
    for oid, value in extensions:
        b = b.add_extension(x509.UnrecognizedExtension(ObjectIdentifier(oid), value), critical=False)
    return b.sign(key, hashes.SHA256())


def test_identity_encodings():
    long_repo = "https://git.albion.example/" + "r" * 200  # over 127 octets: a long-form DER length
    body = long_repo.encode()
    v2 = b"\x0c" + b"\x81" + bytes([len(body)]) + body
    cert = _fulcio_like([(sigstore.FULCIO_SOURCE_REPO, v2),
                         (sigstore.FULCIO_ISSUER_V1, b"https://issuer.albion.example")])  # deprecated: raw text
    assert sigstore.identity(cert) == {"san": "release@albion.example", "issuer": "https://issuer.albion.example",
                                       "repository": long_repo}
    both = _fulcio_like([(sigstore.FULCIO_ISSUER_V2, b"\x0c\x05newer"), (sigstore.FULCIO_ISSUER_V1, b"older")])
    assert sigstore.identity(both)["issuer"] == "newer"  # the DER form wins
    assert sigstore._utf8(b"\x04\x02ab") is None and sigstore._utf8(b"\x0c\x05ab") is None


def test_statement_subjects_and_versions():
    st = {"predicateType": "https://slsa.dev/provenance/v1",
          "subject": [{"name": "a.tar.gz"}, {"name": "b.tar.gz"}, {"name": "c.tar.gz"}]}
    env = {"payloadType": "application/vnd.in-toto+json", "payload": base64.b64encode(json.dumps(st).encode()).decode(),
           "signatures": [{"sig": "AA=="}]}
    for media, version in (("application/vnd.dev.sigstore.bundle+json;version=0.1", "0.1"),
                           ("application/vnd.dev.sigstore.bundle.v0.3+json", "0.3")):
        doc = {"mediaType": media, "verificationMaterial": {"publicKey": {"hint": "h"}, "tlogEntries": [
            {"logIndex": "7", "integratedTime": "1767225600", "kindVersion": {"kind": "dsse", "version": "0.0.1"}}],
            "timestampVerificationData": {"rfc3161Timestamps": [{"signedTimestamp": "AA=="}] * 2}}, "dsseEnvelope": env}
        (_, s), = sigstore.read(json.dumps(doc).encode())
        assert (s["format"], s["subjects"], s["timestamps"]) == (f"Sigstore bundle {version}", 3, 2)
        assert s["tlog"][0]["index"] == 7 and s["tlog"][0]["time"].isoformat() == "2026-01-01T00:00:00+00:00"
        f, = sigstore.scan_file("x.json", json.dumps(doc).encode(), False, "d")
        assert "subject a.tar.gz and 2 more" in f.snippet and f.snippet.endswith(
            "Rekor entry 7 (dsse 0.0.1), integrated 2026-01-01T00:00:00Z; 2 RFC 3161 timestamps")
    doc["dsseEnvelope"] = None
    assert sigstore.read(json.dumps(doc).encode()) == []  # neither a message signature nor an envelope


def test_key_files(tmp_path):
    # cosign's own private key format is encrypted; it is reported with no algorithm, only its header kept
    block = "-----BEGIN ENCRYPTED SIGSTORE PRIVATE KEY-----\n" + "QUJD" * 16 + "\n-----END ENCRYPTED SIGSTORE PRIVATE KEY-----\n"
    (tmp_path / "cosign.pem").write_text(block)
    shutil.copy(FIX / "cosign.pub", tmp_path / "cosign-pub.pem")
    cert = _fulcio_like([])
    from cryptography.hazmat.primitives import serialization
    (tmp_path / "leaf.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    found = pki.scan(tmp_path)
    assert sorted((f.path, f.rule_id, f.label) for f in found) == [
        ("cosign-pub.pem", "qr.pki.public-key", "ECDSA-secp256r1"),
        ("cosign.pem", "qr.pki.private-key", "unknown"),
        ("leaf.pem", "qr.pki.certificate", "ECDSA-secp256r1")]  # once, by the certificate reader
    priv = next(f for f in found if f.rule_id == "qr.pki.private-key")
    assert "encrypted, ENCRYPTED SIGSTORE PRIVATE KEY" in priv.snippet


def test_link_whatever_the_file_order(tmp_path):
    shutil.copy(FIX / "release-notes.txt.rsa3072.sigstore.json", tmp_path / "a-release.sigstore.json")
    shutil.copy(FIX / "imp-rsa3072.pub", tmp_path / "z-signing-key.pub")  # read after the bundle
    sig, = [f for f in pki.scan(tmp_path) if f.rule_id == "qr.sign.sigstore"]
    assert sig.label == "RSA-3072" and sig.snippet.endswith("signer key found in this scan (z-signing-key.pub)")
