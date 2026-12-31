"""VPN configurations (scanners/vpn.py): strongSwan swanctl.conf and ipsec.conf, and WireGuard. What strongSwan
and wireguard-tools report for the fixtures is described in tests/fixtures/vpn/SOURCE.md."""

from __future__ import annotations

import base64
import json
import shutil
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import x25519

from qready import cbom, key_inventory, plan
from qready.rules import FIX_3DES, FIX_DES
from qready.scanners import config, keyid, vpn

FIX = Path(__file__).parent / "fixtures" / "vpn"
REF = json.loads((FIX / "proposals-reference.json").read_text())


def _scan(tmp_path: Path, files: dict[str, str], snippets: bool = True):
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    return config.scan(tmp_path, snippets)


def test_proposals_match_strongswan():
    """Each of 72 proposal strings is accepted or refused as strongSwan master refused it, with the same key
    exchange in each slot (swanctl --list-conns: ke, ake1 ...)."""
    assert len(REF["proposals"]) == 72 and sum(p["loaded"] for p in REF["proposals"]) == 23
    for p in REF["proposals"]:
        got = vpn.parse_proposal(p["proposal"])
        assert (got is not None) == p["loaded"], p["proposal"]
        if got:
            assert {str(k): v for k, v in sorted(got["slots"].items())} == p["slots"], p["proposal"]


def test_default_proposals_are_classical():
    """strongSwan's default IKE proposals, as swanctl --list-conns showed them with the ML-KEM plugin loaded."""
    assert vpn.DEFAULT_KE == REF["default_ike_ke"]
    assert not set(vpn.DEFAULT_KE) & vpn.ML_KEM


def test_swanctl(tmp_path):
    shutil.copy(FIX / "swanctl.conf", tmp_path / "swanctl.conf")
    got = [(f.rule_id, f.quantum_status, f.label, f.line, f.confidence) for f in config.scan(tmp_path)]
    assert got == [
        ("qr.cfg.ike-kex", "broken", "DH-2048", 5, "high"),
        ("qr.cfg.ike-kex", "resistant", "ML-KEM-768 hybrid", 12, "high"),
        ("qr.cfg.ike-kex", "resistant", "ML-KEM-768 with classical fallback", 19, "medium"),
        ("qr.cfg.ike-kex", "broken", "ECDH-secp256r1", 23, "high"),
        ("qr.cfg.ike-kex", "broken", "DH-1024", 31, "high"),
        ("qr.cfg.ipsec-weak", "broken", "Triple DES", 31, "high"),
        ("qr.cfg.ipsec-weak", "broken", "HMAC-MD5", 31, "high"),
        ("qr.cfg.ipsec-weak", "broken", "DH-1024", 31, "high"),
        ("qr.cfg.ipsec-weak", "broken", "DH-1536", 31, "high"),
        ("qr.cfg.ipsec-weak", "broken", "Triple DES", 34, "high"),
        ("qr.cfg.ipsec-weak", "broken", "HMAC-MD5", 34, "high"),
        ("qr.cfg.ike-kex", "resistant", "ML-KEM-1024", 38, "high"),
    ]
    found = config.scan(tmp_path)
    assert found[3].fix_hint == vpn.FIX_IKE_DEFAULT and "default proposals" in found[3].snippet
    assert "RFC 8247: SHOULD NOT" in found[7].snippet and "RFC 8221: MUST NOT" in found[10].snippet
    assert "NIST SP 800-131A" in found[5].snippet  # RFC 8247 lists 3DES as MAY for IKEv2
    assert cbom.nist_quantum_level(found[11]) == 5
    assert cbom.nist_quantum_level(found[1]) is None and cbom.nist_quantum_level(found[2]) is None  # hybrid, fallback
    assert all(plan.workstream(f) == "protocol" for f in found)


