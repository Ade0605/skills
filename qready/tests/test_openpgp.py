"""OpenPGP keys, compared with what GnuPG and Sequoia themselves report for the same keys."""

from __future__ import annotations

import base64
import json
import struct
from pathlib import Path

import pytest

from qready import cbom, plan, timeline
from qready.scanners import openpgp, pki

FIX = Path(__file__).parent / "fixtures" / "openpgp"
REF = json.loads((FIX / "reference.json").read_text())
SEQUOIA = {"RSAEncryptSign": 1, "MLDSA65_Ed25519": 30, "MLDSA87_Ed448": 31, "SLHDSA128s": 32,
           "MLKEM768_X25519": 35, "MLKEM1024_X448": 36, "X25519": 25, "Ed25519": 27, "X448": 26, "Ed448": 28}


def keys_of(name):
    return [k for _, data in openpgp.blocks((FIX / name).read_bytes()) for k in openpgp.keys(data)]


@pytest.mark.parametrize("name", sorted(REF))
def test_keys_match_the_tools(name):
    ours, ref = keys_of(name), REF[name]["keys"]
    assert len(ours) == len(ref)
    for k, r in zip(ours, ref):
        assert k["fingerprint"] == r["fingerprint"]
        algo = r["algo"] if isinstance(r["algo"], int) else SEQUOIA[r["algo"]]
        assert k["algo"] == algo
        if k["algorithm"] in ("RSA", "DSA", "ElGamal"):  # Sequoia made its RSA keys with the RSA3k suite
            assert k["params"] == str(r.get("bits", 3072))
        if "caps" in r:  # gpg's capabilities: e = encrypt; s, c = sign, certify
            encrypts = "e" in r["caps"] and not any(c in r["caps"] for c in "sc")
            assert (openpgp._primitive(k) in ("pke", "key-agree", "kem")) == encrypts


def test_what_the_scan_reports(tmp_path):
    for name in ("gnupg-dsa-elgamal.asc", "gnupg-ed448-v5.asc", "sequoia-v6-mldsa65-mlkem768.asc",
                 "sequoia-v6-slhdsa128s.asc", "gnupg-keyring.gpg"):
        (tmp_path / name).write_bytes((FIX / name).read_bytes())
    got = {(f.path, f.label, f.primitive, f.quantum_status) for f in pki.scan(tmp_path)}
    assert {
        ("gnupg-dsa-elgamal.asc", "DSA-2048", "signature", "broken"),
        ("gnupg-dsa-elgamal.asc", "ElGamal-2048", "pke", "broken"),
        ("gnupg-ed448-v5.asc", "Ed448", "signature", "broken"), ("gnupg-ed448-v5.asc", "X448", "key-agree", "broken"),
        ("sequoia-v6-mldsa65-mlkem768.asc", "ML-DSA-65+Ed25519", "signature", "resistant"),
        ("sequoia-v6-mldsa65-mlkem768.asc", "ML-KEM-768+X25519", "kem", "resistant"),
        ("sequoia-v6-slhdsa128s.asc", "SLH-DSA-SHAKE-128s", "signature", "resistant"),
        ("gnupg-keyring.gpg", "ECDSA-secp256k1", "signature", "broken"),
    } <= got
    for f in pki.scan(tmp_path):
        assert "Tester" not in f.snippet and "example.invalid" not in f.snippet  # user IDs never copied
        assert f.rule_id == "qr.pgp.public-key"
    binary = [f for f in pki.scan(tmp_path) if f.path == "gnupg-keyring.gpg"]
    assert binary and all(f.line is None for f in binary)


def _first_key_packet(name):
    return next(b for t, b in openpgp.packets(openpgp.blocks((FIX / name).read_bytes())[0][1]) if t == 6)


def _packet(tag, body):  # new-format header with a four-octet length (RFC 9580 4.2.1)
    return bytes([0xC0 | tag, 255]) + struct.pack(">I", len(body)) + body


def _armor(data, kind="PRIVATE"):
    b64 = base64.b64encode(data).decode()
    lines = "\n".join(b64[i:i + 64] for i in range(0, len(b64), 64))
    return f"-----BEGIN PGP {kind} KEY BLOCK-----\nComment: test\n\n{lines}\n=AbCd\n-----END PGP {kind} KEY BLOCK-----\n"


def test_secret_keys_are_reported_without_their_secret(tmp_path):
    """A secret key packet is the public key followed by the S2K usage octet and the secret part
    (RFC 9580 5.5.3). The secret part here is filler: no real private key is in the repository."""
    pub = _first_key_packet("gnupg-p521.asc")
    plain = _packet(5, pub + b"\x00" + b"\x11" * 40)
    protected = _packet(5, pub + b"\xfe" + b"\x22" * 40)
    (tmp_path / "plain.asc").write_text(_armor(plain))
    (tmp_path / "protected.key").write_bytes(protected)
    got = {f.path: f for f in pki.scan(tmp_path)}
    assert {p: (f.rule_id, f.label) for p, f in got.items()} == {
        "plain.asc": ("qr.pgp.private-key", "ECDSA-secp521r1"), "protected.key": ("qr.pgp.private-key", "ECDSA-secp521r1")}
    assert "NOT passphrase-protected" in got["plain.asc"].snippet and got["plain.asc"].line == 1
    assert ", passphrase-protected" in got["protected.key"].snippet
    fpr = REF["gnupg-p521.asc"]["keys"][0]["fingerprint"]  # the secret key's fingerprint is its public key's
    assert fpr in got["plain.asc"].snippet
    assert plan.workstream(got["plain.asc"]) == "rotate-key"


