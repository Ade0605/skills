"""OpenPGP signatures on their own (scanners/pgpsig.py): detached and clearsigned signatures, APT InRelease
files, and RPM package signatures.

The fixtures were made on 2026-12-30 with GnuPG 2.4.4 (v4: RSA-3072, DSA-2048, EdDSA Ed25519, ECDSA P-256
and P-384), pysequoia 0.1.37 (v6, RFC 9580: Ed25519 and ML-DSA-65+Ed25519) and rpm 4.18.2 (rpmsign); the
signing keys were deleted afterwards and only their public keys are kept. reference.json holds what
gpg --list-packets, Sequoia and rpm report for each.
"""

from __future__ import annotations

import base64
import json
import shutil
import struct
from pathlib import Path

from qready import cbom, key_inventory, plan
from qready.scanners import pgpsig, pki

FIX = Path(__file__).parent / "fixtures" / "pgpsig"
REF = json.loads((FIX / "reference.json").read_text())["files"]
SEQUOIA_HASH = {"SHA256": "SHA-256", "SHA384": "SHA-384", "SHA512": "SHA-512"}
SEQUOIA_ALG = {"Ed25519": 27, "MLDSA65_Ed25519": 30}


def test_signatures_match_gpg_and_sequoia():
    for name, ref in REF.items():
        if name.endswith(".rpm"):
            continue
        (where, line, s), = pgpsig.read((FIX / name).read_bytes())
        if ref["tool"] == "gpg":
            assert (s["version"], s["pk"], pgpsig.HASHES[ref["digest_algo"]], s["type"], s["issuer"], s["fingerprint"],
                    int(s["created"].timestamp())) == \
                (ref["version"], ref["algo"], s["hash"], ref["sigclass"], ref["keyid"], ref["issuer_fpr"], ref["created"]), name
        else:
            assert (s["version"], s["pk"], s["hash"], s["fingerprint"], int(s["created"].timestamp()), s["type"]) == \
                (ref["version"], SEQUOIA_ALG[ref["signer_key_algorithm"]], SEQUOIA_HASH[ref["hash"]], ref["issuer_fpr"],
                 ref["created"], 0), name
    clear = pgpsig.read((FIX / "InRelease").read_bytes())
    text = (FIX / "InRelease").read_bytes()
    assert clear[0][1] == text[:text.index(b"-----BEGIN PGP SIGNATURE-----")].count(b"\n") + 1 == 5


def test_rpm_signatures_match_rpm():
    for name, ref in REF.items():
        if not name.endswith(".rpm"):
            continue
        sigs = pgpsig.rpm((FIX / name).read_bytes())
        shown = [x for x in ref["rpm_pgpsig"] if x != "(none)"]
        assert len(sigs) == len(shown) == 1, name
        (where, s), = sigs
        algo, rest = shown[0].split(", ", 1)
        assert f"{s['algorithm']}/{s['hash'].replace('-', '')}" == algo
        assert rest.endswith(f"Key ID {s['issuer'].lower()}")
        assert s["created"].strftime("%a %b %d %H:%M:%S %Y").replace(" 0", "  ") in rest
    assert [w for w, _ in pgpsig.rpm((FIX / "albion-agent-ed25519.rpm").read_bytes())] == ["header (tag 267)"]
    assert [w for w, _ in pgpsig.rpm((FIX / "albion-agent-rsa3072.rpm").read_bytes())] == ["header (tag 268)"]


def test_rpm_openpgp_tag_and_damage():
    raw = bytearray((FIX / "albion-agent-rsa3072.rpm").read_bytes())
    count, size = struct.unpack(">II", raw[104:112])
    store = 112 + 16 * count
    for n in range(count):  # rewrite tag 268 as tag 278 (OPENPGP): a string array of one base64 packet
        tag, typ, off, cnt = struct.unpack(">IIiI", raw[112 + 16 * n:128 + 16 * n])
        if tag == 268:
            packet = bytes(raw[store + off:store + off + cnt])
            text = base64.b64encode(packet) + b"\0"  # appended to the data store, as entry n's new data
            new = bytearray(raw[:store + size]) + text
            struct.pack_into(">IIiI", new, 112 + 16 * n, 278, 8, size, 1)  # RPM_STRING_ARRAY_TYPE, one string
            struct.pack_into(">II", new, 104, count, size + len(text))
            (where, s), = pgpsig.rpm(bytes(new) + bytes(raw[store + size:]))
            assert where == "header (tag 278)" and s["issuer"] == "C3D7101920150DA5"
    assert pgpsig.rpm(bytes(raw[:100])) == []
    assert pgpsig.rpm(b"\xed\xab\xee\xdb" + bytes(200)) == []  # the signature header's magic is checked


