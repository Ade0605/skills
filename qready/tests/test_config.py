from pathlib import Path

from qready.scanners import config

FIXTURES = Path(__file__).parent / "fixtures" / "config"


def _by_place():
    return {(f.path, f.line): f for f in config.scan(FIXTURES)}


def test_expected_findings_and_nothing_else():
    got = {(f.path, f.line, f.rule_id, f.quantum_status, f.confidence) for f in config.scan(FIXTURES)}
    assert got == {
        ("etc/ssh/sshd_config", 3, "qr.cfg.ssh-hostkey", "broken", "high"),
        ("etc/ssh/sshd_config", 4, "qr.cfg.ssh-hostkey", "broken", "high"),
        ("etc/ssh/sshd_config", 5, "qr.cfg.ssh-hostkey", "broken", "high"),
        ("etc/ssh/sshd_config", 7, "qr.cfg.ssh-hostkey", "resistant", "high"),
        ("apache-old/strict.conf", 3, "qr.cfg.tls-groups", "broken", "high"),
        ("split/tls/policy.conf", 1, "qr.cfg.tls-groups", "resistant", "high"),
        ("etc/ssh/sshd_config.d/10-kex.conf", 2, "qr.cfg.ssh-kex", "resistant", "medium"),
        ("home/.ssh/config", 2, "qr.cfg.ssh-kex", "broken", "high"),
        ("home/.ssh/config", 4, "qr.cfg.ssh-kex", "resistant", "high"),
        ("home/.ssh/config", 6, "qr.cfg.ssh-kex", "resistant", "medium"),
        ("nginx/site.conf", 4, "qr.cfg.legacy-tls", "broken", "high"),
        ("nginx/site.conf", 5, "qr.cfg.tls-groups", "broken", "high"),
        ("nginx/pq.conf", 5, "qr.cfg.tls-groups", "resistant", "medium"),
        ("legacy-site/default.conf", 2, "qr.cfg.tls-groups-default", "unknown", "medium"),
        # nginx TLS servers with no ssl_ciphers anywhere in their folder: nginx's default allows static RSA
        ("legacy-site/default.conf", 2, "qr.cfg.tls-ciphers-default", "broken", "medium"),
        ("nginx/site.conf", 2, "qr.cfg.tls-ciphers-default", "broken", "medium"),
        ("split/tls/certificate_files.conf", 1, "qr.cfg.tls-ciphers-default", "broken", "medium"),
        ("apache/ssl.conf", 4, "qr.cfg.legacy-tls", "broken", "high"),
        ("apache/ssl.conf", 5, "qr.cfg.tls-groups", "resistant", "high"),
        ("openssl/openssl.cnf", 3, "qr.cfg.tls-groups", "resistant", "high"),
    }


def test_details():
    f = _by_place()
    assert [f[("etc/ssh/sshd_config", n)].algorithm for n in (3, 4, 5)] == ["RSA", "Ed25519", "DSA"]
    assert f[("etc/ssh/sshd_config", 7)].algorithm == "ML-DSA-44 hybrid"
    assert "already weak today" in f[("etc/ssh/sshd_config", 5)].fix_hint
    assert f[("apache/ssl.conf", 4)].fix_hint.startswith("Allows tlsv1.1.")  # all -SSLv3 -TLSv1 leaves TLS 1.1 on
    assert f[("nginx/site.conf", 4)].fix_hint.startswith("Allows TLSv1 and TLSv1.1.")
    assert f[("nginx/site.conf", 5)].algorithm == "X25519"
    assert f[("nginx/pq.conf", 5)].algorithm == "X25519MLKEM768"
    assert "fallback" in f[("nginx/pq.conf", 5)].fix_hint
    assert f[("home/.ssh/config", 2)].snippet == "KexAlgorithms diffie-hellman-group14-sha256,ecdh-sha2-nistp256"


def test_server_without_kex_gets_a_default_finding(tmp_path):
    (tmp_path / "sshd_config").write_text("# KexAlgorithms curve25519-sha256\nPort 22\n")
    found = config.scan(tmp_path)
    assert [(f.rule_id, f.quantum_status, f.line) for f in found] == [("qr.cfg.ssh-kex-default", "unknown", None)]


def test_removing_the_hybrid_from_the_default_is_broken(tmp_path):
    (tmp_path / "sshd_config").write_text("KexAlgorithms -mlkem768x25519-sha256,sntrup761x25519-sha512\n")
    (f,) = config.scan(tmp_path)
    assert (f.rule_id, f.quantum_status) == ("qr.cfg.ssh-kex", "broken")


def test_snippets_can_be_left_out():
    assert all(f.snippet is None for f in config.scan(FIXTURES, snippets=False))


def test_code_and_unrelated_files_are_ignored(tmp_path):
    (tmp_path / "app.py").write_text("ssl_protocols = 'TLSv1'\n")
    (tmp_path / "notes.conf").write_text("# ssl_protocols TLSv1\nworkers 4\n")
    assert config.scan(tmp_path) == []
