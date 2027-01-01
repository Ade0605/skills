"""OpenVPN configurations (scanners/openvpn.py). What OpenVPN 2.7.10 with OpenSSL 3.5.10 did with the fixtures is
described in tests/fixtures/openvpn/SOURCE.md."""

from __future__ import annotations

import json
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from qready.rules import FIX_3DES, FIX_DES
from qready.scanners import config, keyid, openvpn, pki

FIX = Path(__file__).parent / "fixtures" / "openvpn"
PARSE = json.loads((FIX / "parse-reference.json").read_text())
HANDSHAKES = json.loads((FIX / "handshakes.json").read_text())
CLIENT = "client\ndev tun\nproto udp\nremote vpn.albion.example 1194\nca ca.crt\ncert client.crt\nkey client.key\n"


def _scan(tmp_path: Path, files: dict[str, str], snippets: bool = True):
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    return config.scan(tmp_path, snippets)


def test_parse_matches_openvpn():
    """Quotes, comments, "--", a later option replacing an earlier one, a byte-order mark and inline blocks, as
    OpenVPN's own parameter dump showed them. OpenVPN refused 3 of the lines (an unclosed quote, a bad escape, an
    unknown cipher); the parser sets nothing from the first two."""
    assert len(PARSE["cases"]) == 15 and sum(c["openvpn_refused"] for c in PARSE["cases"]) == 3
    for c in PARSE["cases"]:
        text = (c["config"] + "\n" + PARSE["base"]) if c["config"].startswith("\ufeff") else PARSE["base"] + c["config"] + "\n"
        opts = openvpn.read(text)
        last = {o["name"]: o for o in opts}
        if c["openvpn_refused"]:
            if "AES-128-GCM\\\\" not in c["config"]:  # OpenVPN refused the cipher name, not the line
                assert "data-ciphers" not in last, c["config"]
            continue
        dc = last.get("data-ciphers")
        got = ":".join(x.strip() for x in dc["args"][0].split(":")) if dc else "AES-256-GCM:AES-128-GCM:CHACHA20-POLY1305"
        assert got == c["data_ciphers"], c["config"]
        assert (last["cipher"]["args"][0] if "cipher" in last else "BF-CBC") == c["cipher"], c["config"]
        assert ("tls-crypt" in last) == c["tls_crypt"], c["config"]


def test_parse_line():
    assert openvpn.parse_line('--tls-groups "X25519MLKEM768:X25519" # note') == ["tls-groups", "X25519MLKEM768:X25519"]
    assert openvpn.parse_line("ca 'a b\\c'") == ["ca", "a b\\c"]  # no escapes inside single quotes
    assert openvpn.parse_line("a\\ b \\\\x") == ["a b", "\\x"]
    assert openvpn.parse_line("a#b ;c") == ["a#b"]
    assert openvpn.parse_line("--") == ["--"] and openvpn.parse_line("--x") == ["x"]  # bypass_doubledash: 3 chars or more
    for refused in ('x "open', "x 'open", "a\\q"):
        assert openvpn.parse_line(refused) == []


def test_findings_agree_with_real_handshakes(tmp_path):
    """Each side of 16 OpenVPN handshakes, scanned: a side rated quantum-vulnerable never got a hybrid key
    agreement, a pair both rated resistant with high confidence always did (or failed to connect), and a
    classical key agreement never came from a pair both rated resistant with high confidence."""
    assert len(HANDSHAKES["handshakes"]) == 16
    expected = {
        "default": ("unknown", "unknown"), "classical": ("broken", "broken"),
        "hybrid": ("resistant/medium", "resistant/medium"), "hybrid-only": ("resistant/high", "resistant/high"),
        "fallback": ("resistant/medium", "broken"), "default-server-old-client": ("unknown", "broken"),
        "hybrid-only-vs-old": ("resistant/high", "broken"), "tls12-default": ("unknown", "broken"),
        "tls12-hybrid": ("resistant/medium", "broken"), "tls12-hybrid-only": ("resistant/medium", "broken"),
        "lowercase": ("resistant/high", "resistant/high"), "secp-hybrid-vs-default": ("unknown", "resistant/medium"),
        "secp-hybrid": ("resistant/high", "resistant/high"),
        "tls-crypt-classical": ("resistant/medium", "resistant/medium"),
        "pure-mlkem": ("resistant/high", "resistant/high"), "pure-mlkem-vs-old": ("resistant/high", "broken"),
    }
    for h in HANDSHAKES["handshakes"]:
        rated = []
        for side in ("server", "client"):
            found = _scan(tmp_path / h["name"] / side, {f"{side}.ovpn": CLIENT + h[side] + "\n"})
            kex = [f for f in found if f.rule_id == "qr.cfg.openvpn-kex"]
            assert len(kex) == 1
            f = kex[0]
            rated.append(f.quantum_status if f.quantum_status != "resistant" else f"resistant/{f.confidence}")
        assert tuple(rated) == expected[h["name"]], h["name"]
        hybrid = h["key_agreement"] is not None and "MLKEM" in h["key_agreement"].upper()
        if "broken" in rated:
            assert not hybrid, h["name"]
        if rated == ["resistant/high", "resistant/high"]:
            assert hybrid, h["name"]
        if h["key_agreement"] and not hybrid:
            assert rated != ["resistant/high", "resistant/high"], h["name"]