def test_detached_signatures_only():
    # a key file's self-signatures are not standalone signatures, and a signed message is not read
    assert pgpsig.read((FIX / "albion-signers.asc").read_bytes()) == []
    assert pgpsig.signatures(bytes([0xC4, 0x0D, 0x03]) + bytes(12)) == []  # a one-pass signature packet first
    assert pgpsig.parse(b"\x05\x00") is None and pgpsig.parse(b"\x04\x00\x01\x08\x00\xff") is None


def test_scan_links_signatures_to_keys(tmp_path):
    for p in FIX.iterdir():
        shutil.copy(p, tmp_path / p.name)
    found = pki.scan(tmp_path)
    sigs = {(f.path, f.rule_id): f for f in found if f.rule_id.startswith("qr.sign.")}
    assert sorted((p, r, f.label) for (p, r), f in sigs.items()) == [
        ("InRelease", "qr.sign.openpgp", "RSA-3072"),
        ("albion-agent-dsa2048.rpm", "qr.sign.rpm", "DSA-2048"),
        ("albion-agent-ed25519.rpm", "qr.sign.rpm", "Ed25519"),
        ("albion-agent-rsa3072.rpm", "qr.sign.rpm", "RSA-3072"),
        ("notes-dsa.txt.asc", "qr.sign.openpgp", "DSA-2048"),
        ("notes-ed25519.txt.asc", "qr.sign.openpgp", "Ed25519"),
        ("notes-p256.txt.sig", "qr.sign.openpgp", "ECDSA-secp256r1"),
        ("notes-p384.txt.sig", "qr.sign.openpgp", "ECDSA-secp384r1"),
        ("notes-rsa-sha1.txt.sig", "qr.sign.openpgp", "RSA-3072"),
        ("notes-rsa-sha1.txt.sig", "qr.sign.weak-digest", "SHA-1"),
        ("notes-rsa.txt.sig", "qr.sign.openpgp", "RSA-3072"),
        ("notes-v6-ed25519.txt.asc", "qr.sign.openpgp", "Ed25519"),
        ("notes-v6-mldsa65.txt.asc", "qr.sign.openpgp", "ML-DSA-65+Ed25519"),
    ]
    keys = {f.key_id: f for f in found if f.rule_id == "qr.pgp.public-key"}
    for (p, r), f in sigs.items():
        if r != "qr.sign.weak-digest":
            assert f.key_id in keys, p  # every signer key is in the scan
    assert sigs[("notes-v6-mldsa65.txt.asc", "qr.sign.openpgp")].quantum_status == "resistant"
    assert sigs[("notes-rsa.txt.sig", "qr.sign.openpgp")].snippet.startswith(
        "OpenPGP signature: v4 RSA, SHA-512; binary document; issuer fingerprint 97D2EC5EC1A78FA9923F0D60C3D7101920150DA5")
    assert sigs[("notes-rsa.txt.sig", "qr.sign.openpgp")].snippet.endswith("; signer key found in this scan (albion-signers.asc)")
    # without the keys, the signature still names its algorithm, with no size
    for p in tmp_path.glob("*.pub.asc"):
        p.unlink()
    (tmp_path / "albion-signers.asc").unlink()
    alone = {(f.path, f.rule_id): f for f in pki.scan(tmp_path) if f.rule_id.startswith("qr.sign.")}
    assert alone[("notes-rsa.txt.sig", "qr.sign.openpgp")].label == "RSA" and alone[("notes-rsa.txt.sig", "qr.sign.openpgp")].key_id is None
    assert alone[("notes-v6-mldsa65.txt.asc", "qr.sign.openpgp")].label == "ML-DSA-65+Ed25519"
    assert alone[("albion-agent-ed25519.rpm", "qr.sign.rpm")].label == "EdDSA"


def test_plan_inventory_and_cbom(tmp_path):
    for name in ("notes-rsa.txt.sig", "albion-signers.asc", "albion-agent-rsa3072.rpm"):
        shutil.copy(FIX / name, tmp_path / name)
    found = pki.scan(tmp_path)
    assert {plan.workstream(f) for f in found if f.rule_id.startswith("qr.sign.")} == {"trust-anchor"}
    inv = key_inventory.build([({"id": "a", "asset": "A"}, found)])
    rsa = [k for k in inv["keys"] if "OpenPGP signature" in k["formats"]]
    assert len(rsa) == 1 and sorted(rsa[0]["formats"]) == ["OpenPGP key", "OpenPGP signature", "RPM signature"]
    bom = cbom.build(found, "A")
    props = [c["cryptoProperties"]["relatedCryptoMaterialProperties"] for c in bom["components"]
             if c.get("cryptoProperties", {}).get("assetType") == "related-crypto-material"]
    signer = [p for p in props if "signature" in p["format"]]
    assert [(p["format"], p.get("size")) for p in signer] == [("OpenPGP / OpenPGP signature / RPM signature", 3072)]


