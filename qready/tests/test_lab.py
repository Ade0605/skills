"""Q-Lab: real TLS 1.3 handshakes; sizes checked against FIPS 203/204 and the TLS hybrid draft."""

import json
import struct

import pytest

from qready import evidence, lab
from qready.cli import main

needs_35 = pytest.mark.skipif(lab.supported() is not None, reason="needs OpenSSL 3.5 in Python's ssl")


def _hello(server: bool, shares: list[tuple[int, int]]) -> bytes:
    ks = b"".join(struct.pack("!HH", g, n) + bytes(n) for g, n in shares)
    if server:
        ext = struct.pack("!HH", 51, len(ks)) + ks
        body = b"\x03\x03" + bytes(32) + b"\x00" + b"\x13\x01" + b"\x00"
    else:
        ks = struct.pack("!H", len(ks)) + ks
        ext = struct.pack("!HH", 0, 0) + struct.pack("!HH", 51, len(ks)) + ks
        body = b"\x03\x03" + bytes(32) + b"\x00" + b"\x00\x02\x13\x01" + b"\x01\x00"
    body += struct.pack("!H", len(ext)) + ext
    hs = bytes([2 if server else 1]) + len(body).to_bytes(3, "big") + body
    return b"\x16\x03\x01" + struct.pack("!H", len(hs)) + hs


def test_wire_parsing():
    ch = _hello(False, [(0x11EC, 1216), (0x001D, 32)])
    assert lab.first_record(ch + b"\x14\x03\x03\x00\x01\x01") == ch
    assert lab.client_key_shares(ch) == [(0x11EC, 1216), (0x001D, 32)]
    assert lab.server_key_share(_hello(True, [(0x11EC, 1120)])) == (0x11EC, 1120)
    with pytest.raises(ValueError):
        lab.first_record(b"\x17\x03\x03\x00\x00")


def test_rounds_bounds():
    with pytest.raises(ValueError):
        lab.run(rounds=2)


@needs_35
def test_lab_run_exact_sizes(tmp_path, capsys):
    assert main(["lab", "--out", str(tmp_path / "lab"), "--rounds", "5", "--key", str(tmp_path / "k")]) == 0
    assert evidence.verify_bundle(tmp_path / "lab") == []
    r = json.loads((tmp_path / "lab" / "lab.json").read_text())
    cells = {(c["kex"], c["cert"]): c for c in r["cells"]}
    assert len(cells) == 9 and not any("error" in c for c in cells.values())
    # key shares: X25519 32/32; FIPS 203 ML-KEM-768 encapsulation key 1184, ciphertext 1088;
    # the hybrid concatenates them with X25519 (1184 + 32 = 1216, 1088 + 32 = 1120)
    want = {"X25519": (32, 32), "X25519MLKEM768": (1216, 1120), "MLKEM768": (1184, 1088)}
    for (kex, cert), c in cells.items():
        assert c["group"] == kex
        assert [s["bytes"] for s in c["client_key_shares"]] == [want[kex][0]]
        assert c["server_key_share_bytes"] == want[kex][1]
        assert c["rounds"] == 6 and 0 < c["handshake_ms_median"] <= c["handshake_ms_p95"]
        assert c["client_hello_segments"] == -(-c["client_hello_bytes"] // 1460)
        assert c["client_hello_segments_ts"] == -(-c["client_hello_bytes"] // 1448)
    # FIPS 204: an ML-DSA-65 signature is 3309 bytes
    assert cells[("X25519", "mldsa65")]["signature_bytes"] == 3309
    # the server flight grows by exactly the key-share difference for the same certificate,
    # give or take an ECDSA signature's variable DER length (70 to 72 bytes)
    base = cells[("X25519", "rsa")]["server_bytes"]  # RSA signatures have a fixed length
    assert cells[("X25519MLKEM768", "rsa")]["server_bytes"] - base == 1120 - 32
    assert cells[("MLKEM768", "rsa")]["server_bytes"] - base == 1088 - 32
    d = r["openssl_default"]
    assert [s["group"] for s in d["client_key_shares"]] == ["X25519MLKEM768", "X25519"]
    out = capsys.readouterr().out
    assert "ClientHello" in out and "signed manifest" in out
