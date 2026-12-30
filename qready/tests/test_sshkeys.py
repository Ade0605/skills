"""SSH public keys: parsed from the key blob, roles from the file, no personal data in the evidence."""

from __future__ import annotations

import base64
import hashlib
from datetime import datetime, timedelta, timezone

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa

from qready.scanners import pki, sshkeys

OPENSSH = (serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH)


def line(key, comment="alice@laptop.example"):
    return key.public_key().public_bytes(*OPENSSH).decode() + " " + comment


def fp(text):  # OpenSSH's definition: SHA-256 of the key blob, base64 without padding
    return "SHA256:" + base64.b64encode(hashlib.sha256(base64.b64decode(text.split()[1])).digest()).decode().rstrip("=")


RSA3072 = rsa.generate_private_key(public_exponent=65537, key_size=3072)
RSA2048 = rsa.generate_private_key(public_exponent=65537, key_size=2048)
EC384 = ec.generate_private_key(ec.SECP384R1())
ED = ed25519.Ed25519PrivateKey.generate()


def test_every_key_type_is_read_from_its_blob(tmp_path):
    keys = {"rsa.pub": RSA3072, "rsa2048.pub": RSA2048, "ec.pub": EC384, "ed.pub": ED,
            "p256.pub": ec.generate_private_key(ec.SECP256R1()), "p521.pub": ec.generate_private_key(ec.SECP521R1())}
    for name, k in keys.items():
        (tmp_path / name).write_text(line(k) + "\n")
    got = {f.path: f for f in pki.scan(tmp_path)}
    assert {p: (f.algorithm, f.params, f.quantum_status) for p, f in got.items()} == {
        "rsa.pub": ("RSA", "3072", "broken"), "rsa2048.pub": ("RSA", "2048", "broken"),
        "ec.pub": ("ECDSA", "secp384r1", "broken"), "p256.pub": ("ECDSA", "secp256r1", "broken"),
        "p521.pub": ("ECDSA", "secp521r1", "broken"), "ed.pub": ("Ed25519", None, "broken")}
    f = got["rsa.pub"]
    assert f.rule_id == "qr.ssh.public-key" and f.module == "pki" and f.line == 1 and f.label == "RSA-3072"
    assert fp(line(RSA3072)) in f.snippet
    for g in got.values():  # the comment is personal data: never in the evidence
        assert "alice" not in g.snippet and "laptop" not in g.snippet


def test_authorized_keys_options_and_cert_authority(tmp_path):
    ssh = tmp_path / ".ssh"
    ssh.mkdir()
    (ssh / "authorized_keys").write_text("\n".join([
        "# Albion jump hosts (fictional)",
        'from="10.0.0.0/8",command="echo \\"hi there\\"",no-pty ' + line(RSA2048),
        "restrict " + line(ED),
        'command="echo \\"a b\\"",cert-authority ' + line(EC384, ""),
        "",
    ]))
    got = sorted(pki.scan(tmp_path), key=lambda f: f.line)
    assert [(f.line, f.algorithm, f.rule_id) for f in got] == [
        (2, "RSA", "qr.ssh.public-key"), (3, "Ed25519", "qr.ssh.public-key"), (4, "ECDSA", "qr.ssh.cert-authority")]
    assert got[2].snippet.startswith("SSH certificate authority key: ecdsa-sha2-nistp384")


def test_known_hosts_markers_and_hashed_hosts(tmp_path):
    host_key = line(ED, "").strip()
    (tmp_path / "known_hosts").write_text("\n".join([
        "|1|c2FsdHNhbHRzYWx0c2FsdA==|aGFzaGhhc2hoYXNoaGFzaGg= " + host_key,
        "git.albion.example,10.0.0.5 " + line(RSA3072, "").strip(),
        "@cert-authority *.albion.example " + line(EC384, "").strip(),
        "@revoked * " + line(RSA2048, "").strip(),  # must not be trusted: not in use, not reported
    ]) + "\n")
    got = sorted(pki.scan(tmp_path), key=lambda f: f.line)
    assert [(f.line, f.algorithm, f.rule_id) for f in got] == [
        (1, "Ed25519", "qr.ssh.public-key"), (2, "RSA", "qr.ssh.public-key"), (3, "ECDSA", "qr.ssh.cert-authority")]
    assert got[0].snippet.startswith("SSH host key (trusted in known_hosts)")


def test_certificate_reports_the_key_it_certifies(tmp_path):
    now = datetime.now(timezone.utc)
    cert = (serialization.SSHCertificateBuilder().public_key(RSA3072.public_key()).serial(7)
            .type(serialization.SSHCertificateType.USER).key_id(b"ops").valid_principals([b"alice"])
            .valid_after(int(now.timestamp())).valid_before(int((now + timedelta(days=7)).timestamp()))
            .sign(ED))
    (tmp_path / "id_rsa-cert.pub").write_bytes(cert.public_bytes() + b" alice@laptop\n")
    (f,) = pki.scan(tmp_path)
    assert (f.algorithm, f.params) == ("RSA", "3072") and "ssh-rsa-cert-v01@openssh.com" in f.snippet
    assert fp(line(RSA3072)) in f.snippet  # the key's own fingerprint, as ssh-keygen -l prints it


def test_anything_else_is_ignored(tmp_path):
    good = line(ED).split()
    blob = base64.b64decode(good[1])
    (tmp_path / "bad.pub").write_text("\n".join([
        f"ssh-rsa {good[1]} wrong type for the blob",
        f"ssh-ed25519 {base64.b64encode(blob[:-5]).decode()} truncated",
        "ssh-ed25519 not*base64",
        "mlkem-unknown-type AAAA",
    ]) + "\n")
    (tmp_path / "pem.pub").write_bytes(ED.public_key().public_bytes(serialization.Encoding.PEM,
                                                                    serialization.PublicFormat.SubjectPublicKeyInfo))
    (tmp_path / "notes.txt").write_text(line(ED) + "\n")  # not an SSH key file
    # the PEM key is not an SSH key; it is read as a PEM key file (cosign writes cosign.pub like this)
    assert [(f.path, f.rule_id, f.label) for f in pki.scan(tmp_path)] == [("pem.pub", "qr.pki.public-key", "Ed25519")]
    assert sshkeys.describe("ssh-ed25519", blob) == ("Ed25519", None, "broken")