def test_swanctl_syntax(tmp_path):
    """Settings syntax: nested sections, "#" comments, quoted values, several settings on a line, "default"."""
    found = _scan(tmp_path, {"etc/swanctl/conf.d/site.conf": (
        'connections {\n'
        '  # proposals = aes256-sha256-modp1024\n'
        '  a { proposals = "aes256-sha256-x25519-ke1_mlkem768, default" }  # a classical fallback\n'
        '  b : a { proposals = aes256gcm16-prfsha256-mlkem768-ke1_x25519 }\n'
        '  c { version = 2 } d { proposals = aes256-sha256-ecp384 }\n'
        '  e { proposals = aes256-sha2;modp2048 }\n'
        '  f : a { version = 2 }\n'
        '  g : connections.a { version = 2 }\n'
        '}\n')})
    got = [(f.snippet.split(":")[0], f.quantum_status, f.label, f.line) for f in found]
    assert got == [
        ("connection a (swanctl.conf)", "resistant", "ML-KEM-768 with classical fallback", 3),
        ("connection b (swanctl.conf)", "resistant", "ML-KEM-768 hybrid", 4),
        ("connection c (swanctl.conf)", "broken", "ECDH-secp256r1", 5),
        ("connection d (swanctl.conf)", "broken", "ECDH-secp384r1", 5),
        ("connection e (swanctl.conf)", "unknown", "unrecognised IKE proposal", 6),
        ("connection f (swanctl.conf)", "broken", "ECDH-secp256r1", 7),  # "a" names no section: defaults
        ("connection g (swanctl.conf)", "resistant", "ML-KEM-768 with classical fallback", 3),  # inherits a
    ]
    assert found[4].fix_hint == vpn.FIX_IKE_UNKNOWN and "Libreswan" in found[4].fix_hint
    assert [f.confidence for f in found] == ["medium", "high", "high", "high", "medium", "high", "medium"]


def test_ipsec_conf(tmp_path):
    """ipsec.conf: "!" makes a list strict; without it the default proposals are added (stroke_config.c);
    %default and also= are applied, and auto=ignore connections are skipped."""
    shutil.copy(FIX / "ipsec.conf", tmp_path / "ipsec.conf")
    found = config.scan(tmp_path)
    got = [(f.rule_id, f.quantum_status, f.label, f.line) for f in found]
    assert got == [
        ("qr.cfg.ike-kex", "broken", "DH-2048", 5),
        ("qr.cfg.ike-kex", "resistant", "ML-KEM-768 with classical fallback", 18),
        ("qr.cfg.ipsec-weak", "broken", "Triple DES", 19),
        ("qr.cfg.ipsec-weak", "broken", "HMAC-MD5", 19),
    ]
    assert found[0].snippet.startswith("connection site-a (ipsec.conf)")
    assert "defaults are also accepted" in found[1].snippet
    strict = (FIX / "ipsec.conf").read_text().replace("ke1_mlkem768\n", "ke1_mlkem768!\n")
    found = _scan(tmp_path / "strict", {"ipsec.conf": strict})
    assert [(f.quantum_status, f.label) for f in found[:2]] == [("broken", "DH-2048"), ("resistant", "ML-KEM-768 hybrid")]


def _wg_keys():
    k = x25519.X25519PrivateKey.generate()
    raw = k.private_bytes_raw()
    return base64.b64encode(raw).decode(), base64.b64encode(k.public_key().public_bytes_raw()).decode(), k.public_key()


def test_wireguard(tmp_path):
    """Keys are made here and never stored. The public key derived from PrivateKey matched wg pubkey (SOURCE.md)."""
    priv, pub, pub_key = _wg_keys()
    psk = base64.b64encode(bytes(range(32))).decode()
    peers = (FIX / "peers.txt").read_text().split()
    text = (f"[Interface]\nAddress = 10.8.0.1/24\nprivatekey = {priv}\nListenPort = 51820\n\n"
            f"[Peer]\nPublicKey = {peers[0]}\nPresharedKey = {psk}\nAllowedIPs = 10.8.0.2/32\n\n"
            f"[PEER]\npublickey = {peers[1]}\nAllowedIPs = 10.8.0.3/32\n")
    found = _scan(tmp_path, {"wg0.conf": text})
    got = [(f.rule_id, f.quantum_status, f.label, f.line) for f in found]
    assert got == [
        ("qr.cfg.wireguard-private-key", "broken", "X25519", 3),
        ("qr.cfg.wireguard-peer", "resistant", "X25519 + preshared key", 7),
        ("qr.cfg.wireguard-psk-stored", "resistant", "WireGuard preshared key", 8),
        ("qr.cfg.wireguard-peer", "broken", "X25519", 12),
    ]
    assert found[0].key_id == keyid.of(pub_key) and pub in found[0].snippet
    assert found[1].key_id == keyid.of(x25519.X25519PublicKey.from_public_bytes(base64.b64decode(peers[0])))
    for f in found:  # neither secret is ever shown
        assert priv not in json.dumps(f.to_dict()) and psk not in json.dumps(f.to_dict())
    assert found[3].fix_hint == vpn.FIX_WG and "wg genpsk" in found[3].fix_hint
    assert plan.workstream(found[0]) == "rotate-key"
    inv = key_inventory.build([({"asset": "vpn", "id": "s1"}, found)])
    assert inv["totals"]["private_exposed"] == 1 and inv["totals"]["keys"] == 3
    keys = cbom._keys(found)
    assert [k["cryptoProperties"]["relatedCryptoMaterialProperties"]["type"] for k in keys].count("private-key") == 1
    assert all(f.snippet is None for f in _scan(tmp_path / "quiet", {"wg0.conf": text}, snippets=False))


