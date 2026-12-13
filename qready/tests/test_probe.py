import datetime as dt
import socket
import ssl
import struct
import threading

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from qready import probe
from qready.cli import main


def _tls_server(tmp_path, *, max12=False, curve=None):
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
    now = dt.datetime.now(dt.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(1).not_valid_before(now).not_valid_after(now + dt.timedelta(days=1))
            .sign(key, hashes.SHA256()))
    (tmp_path / "c.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (tmp_path / "k.pem").write_bytes(key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(tmp_path / "c.pem", tmp_path / "k.pem")
    if max12:
        ctx.maximum_version = ssl.TLSVersion.TLSv1_2
    if curve:
        ctx.set_ecdh_curve(curve)
    return _serve(lambda conn: ctx.wrap_socket(conn, server_side=True).recv(1))


def _serve(handle):
    srv = socket.socket()
    srv.bind(("127.0.0.1", 0))
    srv.listen(5)

    def loop():
        while True:
            conn, _ = srv.accept()
            try:
                handle(conn)
            except Exception:
                pass
            finally:
                conn.close()

    threading.Thread(target=loop, daemon=True).start()
    return srv.getsockname()[1]


@pytest.mark.skipif(ssl.OPENSSL_VERSION_INFO < (3, 5), reason="needs OpenSSL 3.5+ for X25519MLKEM768")
def test_tls_hybrid_server(tmp_path):
    port = _tls_server(tmp_path)
    r = probe.probe_tls("127.0.0.1", port, 5)
    assert (r.version, r.group, r.retry) == ("1.3", "X25519MLKEM768", False)
    (f,) = probe.tls_findings("127.0.0.1", port, r)
    assert (f.rule_id, f.quantum_status, f.path) == ("qr.ep.tls-kex", "resistant", f"tls://127.0.0.1:{port}")


def test_tls_classical_server_answers_with_retry(tmp_path):
    port = _tls_server(tmp_path, curve="prime256v1")
    r = probe.probe_tls("127.0.0.1", port, 5)
    assert (r.version, r.group, r.retry) == ("1.3", "secp256r1", True)
    (f,) = probe.tls_findings("127.0.0.1", port, r)
    assert (f.algorithm, f.quantum_status) == ("secp256r1", "broken")


def test_tls12_only_server(tmp_path):
    port = _tls_server(tmp_path, max12=True)
    (f,) = probe.tls_findings("127.0.0.1", port, probe.probe_tls("127.0.0.1", port, 5))
    assert (f.rule_id, f.quantum_status) == ("qr.ep.tls-no13", "broken")


def test_unreachable_endpoint_is_low_confidence():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    (f,) = probe.scan([f"tls://127.0.0.1:{port}"], timeout=2)
    assert (f.rule_id, f.quantum_status, f.confidence) == ("qr.ep.tls-unreachable", "unknown", "low")


def _kexinit(kex, host_keys):
    def nl(items):
        raw = ",".join(items).encode()
        return struct.pack("!I", len(raw)) + raw
    payload = b"\x14" + b"\x00" * 16 + nl(kex) + nl(host_keys) + b"".join(nl(["none"]) for _ in range(8)) + b"\x00" * 5
    pad = 8 - (len(payload) + 5) % 8 + 8
    return struct.pack("!IB", len(payload) + pad + 1, pad) + payload + b"\x00" * pad


def _ssh_server(kex, host_keys):
    def handle(conn):
        conn.sendall(b"some pre-banner text\r\nSSH-2.0-FakeSSH_1.0\r\n" + _kexinit(kex, host_keys))
        conn.recv(64)
    return _serve(handle)


@pytest.mark.parametrize("kex, status, confidence", [
    (["curve25519-sha256", "ecdh-sha2-nistp256", "kex-strict-s-v00@openssh.com"], "broken", "high"),
    (["curve25519-sha256", "mlkem768x25519-sha256"], "resistant", "medium"),
    (["mlkem768x25519-sha256", "sntrup761x25519-sha512", "ext-info-s"], "resistant", "high"),
])
def test_ssh_kex(kex, status, confidence):
    port = _ssh_server(kex, ["ssh-ed25519"])
    r = probe.probe_ssh("127.0.0.1", port, 5)
    assert r.banner == "SSH-2.0-FakeSSH_1.0" and r.kex == kex
    found = {f.rule_id: f for f in probe.ssh_findings("127.0.0.1", port, r)}
    assert (found["qr.ep.ssh-kex"].quantum_status, found["qr.ep.ssh-kex"].confidence) == (status, confidence)
    assert found["qr.ep.ssh-hostkey"].quantum_status == "broken"


def test_ssh_hybrid_host_key():
    port = _ssh_server(["mlkem768x25519-sha256"], ["ssh-mldsa44-ed25519", "ssh-ed25519"])
    found = probe.ssh_findings("127.0.0.1", port, probe.probe_ssh("127.0.0.1", port, 5))
    keys = sorted((f.algorithm, f.quantum_status, f.confidence) for f in found if f.rule_id == "qr.ep.ssh-hostkey")
    assert keys == [("ssh-ed25519", "broken", "medium"), ("ssh-mldsa44-ed25519", "resistant", "high")]


def test_parse_endpoint():
    assert probe.parse_endpoint("example.com") == ("tls", "example.com", 443)
    assert probe.parse_endpoint("ssh://10.0.0.1") == ("ssh", "10.0.0.1", 22)
    assert probe.parse_endpoint("tls://[::1]:8443") == ("tls", "::1", 8443)
    with pytest.raises(ValueError):
        probe.parse_endpoint("ftp://x")


def test_cli_scans_endpoints_without_a_folder(tmp_path):
    port = _ssh_server(["curve25519-sha256"], ["rsa-sha2-512"])
    out = tmp_path / "out"
    rc = main(["scan", "--endpoint", f"ssh://127.0.0.1:{port}", "--asset", "bastion", "--exposure", "external",
               "--key", str(tmp_path / "k"), "--out", str(out), "--as-of", "2026-12-13"])
    assert rc == 0
    assert main(["verify", str(out)]) == 0
    assert (out / "findings.jsonl").read_text().count("qr.ep.ssh-") == 2
    assert main(["scan", "--asset", "x", "--key", str(tmp_path / "k"), "--out", str(tmp_path / "o2")]) == 2
