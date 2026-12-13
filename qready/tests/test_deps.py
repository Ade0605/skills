from pathlib import Path

from qready.scanners import deps

FIXTURES = Path(__file__).parent / "fixtures" / "deps"


def test_expected_findings_and_nothing_else():
    got = {(f.path, f.line, f.rule_id, f.algorithm, f.params) for f in deps.scan(FIXTURES)}
    assert got == {
        ("py/requirements.txt", 1, "qr.dep.pq-upgrade", "cryptography", "42.0"),
        ("py/requirements.txt", 3, "qr.dep.classical-only", "rsa (RSA)", None),
        ("py/pyproject.toml", 3, "qr.dep.classical-only", "pyjwt (JWT)", None),
        ("poetry/pyproject.toml", 3, "qr.dep.pq-upgrade", "paramiko", "4.0"),
        ("js/package.json", 4, "qr.dep.classical-only", "jsonwebtoken (JWT)", None),
        ("js/package.json", 8, "qr.dep.classical-only", "elliptic (ECC)", None),
        ("go/go.mod", 3, "qr.dep.pq-upgrade", "Go toolchain", "1.22"),
        ("go/go.mod", 6, "qr.dep.classical-only", "github.com/golang-jwt/jwt/v5 (JWT)", None),
        ("java/pom.xml", 5, "qr.dep.classical-only", "com.nimbusds:nimbus-jose-jwt (JWT)", None),
        ("rust/Cargo.toml", 5, "qr.dep.classical-only", "rsa (RSA)", None),
        ("rust/Cargo.toml", 7, "qr.dep.classical-only", "x25519-dalek (X25519)", None),
    }


def test_dependency_findings_are_low_confidence_libraries():
    for f in deps.scan(FIXTURES):
        assert (f.module, f.primitive, f.confidence, f.quantum_status) == ("deps", "library", "low", "unknown")


def test_upgrade_hints_name_the_verified_version():
    by = {(f.path, f.line): f for f in deps.scan(FIXTURES)}
    assert "48.0.0" in by[("py/requirements.txt", 1)].fix_hint
    assert "5.1.0" in by[("poetry/pyproject.toml", 3)].fix_hint
    assert "1.24" in by[("go/go.mod", 3)].fix_hint


def test_versions_at_or_above_the_floor_and_unpinned(tmp_path):
    (tmp_path / "requirements.txt").write_text("cryptography==48.0.0\nparamiko>=5.1\ncryptography\n")
    found = deps.scan(tmp_path)
    assert [(f.line, f.params) for f in found] == [(3, None)]
    assert "not pinned" in found[0].fix_hint


def test_broken_manifests_are_skipped(tmp_path):
    (tmp_path / "package.json").write_text("{ not json")
    (tmp_path / "Cargo.toml").write_text("[dependencies\n")
    assert deps.scan(tmp_path) == []


def test_version_compare():
    assert deps._below("1.22", "1.24") and not deps._below("1.24.1", "1.24") and not deps._below("48", "48.0.0")
    assert deps._below("v0.9", "1.0") and deps._below(None, "1.0") is None
