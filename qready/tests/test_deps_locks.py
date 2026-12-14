from pathlib import Path

from qready.scanners import deps

LOCKS = Path(__file__).parent / "fixtures" / "locks"


def test_lockfiles_in_every_format():
    got = {(f.path, f.line, f.rule_id, f.algorithm, f.params, f.confidence) for f in deps.scan(LOCKS)}
    assert got == {
        # manifests beside lockfiles report what is declared ...
        ("cargo/Cargo.toml", 5, "qr.dep.classical-only", "rsa (RSA)", None, "low"),
        ("npm3/package.json", 1, "qr.dep.classical-only", "jsonwebtoken (JWT)", None, "low"),
        ("pipenv/Pipfile", 2, "qr.dep.classical-only", "pyjwt (JWT)", None, "low"),
        # ... so lockfiles add only what nobody declared (transitive)
        ("cargo/Cargo.lock", 9, "qr.dep.classical-transitive", "p256 (ECC)", "0.13.2", "low"),
        ("go/go.sum", 1, "qr.dep.classical-transitive", "github.com/golang-jwt/jwt/v5 (JWT)", "v5.2.1", "low"),
        ("npm3/package-lock.json", 8, "qr.dep.classical-transitive", "node-rsa (RSA)", "1.1.1", "low"),
        ("npm3/package-lock.json", 9, "qr.dep.classical-transitive", "elliptic (ECC)", "6.6.1", "low"),
        # with no manifest beside them, direct and transitive cannot be told apart
        ("berry/yarn.lock", 4, "qr.dep.classical-locked", "jsonwebtoken (JWT)", "9.0.2", "low"),
        ("yarn1/yarn.lock", 4, "qr.dep.classical-locked", "elliptic (ECC)", "6.6.1", "low"),
        ("npm1/package-lock.json", 5, "qr.dep.classical-locked", "jose (JWT)", "4.15.9", "low"),
        ("pnpm/pnpm-lock.yaml", 12, "qr.dep.classical-locked", "node-rsa (RSA)", "1.1.1", "low"),
        ("gradle/gradle.lockfile", 2, "qr.dep.classical-locked", "com.nimbusds:nimbus-jose-jwt (JWT)", "9.40", "low"),
        ("poetry/poetry.lock", 7, "qr.dep.classical-locked", "ecdsa (ECDSA)", "0.19.0", "low"),
        # resolved versions below the first post-quantum release: what the build actually installs
        ("poetry/poetry.lock", 2, "qr.dep.pq-upgrade-locked", "cryptography", "46.0.7", "medium"),
        ("uv/uv.lock", 9, "qr.dep.pq-upgrade-locked", "paramiko", "4.0.0", "medium"),
    }


def test_resolved_versions_at_or_above_the_floor_are_quiet():
    found = {(f.path, f.algorithm) for f in deps.scan(LOCKS)}
    assert ("uv/uv.lock", "cryptography") not in found  # 48.0.1
    assert ("pipenv/Pipfile.lock", "cryptography") not in found  # 50.0.1


def test_projects_own_packages_are_skipped(tmp_path):
    (tmp_path / "Cargo.toml").write_text('[package]\nname = "rsa"\n\n[dependencies]\nrsa-core = { path = "core" }\n')
    (tmp_path / "Cargo.lock").write_text('[[package]]\nname = "rsa"\nversion = "0.10.0"\n')
    (tmp_path / "uv.lock").write_text('[[package]]\nname = "ecdsa"\nversion = "1.0"\nsource = { editable = "." }\n')
    assert deps.scan(tmp_path) == []


def test_go_indirect_requirements_count_as_transitive(tmp_path):
    (tmp_path / "go.mod").write_text("module x\n\ngo 1.24\n\nrequire github.com/golang-jwt/jwt/v4 v4.5.2 // indirect\n")
    (tmp_path / "go.sum").write_text("github.com/golang-jwt/jwt/v4 v4.5.2 h1:x=\n")
    assert [(f.path, f.rule_id) for f in deps.scan(tmp_path)] == [("go.sum", "qr.dep.classical-transitive")]


def test_large_lockfiles_are_read(tmp_path):
    packages = ",\n".join(f'"node_modules/pkg{i}": {{"version": "1.0.{i}"}}' for i in range(70000))
    (tmp_path / "package-lock.json").write_text(
        '{"lockfileVersion": 3, "packages": {' + packages + ',\n"node_modules/elliptic": {"version": "6.6.1"}}}')
    assert (tmp_path / "package-lock.json").stat().st_size > 2 * 1024 * 1024
    assert [f.algorithm for f in deps.scan(tmp_path)] == ["elliptic (ECC)"]