def _sub(t: int, v: bytes) -> bytes:
    return bytes([len(v) + 1, t]) + v


def test_hand_built_packets():
    fp4 = bytes.fromhex("97D2EC5EC1A78FA9923F0D60C3D7101920150DA5")
    fp6 = bytes(range(32))
    t = struct.pack(">I", 1767225600)  # 2026-01-01T00:00:00Z
    # v3: version, 5, type, creation time, issuer key ID, algorithm, hash
    v3 = bytes([3, 5, 0]) + t + bytes.fromhex("1122334455667788") + bytes([17, 2]) + b"\0\0"
    s = pgpsig.parse(v3)
    assert (s["version"], s["algorithm"], s["hash"], s["issuer"], s["created"].isoformat()) == \
        (3, "DSA", "SHA-1", "1122334455667788", "2026-01-01T00:00:00+00:00")
    assert pgpsig.parse(bytes([3, 6]) + v3[2:]) is None
    # v4: the issuer key ID only in the unhashed area (as older tools write it), and a signature expiry
    hashed = _sub(2, t) + _sub(3, struct.pack(">I", 86400))
    unhashed = _sub(16, fp4[-8:])
    v4 = bytes([4, 0, 1, 8]) + struct.pack(">H", len(hashed)) + hashed + struct.pack(">H", len(unhashed)) + unhashed + b"\0\0"
    s = pgpsig.parse(v4)
    assert (s["issuer"], s["fingerprint"], s["expires"].isoformat()) == ("C3D7101920150DA5", None, "2026-01-02T00:00:00+00:00")
    # v6: four-octet area lengths; the creation time here only in the unhashed area; a v6 key ID is the
    # fingerprint's first eight octets (RFC 9580 5.5.4.3, Sequoia's KeyID::from)
    hashed = _sub(33, b"\x06" + fp6)
    unhashed = _sub(2, t)
    v6 = bytes([6, 0, 30, 10]) + struct.pack(">I", len(hashed)) + hashed + struct.pack(">I", len(unhashed)) + unhashed + b"\0\0"
    s = pgpsig.parse(v6)
    assert (s["issuer"], s["created"].isoformat(), s["algorithm"], s["params"]) == \
        (fp6[:8].hex().upper(), "2026-01-01T00:00:00+00:00", "ML-DSA", "65+Ed25519")


def test_link_by_v6_key_id_and_apache_keys(tmp_path):
    from qready.models import Finding
    fp6 = bytes(range(32)).hex().upper()  # its first and last 64 bits differ
    key = Finding(rule_id="qr.pgp.public-key", module="pki", algorithm="ML-DSA", primitive="signature",
                  quantum_status="resistant", params="65+Ed25519", path="k.asc", line=None, confidence="high",
                  fix_hint="", file_sha384="x", key_id="sha256:" + "0" * 64,
                  snippet=f"OpenPGP primary key: v6 ML-DSA; created 2026-01-01; fingerprint {fp6}")
    sig = Finding(rule_id="qr.sign.openpgp", module="pki", algorithm="ML-DSA", primitive="signature",
                  quantum_status="resistant", params="65+Ed25519", path="s.sig", line=None, confidence="high",
                  fix_hint="", file_sha384="y", snippet=f"OpenPGP signature: v6 ML-DSA; issuer key ID {fp6[:16]}")
    pki.link_signatures([key, sig])
    assert sig.key_id == key.key_id and sig.snippet.endswith("signer key found in this scan (k.asc)")
    # Apache's KEYS file holds a project's release keys
    shutil.copy(FIX / "albion-signers.asc", tmp_path / "KEYS")
    shutil.copy(FIX / "notes-rsa.txt.sig", tmp_path / "release.tar.gz.sig")
    shutil.copy(FIX / "albion-signers.asc", tmp_path / "RPM-GPG-KEY-albion")
    found = pki.scan(tmp_path)
    assert sum(f.rule_id == "qr.pgp.public-key" and f.path == "KEYS" for f in found) == 5
    assert sum(f.rule_id == "qr.pgp.public-key" and f.path == "RPM-GPG-KEY-albion" for f in found) == 5
    assert next(f for f in found if f.rule_id == "qr.sign.openpgp").label == "RSA-3072"
    bad = bytearray((FIX / "albion-agent-rsa3072.rpm").read_bytes())
    bad[96:100] = b"\0\0\0\0"
    assert pgpsig.rpm(bytes(bad)) == []
