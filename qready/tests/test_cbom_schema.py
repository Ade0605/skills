"""Every CBOM must be valid CycloneDX 1.6, and must not state a quantum level it does not know."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from qready import cbom
from qready.models import Finding

ROOT = Path(__file__).resolve().parent.parent
SCHEMAS = Path(__file__).parent / "fixtures" / "cyclonedx-1.6"


@pytest.fixture(scope="module")
def validator():
    jsonschema = pytest.importorskip("jsonschema")
    referencing = pytest.importorskip("referencing")
    registry = referencing.Registry()
    for name in ("spdx.schema.json", "jsf-0.82.schema.json"):
        registry = registry.with_resource(name, referencing.Resource.from_contents(
            json.loads((SCHEMAS / name).read_text())))
    return jsonschema.Draft7Validator(json.loads((SCHEMAS / "bom-1.6.schema.json").read_text()), registry=registry)


def F(algorithm, primitive, status, params=None, rule="qr.x", module="code"):
    return Finding(rule_id=rule, module=module, algorithm=algorithm, primitive=primitive, quantum_status=status,
                   params=params, path="src/x.py", line=3, confidence="high", fix_hint="", file_sha384="0",
                   scores={"central": 1.0})


EVERY_KIND = [
    F("RSA", "pke", "broken", "2048"), F("ML-KEM", "kem", "resistant", "768"), F("ML-KEM", "kem", "resistant"),
    F("ML-DSA", "signature", "resistant", "44/65/87"), F("SLH-DSA", "signature", "resistant"),
    F("SHA-512", "hash", "resistant"), F("SHA-256", "hash", "weakened"), F("AES", "block-cipher", "weakened"),
    F("RC4", "stream-cipher", "broken"), F("TLS (version negotiated)", "other", "unknown"),
    F("X25519", "key-agree", "resistant", "hybrid with ML-KEM"), F("X25519MLKEM768", "key-agree", "resistant"),
    F("mbed TLS", "library", "unknown", "2.28.8", "qr.bin.lib-mbedtls", "binary"),
    F("cryptography", "library", "broken", "41.0.0", "qr.dep.pq-upgrade", "deps"),
    F("unchecked content", "other", "unknown", None, "qr.bin.unopened", "binary"),
]


def test_every_kind_of_finding_makes_a_valid_cbom(validator):
    bom = cbom.build(EVERY_KIND, "Asset")
    errors = [f"{list(e.path)}: {e.message}" for e in validator.iter_errors(bom)]
    assert errors == []
    by_name = {c["name"]: c for c in bom["components"]}
    assert by_name["mbed TLS"]["type"] == "library" and by_name["mbed TLS"]["version"] == "2.28.8"
    assert "cryptoProperties" not in by_name["cryptography"]
    assert by_name["unchecked content"]["type"] == "file"


def test_committed_cboms_are_valid(validator):
    files = sorted(ROOT.glob("examples/**/cbom.json"))
    assert files
    for f in files:
        errors = [f"{list(e.path)}: {e.message}" for e in validator.iter_errors(json.loads(f.read_text()))]
        assert errors == [], f


def level(f):
    return cbom.nist_quantum_level(f)


def test_quantum_levels_are_stated_only_when_known():
    assert level(F("RSA", "pke", "broken", "2048")) == 0
    assert [level(F("ML-KEM", "kem", "resistant", p)) for p in ("512", "768", "1024")] == [1, 3, 5]
    assert [level(F("ML-DSA", "signature", "resistant", p)) for p in ("44", "65", "87")] == [2, 3, 5]
    assert level(F("SHA-256", "hash", "weakened")) == 2
    assert level(F("X25519MLKEM768", "key-agree", "resistant")) == 3
    # not known: no level rather than a wrong one
    for unknown in (F("ML-KEM", "kem", "resistant"), F("ML-DSA", "signature", "resistant", "44/65/87"),
                    F("SLH-DSA", "signature", "resistant"), F("SHA-512", "hash", "resistant"),
                    F("AES", "block-cipher", "weakened"), F("TLS (version negotiated)", "other", "unknown"),
                    F("X25519", "key-agree", "resistant", "hybrid with ML-KEM")):
        assert level(unknown) is None, unknown.label
    bom = cbom.build([F("ML-KEM", "kem", "resistant")], "A")
    assert "nistQuantumSecurityLevel" not in bom["components"][0]["cryptoProperties"]["algorithmProperties"]


def test_certificates_are_cyclonedx_certificate_assets(validator):
    import re
    from datetime import datetime
    def cert(path, module, rule, not_after, fid):
        f = F("RSA", "signature", "broken", "2048", rule, module)
        f.path, f.not_after, f.id, f.line = path, not_after, fid, None
        return f
    certs = [cert("pki/portal.pem", "pki", "qr.pki.certificate", "2036-06-01T12:00:00Z", "aaa"),
             cert("fw/image.bin", "binary", "qr.bin.certificate", "2034-02-27T09:30:00Z", "bbb"),
             cert("pki/old.crt", "pki", "qr.pki.certificate", "2031-06-01", "ccc"),  # scanned when only the day was kept
             cert("pki/none.der", "pki", "qr.pki.certificate", None, "ddd")]
    bom = cbom.build(certs + [F("SHA-256", "hash", "weakened")], "Asset")
    assert [f"{list(e.path)}: {e.message}" for e in validator.iter_errors(bom)] == []
    got = {c["bom-ref"]: c for c in bom["components"] if c.get("cryptoProperties", {}).get("assetType") == "certificate"}
    assert set(got) == {"certificate/aaa", "certificate/bbb", "certificate/ccc", "certificate/ddd"}
    p = {k: v["cryptoProperties"]["certificateProperties"] for k, v in got.items()}
    assert p["certificate/aaa"] == {"certificateFormat": "X.509", "certificateExtension": "pem", "notValidAfter": "2036-06-01T12:00:00Z"}
    assert p["certificate/bbb"] == {"certificateFormat": "X.509", "notValidAfter": "2034-02-27T09:30:00Z"}  # embedded: no file extension
    assert "notValidAfter" not in p["certificate/ccc"] and "notValidAfter" not in p["certificate/ddd"]  # no time is invented
    for v in p.values():  # the schema's format is date-time (RFC 3339); checked here even without a format checker
        if "notValidAfter" in v:
            assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", v["notValidAfter"])
            datetime.strptime(v["notValidAfter"], "%Y-%m-%dT%H:%M:%SZ")
    # no reference fields: they must point at a key or the issuer's signature algorithm, which the CBOM does not list
    assert not any("subjectPublicKeyRef" in v or "signatureAlgorithmRef" in v for v in p.values())
    assert {x["value"] for c in got.values() for x in c["properties"] if x["name"] == "qready:subjectPublicKeyAlgorithm"} == {"RSA-2048"}


def test_keys_are_cyclonedx_related_crypto_material(validator, tmp_path):
    """One RSA key as a certificate and an SSH key (one component), an OpenPGP key with an expiry, and a
    JWK with its private part (a public-key and a private-key component for the same key)."""
    import base64
    import shutil
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from qready.scanners import keyid, pki
    from tests.test_server import _cert
    shared = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    _cert(tmp_path / "tls.pem", shared, (2032, 1, 1), "api.example")
    ssh = shared.public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)
    (tmp_path / "authorized_keys").write_bytes(ssh + b" deploy\n")
    shutil.copy(Path(__file__).parent.parent / "examples" / "pgp" / "repo" / "etc" / "apt" / "keyrings" / "albion.asc",
                tmp_path / "repo.asc")
    leak = rsa.generate_private_key(public_exponent=65537, key_size=2048).private_numbers()
    b64 = lambda i: base64.urlsafe_b64encode(i.to_bytes((i.bit_length() + 7) // 8, "big")).decode().rstrip("=")  # noqa: E731
    jw = {"kty": "RSA", "n": b64(leak.public_numbers.n), "e": b64(leak.public_numbers.e), "d": b64(leak.d)}
    (tmp_path / "leaked.jwk").write_text(json.dumps(jw))  # in one file a repeat is one (private) key, so two files
    (tmp_path / "jwks.json").write_text(json.dumps({"keys": [{k: jw[k] for k in ("kty", "n", "e")}]}))
    bom = cbom.build(pki.scan(tmp_path), "Asset")
    assert [f"{list(e.path)}: {e.message}" for e in validator.iter_errors(bom)] == []
    try:  # date-time formats too, where the checker for them is installed
        import jsonschema
        import rfc3339_validator  # noqa: F401
        strict = jsonschema.Draft7Validator(validator.schema, registry=validator._registry,
                                            format_checker=jsonschema.FormatChecker())
        assert [e.message for e in strict.iter_errors(bom)] == []
    except ImportError:
        pass
    refs = {c["bom-ref"] for c in bom["components"]}
    keys = [c for c in bom["components"] if c.get("cryptoProperties", {}).get("assetType") == "related-crypto-material"]
    for k in keys:
        assert k["cryptoProperties"]["relatedCryptoMaterialProperties"]["algorithmRef"] in refs
    by = {(k["cryptoProperties"]["relatedCryptoMaterialProperties"]["id"],
           k["cryptoProperties"]["relatedCryptoMaterialProperties"]["type"]): k for k in keys}
    s = by[(keyid.of(shared.public_key()), "public-key")]["cryptoProperties"]["relatedCryptoMaterialProperties"]
    assert s["format"] == "OpenSSH / X.509 certificate" and s["size"] == 3072 and "expirationDate" not in s
    assert len(by[(keyid.of(shared.public_key()), "public-key")]["evidence"]["occurrences"]) == 2
    lid = keyid.of(rsa.RSAPublicNumbers(leak.public_numbers.e, leak.public_numbers.n).public_key())
    assert (lid, "private-key") in by and (lid, "public-key") in by
    pgp = [k["cryptoProperties"]["relatedCryptoMaterialProperties"] for k in keys
           if k["cryptoProperties"]["relatedCryptoMaterialProperties"]["format"] == "OpenPGP"]
    assert sorted(p["size"] for p in pgp) == [3072, 4096] and all(p["expirationDate"] == "2029-12-31T00:00:00Z" or
                                                                   p["expirationDate"].startswith("2029-12-31") for p in pgp)
    assert len(keys) == 5 and "deploy" not in json.dumps(bom)