def test_findings(tmp_path):
    found = _scan(tmp_path, {"staff.ovpn": CLIENT + (
        "tls-groups X25519:secp256r1\n"
        "<tls-crypt>\n-----BEGIN OpenVPN Static key V1-----\n0000\n-----END OpenVPN Static key V1-----\n</tls-crypt>\n"
        "data-ciphers AES-256-GCM:?bf-cbc:CAST5-CBC\n"
        "data-ciphers-fallback DES-CBC\n"
        "cipher DES-EDE3-CBC\n"
        "ncp-ciphers RC2-CBC:IDEA-CBC\n"
        "tls-version-min 1.1\n")})
    got = [(f.rule_id, f.quantum_status, f.label, f.line, f.confidence) for f in found]
    assert got == [
        ("qr.cfg.openvpn-kex", "resistant", "X25519 + tls-crypt pre-shared key", 8, "medium"),
        ("qr.cfg.legacy-tls", "broken", "TLS < 1.2", 18, "high"),
        ("qr.cfg.openvpn-cipher", "broken", "Triple DES", 16, "high"),
        ("qr.cfg.openvpn-cipher", "broken", "Blowfish", 14, "high"),
        ("qr.cfg.openvpn-cipher", "broken", "CAST5", 14, "high"),
        ("qr.cfg.openvpn-cipher", "broken", "DES", 15, "high"),
        ("qr.cfg.openvpn-cipher", "broken", "RC2", 17, "high"),
        ("qr.cfg.openvpn-cipher", "broken", "IDEA", 17, "high"),
        ("qr.cfg.openvpn-static-key-stored", "resistant", "OpenVPN tls-crypt key", 9, "medium"),
    ]
    assert found[0].fix_hint == openvpn.FIX_TLS_CRYPT and "poor-man's" in found[0].fix_hint
    assert found[0].snippet == "tls-groups X25519:secp256r1" and found[2].snippet == "cipher DES-EDE3-CBC"
    assert [f.fix_hint for f in found[2:6]] == [FIX_3DES, openvpn.FIX_64BIT, openvpn.FIX_64BIT, FIX_DES]
    assert found[8].snippet is None and "0000" not in json.dumps([f.to_dict() for f in found])
    assert all(f.snippet is None for f in _scan(tmp_path / "quiet", {"a.ovpn": CLIENT + "tls-groups X25519\n"}, False))


def test_tls_auth_static_key_and_tls_crypt_v2(tmp_path):
    found = _scan(tmp_path, {
        "auth.ovpn": CLIENT + "tls-groups X25519\ntls-auth ta.key 1\n",
        "v2.ovpn": CLIENT + "<tls-crypt-v2>\nx\n</tls-crypt-v2>\n",
        "static.conf": "dev tun\nremote 192.0.2.1\nsecret static.key\n",
        "inline-static.conf": "dev tun\nremote 192.0.2.1\n<secret>\nx\n</secret>\n",
        "max.ovpn": CLIENT + "tls-groups X25519MLKEM768\ntls-version-max 1.2\n",
    })
    got = [(f.path, f.rule_id, f.quantum_status, f.label, f.confidence, f.line) for f in found]
    assert got == [
        ("auth.ovpn", "qr.cfg.openvpn-kex", "broken", "X25519", "high", 8),  # tls-auth does not encrypt
        ("inline-static.conf", "qr.cfg.openvpn-kex", "resistant", "pre-shared static key", "medium", 3),
        ("inline-static.conf", "qr.cfg.openvpn-static-key-stored", "resistant", "OpenVPN secret key", "medium", 3),
        ("max.ovpn", "qr.cfg.openvpn-kex", "broken", "TLS 1.2 key exchange", "high", 9),
        ("static.conf", "qr.cfg.openvpn-kex", "resistant", "pre-shared static key", "medium", 3),
        ("v2.ovpn", "qr.cfg.openvpn-kex", "resistant", "TLS default key exchange + tls-crypt-v2 pre-shared key",
         "medium", 1),
        ("v2.ovpn", "qr.cfg.openvpn-static-key-stored", "resistant", "OpenVPN tls-crypt-v2 key", "medium", 8),
    ]
    assert found[1].fix_hint == openvpn.FIX_STATIC and found[3].fix_hint == openvpn.FIX_TLS12
    assert found[1].snippet is None and found[4].snippet == "secret static.key"


