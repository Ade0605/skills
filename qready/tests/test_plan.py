"""Migration plan: workstreams, dependency rules, phase pull-forward and ordering."""

from __future__ import annotations

import json
from pathlib import Path

from qready import plan
from qready.models import Finding

ROOT = Path(__file__).resolve().parent.parent


def F(rule, module, algorithm, primitive, status, p, params=None, path="x"):
    return Finding(rule_id=rule, module=module, algorithm=algorithm, primitive=primitive, quantum_status=status,
                   params=params, path=path, line=None, confidence="high", fix_hint=f"fix {algorithm}",
                   file_sha384="0", scores={"central": p})


def _by(items):
    return {(i["label"], i["stream"]): i for i in items}


def test_a_low_library_upgrade_moves_up_for_a_critical_code_fix():
    items = plan.build([
        F("qr.py.ecdh", "code", "ECDH", "key-agree", "broken", 8.0),
        F("qr.deps.classical-only", "deps", "cryptography", "library", "broken", 0.5, params="41.0"),
    ])
    lib = _by(items)[("cryptography 41.0", "library")]
    code = _by(items)[("ECDH", "code")]
    assert lib["band"] == "Low" and lib["phase"] == "Phase 1"
    assert lib["moved_up"] == "needed first by ECDH (application code), Critical"
    assert code["needs"] == ["cryptography 41.0 (library)"]
    assert [i["label"] for i in items] == ["cryptography 41.0", "ECDH"]  # the prerequisite comes first


def test_certificates_come_before_the_services_that_present_them():
    items = plan.build([
        F("qr.cfg.tls-kex", "config", "TLS key exchange", "key-agree", "broken", 6.0),
        F("qr.pki.certificate", "pki", "RSA", "pke", "broken", 3.0, params="2048"),
        F("qr.py.rsa-pss", "code", "RSA", "signature", "broken", 4.0),
        F("qr.py.ecdh", "code", "ECDH", "key-agree", "broken", 5.0),
    ])
    by = _by(items)
    cert = by[("RSA-2048", "trust-anchor")]
    assert by[("TLS key exchange", "protocol")]["needs"] == ["RSA-2048 (trust anchor)"]
    assert by[("RSA", "code")]["needs"] == ["RSA-2048 (trust anchor)"]  # signature code checks certificates
    assert by[("ECDH", "code")]["needs"] == []  # key agreement in code does not wait for the PKI
    labels = [i["label"] for i in items]
    assert labels.index("RSA-2048") < labels.index("TLS key exchange")
    assert sorted(cert["needed_by"]) == ["RSA (application code)", "TLS key exchange (protocol setting)"]


def test_firmware_waits_for_the_update_signing_key_but_key_rotation_waits_for_nothing():
    items = plan.build([
        F("qr.bin.sym-ecdh", "binary", "ECDH", "key-agree", "broken", 8.0),
        F("qr.bin.sha1", "binary", "SHA-1", "hash", "broken", 8.0),
        F("qr.bin.public-key", "binary", "RSA", "signature", "broken", 2.0, params="2048"),
        F("qr.bin.private-key", "binary", "ECDSA", "signature", "broken", 8.0, params="secp256r1"),
        F("qr.bin.unopened", "binary", "unchecked content", "other", "unknown", 2.2),
    ])
    by = _by(items)
    assert by[("ECDH", "firmware")]["needs"] == ["RSA-2048 (trust anchor)"]
    assert by[("SHA-1", "firmware")]["needs"] == ["RSA-2048 (trust anchor)"]  # every firmware fix ships as an update
    assert by[("RSA-2048", "trust-anchor")]["phase"] == "Phase 1"
    assert by[("ECDSA-secp256r1 private key", "rotate-key")]["needs"] == []
    assert by[("unchecked content", "investigate")]["needs"] == []


def test_resistant_items_need_nothing_and_block_nothing():
    items = plan.build([
        F("qr.py.mlkem", "code", "ML-KEM", "kem", "resistant", 0.1, params="768"),
        F("qr.deps.upgrade", "deps", "paramiko", "library", "broken", 3.0, params="4.0"),
        F("qr.deps.pq", "deps", "cryptography", "library", "resistant", 0.1, params="48.0"),
        F("qr.py.ecdh", "code", "ECDH", "key-agree", "broken", 6.0),
    ])
    by = _by(items)
    assert by[("ML-KEM-768", "code")]["needs"] == [] and by[("ML-KEM-768", "code")]["phase"].startswith("Phase 3")
    assert by[("ECDH", "code")]["needs"] == ["paramiko 4.0 (library)"]


def test_weak_hash_in_code_needs_nothing_first():
    items = plan.build([F("qr.py.md5", "code", "MD5", "hash", "broken", 7.0),
                        F("qr.deps.classical-only", "deps", "rsa", "library", "broken", 1.0, params="4.9")])
    by = _by(items)
    assert by[("MD5", "code")]["needs"] == [] and by[("rsa 4.9", "library")]["phase"] == "Phase 2"


def test_firmware_sample_plan_is_in_the_bundle():
    data = json.loads((ROOT / "examples" / "firmware" / "sample" / "plan.json").read_text())
    streams = [i["stream"] for i in data["items"]]
    assert streams.index("library") < streams.index("firmware")
    assert streams.index("trust-anchor") < streams.index("firmware")
    manifest = json.loads((ROOT / "examples" / "firmware" / "sample" / "manifest.json").read_text())
    assert "plan.json" in {f["path"] for f in manifest["files"]}