def test_wireguard_peers_only_and_not_vpn(tmp_path):
    peers = (FIX / "peers.txt").read_text().split()
    found = _scan(tmp_path, {
        "peers.conf": "".join(f"[Peer]\nPublicKey = {p}\nAllowedIPs = 10.9.0.{n}/32\n\n" for n, p in enumerate(peers, 2)),
        "bad.conf": "[Peer]\nPublicKey = not-a-key\n",
        "app.conf": "[Interface]\nname = eth0\n",
        "other.conf": "connections = 5\nconn_timeout = 3\n",
    })
    assert [(f.path, f.quantum_status, f.key_id is not None) for f in found] == [
        ("bad.conf", "broken", False), ("peers.conf", "broken", True), ("peers.conf", "broken", True),
        ("peers.conf", "broken", True)]
    assert vpn.kind(Path("x.conf"), "connections = 5\n") is None


def test_more_proposals_and_esp_match_strongswan():
    """Repeated key exchanges, KE_NONE, AEAD with and without integrity, letter case, and ESP proposals, each as
    strongSwan master loaded or refused it. The empty value and the trailing comment are read from a file below."""
    for p in REF["more_ike"]:
        if p["proposal"] in ("", "aes256-sha256-ecp256 # note"):
            continue
        got = vpn.parse_proposal(p["proposal"], "ike")
        assert (got is not None) == p["loaded"], p["proposal"]
        if got:
            assert [{str(k): v for k, v in got["slots"].items()}] == p["proposals"], p["proposal"]
    assert len(REF["esp"]) == 14
    for p in REF["esp"]:
        got = vpn.parse_proposal(p["proposal"], "esp")
        assert (got is not None) == p["loaded"], p["proposal"]
        if got:
            assert [{str(k): v for k, v in got["slots"].items()}] == p["proposals"], p["proposal"]
    assert len(REF["ah"]) == 8
    for p in REF["ah"]:
        got = vpn.parse_proposal(p["proposal"], "ah")
        assert (got is not None) == p["loaded"], p["proposal"]
        if got:
            assert [{str(k): v for k, v in got["slots"].items()}] == p["proposals"], p["proposal"]
    assert vpn.parse_proposal("") is None and vpn.parse_proposal(" - ") is None
    assert vpn.judge_ike("aes256-sha256-ecp256-ke1_mlkem768-ke1_ecp384", True)["status"] == "optional"
    assert vpn.judge_ike("aes256-sha256-ke1_mlkem768-ecp256", True)["status"] == "required"
    assert vpn.judge_ike("aes256-sha256-ke1_mlkem768-ecp256", False)["status"] == "optional"