def test_armor_details_and_junk(tmp_path):
    text = (FIX / "gnupg-ed25519.asc").read_text()
    (tmp_path / "crlf.asc").write_bytes(("Some notes first\n\n" + text).replace("\n", "\r\n").encode())
    (tmp_path / "release.pub").write_text(text)  # an OpenPGP key named *.pub
    (tmp_path / "bad.asc").write_text(text.replace("\n", "\n!", 3))  # not base64
    (tmp_path / "trustdb.gpg").write_bytes(b"\x01\x00\x00\x00" + b"\x00" * 36)  # not packets
    (tmp_path / "sig.asc").write_text("-----BEGIN PGP SIGNATURE-----\n\niQ==\n-----END PGP SIGNATURE-----\n")
    (tmp_path / "truncated.gpg").write_bytes((FIX / "gnupg-keyring.gpg").read_bytes()[:30])
    got = sorted((f.path, f.line, f.label) for f in pki.scan(tmp_path))
    assert got == [("crlf.asc", 3, "Ed25519"), ("crlf.asc", 3, "X25519"),
                   ("release.pub", 1, "Ed25519"), ("release.pub", 1, "X25519")]


def test_dsa_and_elgamal_are_finite_field_public_keys():
    assert timeline.family("DSA-2048") == "ffc" and timeline.family("ElGamal-2048") == "ffc"
    assert timeline.family("ML-DSA-65+Ed25519") is None and timeline.family("SLH-DSA-SHAKE-128s") is None
    assert timeline.family("ECDSA-secp256r1") == "ecc"
    # DSA left FIPS 186-5 for signing (Appendix E): IR 8547's 2030/2035 dates must not be given for it
    t = timeline.transition("DSA-2048", "2048")
    assert t["not_approved"] and t["deprecated_after"] is None and "FIPS 186-5" in t["text"]
    assert timeline.transition("ElGamal-2048", "2048")["not_approved"]
    assert timeline.transition("RSA-2048", "2048")["deprecated_after"] == timeline.DEPRECATED_AFTER


def test_openpgp_findings_make_a_valid_cbom(tmp_path):
    jsonschema = pytest.importorskip("jsonschema")
    referencing = pytest.importorskip("referencing")
    schemas = Path(__file__).parent / "fixtures" / "cyclonedx-1.6"
    reg = referencing.Registry()
    for name in ("spdx.schema.json", "jsf-0.82.schema.json"):
        reg = reg.with_resource(name, referencing.Resource.from_contents(json.loads((schemas / name).read_text())))
    v = jsonschema.Draft7Validator(json.loads((schemas / "bom-1.6.schema.json").read_text()), registry=reg)
    for name in REF:
        (tmp_path / name).write_bytes((FIX / name).read_bytes())
    found = pki.scan(tmp_path)
    assert len(found) == sum(len(r["keys"]) for r in REF.values())
    assert [f"{list(e.path)}: {e.message}" for e in v.iter_errors(cbom.build(found, "Asset"))] == []


def test_expiry_comes_from_the_newest_self_signature(tmp_path):
    """gpg --show-keys reports 2031-03-15 for this key (its expiry was changed after creation)."""
    raw = (FIX / "gnupg-expiry-changed.gpg").read_bytes()
    (k,) = openpgp.keys(raw)
    assert k["expires"] == "2031-03-15"
    pk = list(openpgp.packets(raw))
    key = next(b for t, b in pk if t == 6)
    sig = next(b for t, b in pk if t == 2 and b[1] == 0x13)
    sub = openpgp.subpackets(sig)
    made, life = struct.unpack(">I", sub[2])[0], struct.unpack(">I", sub[9])[0]

    def edited(new_made, new_life):  # the same signature with its creation time and expiry rewritten
        b = bytearray(sig)
        i = bytes(b).index(bytes([5, 2]) + sub[2])
        b[i + 2:i + 6] = struct.pack(">I", new_made)
        j = bytes(b).index(bytes([5, 9]) + sub[9])
        b[j + 2:j + 6] = struct.pack(">I", new_life)
        return bytes(b)

    older = edited(made - 86400, life - 10 * 86400)
    newer = edited(made + 86400, 0)  # the newest says: no expiry
    uid = next(b for t, b in pk if t == 13)
    for order in ((sig, older), (older, sig)):
        data = _packet(6, key) + _packet(13, uid) + b"".join(_packet(2, s) for s in order)
        assert openpgp.keys(data)[0]["expires"] == "2031-03-15"
    data = _packet(6, key) + _packet(13, uid) + _packet(2, newer) + _packet(2, sig)
    assert openpgp.keys(data)[0]["expires"] is None


def test_same_key_same_id_as_gnupgs_own_ssh_export():
    """gpg --export-ssh-key wrote these SSH forms of the fixture keys (RSA, DSA, P-521, Ed25519, and its
    own Ed448): the OpenPGP and SSH scanners must give each key one key_id."""
    from qready.scanners import sshkeys
    checked = 0
    for name, r in REF.items():
        for ref, k in zip(r["keys"], keys_of(name)):
            if "ssh_export" in ref:
                s = sshkeys.parse_line(ref["ssh_export"], "keys")
                assert k["key_id"] and k["key_id"] == sshkeys.key_id(s["keytype"], s["blob"]), (name, ref["fingerprint"])
                checked += 1
    assert checked >= 6