def test_kind(tmp_path):
    assert openvpn.kind(Path("a.ovpn"), "")
    assert openvpn.kind(Path("server.conf"), "port 1194\ndev tun\nca ca.crt\n")
    assert openvpn.kind(Path("a.conf"), "persist-key\npersist-tun\n")
    assert not openvpn.kind(Path("a.conf"), "dev tun\n")
    assert not openvpn.kind(Path("a.conf"), "persist-key\n")
    assert not openvpn.kind(Path("nginx.conf"), "server {\n  listen 443 ssl;\n  ssl_certificate a.pem;\n}\n")
    assert _scan(tmp_path, {"app.conf": "remote = origin\ncipher = aes\n"}) == []


def test_inline_private_key_is_found_by_the_key_scanners(tmp_path):
    """An inline <key> in a .ovpn file is read by scanners/embedded.py, like a key in any other configuration."""
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                            serialization.NoEncryption()).decode()
    (tmp_path / "laptop.ovpn").write_text(CLIENT.replace("key client.key\n", "") + f"<key>\n{pem}</key>\n")
    found = [f for f in pki.scan(tmp_path) if f.rule_id == "qr.pki.private-key"]
    assert [(f.path, f.line, f.key_id) for f in found] == [("laptop.ovpn", 8, keyid.of(key.public_key()))]


def test_edges(tmp_path):
    # inline blocks: one option each; the end tag is matched at the start of a line (after spaces), like
    # read_inline_file; "<ca> x" is not an inline block; an unclosed block runs to the end of the file
    opts = openvpn.read("<tls-crypt>\nx\n  </tls-crypt> trailing\ntls-groups X25519\n<ca> x\n<secret>\ny\n")
    assert [(o["name"], o["line"], o["inline"]) for o in opts] == [
        ("tls-crypt", 1, True), ("tls-groups", 4, False), ("<ca>", 5, False), ("secret", 6, True)]
    assert openvpn.read("\ufefftls-groups X25519\n")[0]["name"] == "tls-groups"
    assert openvpn.read("tls-groups X25519\n")[0]["name"] == "tls-groups"  # only a byte-order mark is dropped
    assert not openvpn.kind(Path("a.conf"), "dev null\nremote 192.0.2.1\n")
    found = _scan(tmp_path, {
        "later.ovpn": CLIENT + "tls-groups X25519\ntls-groups X25519MLKEM768\n",  # the later one wins
        "both.ovpn": CLIENT + "secret static.key\ntls-groups X25519\n",  # TLS mode: secret is not static key mode
        "max13.ovpn": CLIENT + "tls-groups X25519MLKEM768\ntls-version-max 1.3\ntls-version-min 1.2\n",
        "odd.ovpn": CLIENT + "tls-groups X25519MLKEM768\ntls-version-max latest\ntls-version-min foo\n",
        "dup.ovpn": "\ufefftls-groups X25519\nclient\ndata-ciphers BF-CBC:BF-CFB\n",
    })
    got = [(f.path, f.rule_id, f.quantum_status, f.label, f.line, f.confidence) for f in found]
    assert got == [
        ("both.ovpn", "qr.cfg.openvpn-kex", "broken", "X25519", 9, "high"),
        ("dup.ovpn", "qr.cfg.openvpn-kex", "broken", "X25519", 1, "high"),
        ("dup.ovpn", "qr.cfg.openvpn-cipher", "broken", "Blowfish", 3, "high"),
        ("later.ovpn", "qr.cfg.openvpn-kex", "resistant", "X25519MLKEM768", 9, "high"),
        ("max13.ovpn", "qr.cfg.openvpn-kex", "resistant", "X25519MLKEM768", 8, "high"),
        ("odd.ovpn", "qr.cfg.openvpn-kex", "resistant", "X25519MLKEM768", 8, "high"),
    ]
    default = _scan(tmp_path / "d", {"a.ovpn": CLIENT})[0]
    assert (default.quantum_status, default.confidence, default.line, default.fix_hint) == (
        "unknown", "medium", 1, openvpn.FIX_DEFAULT)