def test_swanctl_values_inheritance_and_fixes(tmp_path):
    found = _scan(tmp_path, {"swanctl.conf": (
        "connections {\n"
        "  empty { proposals = }\n"
        "  mixed { proposals = aes256-sha256-ecp384, default }\n"
        "  noted { proposals = aes256-sha256-ecp256 # note\n"
        "  }\n"
        "  legacy {\n"
        "    proposals = des-md5-prfmd5-modp768, des-md5-modp768, null-sha256-modp1024s160\n"
        "    children { lan { esp_proposals = blowfish-sha256, 3des-md5, des-sha256 } }\n"
        "  }\n"
        "  copy : connections.legacy { remote_addrs = 192.0.2.99 }\n"
        "  over : connections.legacy { children { lan { esp_proposals = aes256gcm16 } } }\n"
        "  loop : connections.loop { }\n"
        "}\n")})
    by = {}
    for f in found:
        by.setdefault(f.snippet.split(" (swanctl.conf)")[0].split("connection ")[1], []).append(f)
    assert [(f.label, f.fix_hint) for f in by["empty"]] == [("ECDH-secp256r1", vpn.FIX_IKE_DEFAULT)]
    assert [(f.label, f.fix_hint) for f in by["noted"]] == [("ECDH-secp256r1", vpn.FIX_IKE)]
    assert [(f.label, f.fix_hint) for f in by["mixed"]] == [("ECDH-secp384r1", vpn.FIX_IKE)]
    legacy = [(f.rule_id, f.label, f.line, f.fix_hint) for f in by["legacy"]]
    assert legacy == [
        ("qr.cfg.ike-kex", "DH-768", 7, vpn.FIX_IKE),
        ("qr.cfg.ipsec-weak", "DES", 7, FIX_DES),
        ("qr.cfg.ipsec-weak", "HMAC-MD5", 7, vpn.FIX_MD5.format(rfc="8247")),
        ("qr.cfg.ipsec-weak", "HMAC-MD5 PRF", 7, vpn.FIX_MD5.format(rfc="8247")),
        ("qr.cfg.ipsec-weak", "DH-768", 7, vpn.FIX_WEAK_GROUP.format(level="MUST NOT")),
        ("qr.cfg.ipsec-weak", "NULL encryption", 7, vpn.FIX_NULL),
        ("qr.cfg.ipsec-weak", "DH-1024 (160-bit subgroup)", 7, vpn.FIX_WEAK_GROUP.format(level="MUST NOT")),
        ("qr.cfg.ipsec-weak", "Blowfish", 8, vpn.FIX_BLOWFISH),
        ("qr.cfg.ipsec-weak", "Triple DES", 8, FIX_3DES),
        ("qr.cfg.ipsec-weak", "HMAC-MD5", 8, vpn.FIX_MD5.format(rfc="8221")),
        ("qr.cfg.ipsec-weak", "DES", 8, FIX_DES),
    ]
    assert [(f.label, f.line) for f in by["copy"]] == [(f.label, f.line) for f in by["legacy"]]
    assert [(f.label, f.line) for f in by["over"]] == [(f.label, f.line) for f in by["legacy"][:7]]
    assert [f.label for f in by["loop"]] == ["ECDH-secp256r1"]


def test_snippets_name_strongswan_transforms(tmp_path):
    shutil.copy(FIX / "swanctl.conf", tmp_path / "swanctl.conf")
    found = config.scan(tmp_path)
    assert found[1].snippet.endswith("key exchange CURVE_25519 (31), KE1_ML_KEM_768 (36)")
    assert found[2].snippet.endswith("key exchange ECP_256 (19), KE1_ML_KEM_768 (36), KE1_KE_NONE, MODP_3072 (15)")
    assert found[3].snippet.endswith("CURVE_25519 (31), CURVE_448 (32), ...)")  # the first 8 of 13


def test_ipsec_conf_also_loop_and_strict_esp(tmp_path):
    found = _scan(tmp_path, {"ipsec.conf": (
        "conn a\n    also=b\n    ike=aes256-sha256-ecp384!\n    esp=3des-md5!\n    auto=start\n"
        "conn b\n    also=a\n    auto=ignore\n")})
    assert [(f.label, f.line) for f in found] == [("ECDH-secp384r1", 3), ("Triple DES", 4), ("HMAC-MD5", 4)]


def test_kind():
    assert vpn.kind(Path("a.conf"), "[Interface]\nname = eth0\n") is None
    assert vpn.kind(Path("a.conf"), "PublicKey = abc\n") is None
    assert vpn.kind(Path("ipsec.conf"), "conn x\n") == "ipsec"
    assert vpn.kind(Path("site.conf"), "conn x\n    ike=aes256-sha256-ecp256!\n") == "ipsec"
    assert vpn.kind(Path("site.conf"), "conn x\n") is None
    assert vpn.kind(Path("swanctl.conf"), "") == "swanctl"


