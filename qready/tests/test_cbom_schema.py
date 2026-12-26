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
