import datetime as dt
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import NameOID

from qready.rules import RULES, _pem
from qready.scanners import code, looks_like_test, pki

FIXTURES = Path(__file__).parent / "fixtures"


def _found(findings):
    return {(f.path, f.rule_id) for f in findings}


def test_code_fixtures_find_expected_rules():
    found = _found(code.scan(FIXTURES / "code"))
    expected = {
        ("keys.py", "qr.py.rsa-keygen"), ("keys.py", "qr.py.ec-keygen"), ("keys.py", "qr.py.ecdh"),
        ("keys.py", "qr.py.rsa-oaep"), ("keys.py", "qr.py.md5"), ("keys.py", "qr.py.sha256"),
        ("Signer.java", "qr.java.rsa-keygen"), ("Signer.java", "qr.java.ecdsa-sig"),
        ("tls.go", "qr.go.rsa-keygen"), ("tls.go", "qr.go.ecdsa"), ("tls.go", "qr.go.mlkem"),
        ("tls.go", "qr.go.legacy-tls"), ("tls.go", "qr.go.hybrid-tls"),
        ("handshake.c", "qr.c.x25519"), ("handshake.c", "qr.c.aes256"), ("handshake.c", "qr.c.sha1"),
        ("session.js", "qr.js.ec-keypair"), ("session.js", "qr.js.ecdh"), ("session.js", "qr.js.sha1"),
        ("Vault.cs", "qr.cs.rsa"), ("Vault.cs", "qr.cs.ecdh"),
    }
    assert expected <= found, f"missing: {sorted(expected - found)}"
    assert found - expected == set(), f"unexpected: {sorted(found - expected)}"


def test_parameters_and_lines():
    by_rule = {f.rule_id: f for f in code.scan(FIXTURES / "code")}
    assert by_rule["qr.py.rsa-keygen"].params == "2048"
    assert by_rule["qr.py.rsa-keygen"].line == 7
    assert by_rule["qr.py.ec-keygen"].params == "SECP256R1"
    assert by_rule["qr.go.rsa-keygen"].params == "2048"
    assert by_rule["qr.go.mlkem"].params == "768"
    assert by_rule["qr.go.mlkem"].quantum_status == "resistant"


def test_snippets_are_short_and_optional():
    with_snippets = code.scan(FIXTURES / "code")
    assert all(f.snippet and len(f.snippet.splitlines()) <= 5 for f in with_snippets)
    assert all(f.snippet is None for f in code.scan(FIXTURES / "code", snippets=False))


def test_clean_code_has_no_findings():
    assert code.scan(FIXTURES / "clean") == []


def test_scan_is_deterministic():
    a = [f.to_dict() for f in code.scan(FIXTURES / "code")]
    b = [f.to_dict() for f in code.scan(FIXTURES / "code")]
    assert a == b


def test_private_key_snippet_never_holds_key_material(tmp_path):
    body = "QREADYFAKEKEYMATERIAL" * 3
    (tmp_path / "k.pem").write_text("a\nb\n" + _pem("RSA ") + "\n" + body + "\n" + body + "\n-----END RSA PRIVATE KEY-----\n")
    (f,) = [f for f in code.scan(tmp_path) if f.rule_id.startswith("qr.any.")]
    assert f.snippet == _pem("RSA ") and body not in (f.snippet or "")


def test_private_key_in_source(tmp_path):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                            serialization.NoEncryption())
    (tmp_path / "config.yml").write_bytes(b"key: |\n" + pem)
    findings = code.scan(tmp_path)
    assert [f.rule_id for f in findings] == ["qr.any.rsa-private-key"]


def test_vendored_folders_are_skipped(tmp_path):
    (tmp_path / "node_modules" / "lib").mkdir(parents=True)
    (tmp_path / "node_modules" / "lib" / "x.js").write_text('crypto.createHash("md5")')
    assert code.scan(tmp_path) == []


def test_rule_ids_unique_and_statuses_valid():
    ids = [r.id for r in RULES]
    assert len(ids) == len(set(ids))
    assert {r.status for r in RULES} <= {"broken", "weakened", "resistant", "unknown"}


def test_looks_like_test():
    assert looks_like_test("tests/test_x.py")
    assert looks_like_test("src/foo_test.go")
    assert not looks_like_test("src/crypto/keys.py")


def _cert(key, name: str) -> bytes:
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
            .public_key(key.public_key()).serial_number(1)
            .not_valid_before(now).not_valid_after(now + dt.timedelta(days=3650))
            .sign(key, hashes.SHA256()))
    return cert.public_bytes(serialization.Encoding.PEM)


def test_pki_scanner_reads_certificates(tmp_path):
    (tmp_path / "rsa.pem").write_bytes(_cert(rsa.generate_private_key(public_exponent=65537, key_size=3072), "root"))
    (tmp_path / "ec.crt").write_bytes(_cert(ec.generate_private_key(ec.SECP384R1()), "device"))
    found = {(f.path, f.algorithm, f.params, f.quantum_status) for f in pki.scan(tmp_path)}
    assert found == {("rsa.pem", "RSA", "3072", "broken"), ("ec.crt", "ECDSA", "secp384r1", "broken")}


def test_classical_half_of_hybrid_is_not_flagged_broken(tmp_path):
    (tmp_path / "kex_hybrid.py").write_text(
        "from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey\n"
        "from cryptography.hazmat.primitives.asymmetric.mlkem import MLKEM768PrivateKey\n"
        "a = X25519PrivateKey.generate()\n"
        "b = MLKEM768PrivateKey.generate()\n")
    (tmp_path / "kex_plain.py").write_text("a = X25519PrivateKey.generate()\n")
    status = {(f.path, f.line): (f.quantum_status, f.confidence, f.params) for f in code.scan(tmp_path)
              if f.algorithm == "X25519"}
    assert status[("kex_hybrid.py", 3)] == ("resistant", "medium", "hybrid with ML-KEM")
    assert status[("kex_plain.py", 1)] == ("broken", "high", None)