def test_wireguard_preshared_key_on_later_peer_and_bad_keys(tmp_path):
    peers = (FIX / "peers.txt").read_text().split()
    psk = base64.b64encode(bytes(32)).decode()
    found = _scan(tmp_path, {"wg1.conf": (
        f"[Peer]\nPublicKey = {peers[0]}\n\n[Peer]\nPublicKey = {peers[1]}\nPresharedKey = {psk}\n\n"
        f"[Peer]\nPublicKey = {base64.b64encode(bytes(16)).decode()}\n\n[Peer]\nPublicKey = {peers[2][:10]}!{peers[2][10:]}\n")})
    got = [(f.rule_id, f.quantum_status, f.line, f.confidence, f.key_id is not None) for f in found]
    assert got == [
        ("qr.cfg.wireguard-peer", "broken", 2, "high", True),
        ("qr.cfg.wireguard-peer", "resistant", 5, "high", True),
        ("qr.cfg.wireguard-psk-stored", "resistant", 6, "medium", False),
        ("qr.cfg.wireguard-peer", "broken", 9, "high", False),  # 16 bytes: not a WireGuard key
        ("qr.cfg.wireguard-peer", "broken", 12, "high", False),  # "!" is not base64; wg refuses it too
    ]


def test_refused_esp_and_ah_proposals(tmp_path):
    """A value runs to the end of the line (strongSwan refused "aes256gcm16  remote_ts = ..." on one line)."""
    found = _scan(tmp_path, {"swanctl.conf": (
        "connections {\n"
        "  a {\n"
        "    proposals = aes256gcm16-prfsha384-x25519-ke1_mlkem768\n"
        "    children {\n"
        "      one { esp_proposals = aes256gcm16  remote_ts = 10.0.0.0/8 }\n"
        "      two { esp_proposals = default, aes256-md5 }\n"
        "      three { ah_proposals = aes256, md5 }\n"
        "    }\n"
        "  }\n"
        "}\n")})
    got = [(f.rule_id, f.quantum_status, f.label, f.line, f.confidence) for f in found]
    assert got == [
        ("qr.cfg.ike-kex", "resistant", "ML-KEM-768 hybrid", 3, "high"),
        ("qr.cfg.ipsec-proposal", "unknown", "unrecognised ESP proposal", 5, "medium"),
        ("qr.cfg.ipsec-weak", "broken", "HMAC-MD5", 6, "high"),
        ("qr.cfg.ipsec-proposal", "unknown", "unrecognised AH proposal", 7, "medium"),
        ("qr.cfg.ipsec-weak", "broken", "HMAC-MD5", 7, "high"),
    ]
    assert found[1].snippet.endswith("does not recognise aes256gcm16  remote_ts = 10.0.0.0/8")
    assert found[3].snippet.endswith("does not recognise aes256") and found[3].fix_hint == vpn.FIX_ESP_UNKNOWN


def test_wireguard_preshared_key_from_wg_set(tmp_path):
    """wg-quick(8): "PreUp = wg set %i private-key <(...)"; wg(8): wg set ... peer <key> preshared-key <file>."""
    peers = (FIX / "peers.txt").read_text().split()
    found = _scan(tmp_path, {"wg0.conf": (
        "[Interface]\nAddress = 10.50.0.1/24\n"
        f"PostUp = wg set %i private-key /etc/wireguard/k peer {peers[1]} remove; "
        f"wg set %i peer {peers[0]} endpoint 192.0.2.1:51820 preshared-key /etc/wireguard/psk\n"
        f"[Peer]\nPublicKey = {peers[0]}\n[Peer]\nPublicKey = {peers[1]}\n")})
    got = [(f.quantum_status, f.label, f.line, f.confidence) for f in found]
    assert got == [("resistant", "X25519 + preshared key", 5, "medium"), ("broken", "X25519", 7, "high")]
    assert "PresharedKey set by wg set on line 3 (the key file is not read)" in found[0].snippet
    assert vpn._wg_set("wg set wg0 peer A preshared-key /a peer B && wg set wg0 peer C preshared-key /c") == \
        {"A": "/a", "C": "/c"}
