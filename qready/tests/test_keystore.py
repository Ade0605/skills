"""Java keystores and PKCS#12 files (scanners/keystore.py), and certificate keys named by OID (pki.py).

The fixture stores were made with OpenJDK 25's keytool and hold certificates only (and, in trust.jceks,
two secret entries keytool -importpass made from public dummy strings): what keytool lists for them is in
tests/fixtures/keystore/reference.json. Stores with private keys are built here at test time, from keys
made here; no private key is committed.
"""

from __future__ import annotations

import datetime
import json
import os
import struct
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa, x448
from cryptography.hazmat.primitives.serialization import pkcs12
from cryptography.x509.oid import NameOID

from qready import cbom, key_inventory, plan
from qready.models import Finding
from qready.scanners import binary, der, keyid, keystore, pki

FIX = Path(__file__).parent / "fixtures" / "keystore"
REF = json.loads((FIX / "reference.json").read_text())
# keytool -list -v's names for the key algorithms, as Q-Ready labels them
KEYTOOL = {"3072-bit RSA key": "RSA-3072", "384-bit EC (secp384r1) key": "ECDSA-secp384r1", "Ed25519 key": "Ed25519",
           "ML-DSA-65 key": "ML-DSA-65", "ML-KEM-768 key": "ML-KEM-768"}


def _cert(key, cn: str, signer=None, issuer: str | None = None) -> x509.Certificate:
    signer = signer or key
    return (x509.CertificateBuilder()
            .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)]))
            .issuer_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, issuer or cn)]))
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(datetime.datetime(2026, 1, 1)).not_valid_after(datetime.datetime(2030, 6, 30))
            .sign(signer, hashes.SHA256()))


def _scan(name: str, raw: bytes) -> list[Finding]:
    return keystore.scan_file(name, raw, False, "x")


def test_fixture_stores_match_keytool():
    for name, entries in REF["stores"].items():
        raw = (FIX / name).read_bytes()
        assert keystore.recognised(raw) and keystore.is_candidate(FIX / name)
        found = _scan(name, raw)
        certs = [f for f in found if f.rule_id == "qr.pki.certificate"]
        ref_ids = sorted(keyid.of(x509.load_pem_x509_certificate(p.encode()).public_key())
                         for e in entries for p in e["certificates"])
        ref_labels = sorted(KEYTOOL[e["key_algorithm"]] for e in entries if e["key_algorithm"])
        if name == "trust-encrypted.p12":  # keytool's default: certificates encrypted with the store password
            assert certs == [] and [f.rule_id for f in found] == ["qr.pki.keystore-locked"]
            continue
        assert sorted(f.key_id for f in certs) == ref_ids, name
        assert sorted(f.label for f in certs) == ref_labels, name
        assert all(f.quantum_status == ("resistant" if f.label.startswith("ML-") else "broken") for f in certs)
        # aliases (friendly names) are shown; none hold an "@"
        assert sorted(f.snippet.split("(", 1)[1].split(")")[0] for f in certs) == \
            sorted(e["alias"] for e in entries if e["certificates"])


def test_jceks_secret_entries_are_skipped_to_the_last_byte():
    raw = (FIX / "trust.jceks").read_bytes()
    store = keystore._java_store(raw)
    assert store["complete"] and store["secret"] == 2 and len(store["entries"]) == 5
    # the reader ends exactly where the 20-byte integrity digest starts
    r = keystore._Java(raw, 8)
    for _ in range(r.i4()):
        tag, _alias = r.i4(), r.utf()
        r.take(8)
        if tag == 2:
            r.utf()
            r.take(r.i4())
        else:
            r.header()
            r.handles = []
            r.content()
    assert r.p == len(raw) - 20
    # a damaged secret entry: what came before it is still reported, and the rest is marked unread
    order = [a for _, a in sorted((raw.index(a.encode()), a) for a in ("albion-ed", "albion-rsa", "albion-ec",
                                                                         "dummy-password", "albion-mlkem"))]
    assert order.index("dummy-password") == 3
    cut = raw.index(b"\xac\xed\x00\x05")
    broken = raw[:cut] + b"\x00\x00\x00\x00" + raw[cut + 4:]
    found = _scan("t.jceks", broken)
    assert len([f for f in found if f.rule_id == "qr.pki.certificate"]) == 3
    assert [f.rule_id for f in found][-1] == "qr.pki.keystore-locked"


def _jks(entries: list[tuple], magic: int = keystore.JKS_MAGIC, version: int = 2) -> bytes:
    """A JKS file as OpenJDK's JavaKeyStore.engineStore writes it (digest not computed: it is not read)."""
    def utf(s: str) -> bytes:
        b = s.encode()
        return struct.pack(">H", len(b)) + b
    out = struct.pack(">III", magic, version, len(entries))
    for kind, alias, chain in entries:
        der_certs = [c.public_bytes(serialization.Encoding.DER) for c in chain]
        out += struct.pack(">I", 1 if kind == "private" else 2) + utf(alias) + struct.pack(">q", 1767225600000)
        if kind == "private":
            protected = os.urandom(300)  # stands in for the encrypted key; never read
            out += struct.pack(">I", len(protected)) + protected + struct.pack(">I", len(der_certs))
        for d in der_certs:  # version 1 has no certificate type before each certificate
            out += (utf("X.509") if version == 2 else b"") + struct.pack(">I", len(d)) + d
    return out + os.urandom(20)


def test_jks_private_key_entries_take_their_certificates_key():
    ca_key = ec.generate_private_key(ec.SECP384R1())
    ca = _cert(ca_key, "Albion CA")
    leaf_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    leaf = _cert(leaf_key, "app.albion.example", ca_key, "Albion CA")
    other_key = ec.generate_private_key(ec.SECP256R1())
    other = _cert(other_key, "ops")
    raw = _jks([("private", "tomcat", [leaf, ca]), ("trusted", "albion-ca", [ca]),
                ("private", "ops@albion.example", [other])])
    found = _scan("server.jks", raw)
    got = [(f.rule_id, f.label, f.key_id, f.snippet.split(";")[0].split(":")[0]) for f in found]
    assert got == [
        ("qr.pki.keystore-key", "RSA-2048", keyid.of(leaf_key.public_key()),
         "private key (encrypted with its key password) in JKS entry 1 (tomcat)"),
        ("qr.pki.certificate", "RSA-2048", keyid.of(leaf_key.public_key()), "certificate in JKS entry 1 (tomcat)"),
        ("qr.pki.certificate", "ECDSA-secp384r1", keyid.of(ca_key.public_key()), "certificate in JKS entry 1 (tomcat)"),
        ("qr.pki.keystore-key", "ECDSA-secp256r1", keyid.of(other_key.public_key()),
         "private key (encrypted with its key password) in JKS entry 3"),
        ("qr.pki.certificate", "ECDSA-secp256r1", keyid.of(other_key.public_key()), "certificate in JKS entry 3"),
    ]  # the CA, also a trusted entry, once; an alias with "@" is not shown
    assert "@" not in json.dumps([f.__dict__ for f in found], default=str)
    # the same layout under the JCEKS magic reads the same
    assert len(_scan("s.jceks", _jks([("trusted", "a", [ca])], keystore.JCEKS_MAGIC))) == 1
    # version 1 (OpenJDK still reads it): the same entries
    v1 = _scan("old.jks", _jks([("private", "tomcat", [leaf, ca]), ("trusted", "albion-ca", [ca])], version=1))
    assert [(f.rule_id, f.key_id) for f in v1] == [(f.rule_id, f.key_id) for f in found[:3]]
    # an alias with a colon: the colon is dropped, so the subject is still read after "name: "
    from qready import cert_horizon  # noqa: F401  (reads subjects with split(": ", 1))
    odd = _scan("odd.jks", _jks([("trusted", "ca: root", [ca])]))
    assert odd[0].snippet.startswith("certificate in JKS entry 1 (ca root): CN=Albion CA;")
    assert odd[0].snippet.split(": ", 1)[-1].split("; ")[0] == "CN=Albion CA"
    # damaged files: nothing, and no error
    for bad in (raw[:50], raw[:8] + b"\x7f\xff\xff\xff" + raw[12:], b"\xfe\xed\xfe\xed\x00\x00\x00\x09"):
        assert _scan("bad.jks", bad) == []


def _ber(data: bytes, t: der.TLV) -> bytes:
    """Re-encode DER as BER: indefinite lengths, OCTET STRINGs in 40-byte parts; certificates stay DER."""
    def length(n: int) -> bytes:
        return bytes([n]) if n < 128 else bytes([0x80 | ((n.bit_length() + 7) // 8)]) + n.to_bytes((n.bit_length() + 7) // 8, "big")
    if t.constructed:
        return bytes([t.tag]) + b"\x80" + b"".join(_ber(data, c) for c in der.children(data, t)) + b"\x00\x00"
    body = data[t.body:t.body_end]
    if t.tag == der.OCTET_STRING and len(body) > 50:
        inner = body
        try:
            x509.load_der_x509_certificate(inner)
        except ValueError:
            try:
                it = der.read(inner)
                if it.end == len(inner) and it.constructed:
                    inner = _ber(inner, it)
            except ValueError:
                pass
        return b"\x24\x80" + b"".join(b"\x04" + length(len(inner[i:i + 40])) + inner[i:i + 40]
                                      for i in range(0, len(inner), 40)) + b"\x00\x00"
    return data[t.start:t.end]


def test_pkcs12_clear_encrypted_and_ber():
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    ca_key = ec.generate_private_key(ec.SECP256R1())
    ca = _cert(ca_key, "Albion CA")
    leaf = _cert(key, "leaf", ca_key, "Albion CA")
    clear = pkcs12.serialize_key_and_certificates(b"leaf", key, leaf, [ca], serialization.NoEncryption())
    locked = pkcs12.serialize_key_and_certificates(b"leaf", key, leaf, [ca], serialization.BestAvailableEncryption(b"pw"))
    for name, raw in (("clear.p12", clear), ("clear-ber.pfx", _ber(clear, der.read(clear)))):
        assert raw[1] == 0x80 or name == "clear.p12"
        found = sorted(_scan(name, raw), key=lambda f: f.rule_id)
        assert [(f.rule_id, f.label, f.key_id) for f in found] == [
            ("qr.pki.certificate", "RSA-3072", keyid.of(key.public_key())),
            ("qr.pki.certificate", "ECDSA-secp256r1", keyid.of(ca_key.public_key())),
            ("qr.pki.private-key", "RSA-3072", keyid.of(key.public_key())),
        ], name
        assert "NOT encrypted" in found[2].snippet and found[2].fix_hint == keystore.FIX_PLAIN_KEY
    found = _scan("locked.p12", locked)
    assert [(f.rule_id, f.label) for f in found] == [("qr.pki.keystore-key", "unknown"),
                                                     ("qr.pki.keystore-locked", "encrypted PKCS#12 content")]
    assert keystore.recognised(locked) and not keystore.recognised(b"\x30\x03\x02\x01\x03")
    assert _scan("junk.p12", os.urandom(500)) == [] and _scan("cut.p12", clear[: len(clear) // 2]) == []


def test_keystores_are_not_read_again_as_firmware(tmp_path):
    for name in REF["stores"]:
        (tmp_path / name.replace(".", "-") ).write_bytes((FIX / name).read_bytes())  # no suffix: by content
    assert all(keystore.is_candidate(p) for p in tmp_path.iterdir())
    assert [f for f in binary.scan(tmp_path)] == []
    assert len([f for f in pki.scan(tmp_path) if f.rule_id == "qr.pki.certificate"]) == 13


def test_certificate_keys_named_by_oid():
    # X448 was labelled X25519
    assert pki._describe_key(x448.X448PrivateKey.generate().public_key()) == ("X448", "key-agree", None)
    # an SLH-DSA key, which the cryptography library cannot load: named from its OID (NIST CSOR), key_id from SPKI
    base_key = ec.generate_private_key(ec.SECP256R1())
    base = _cert(base_key, "slh").public_bytes(serialization.Encoding.DER)

    def tlv(tag: int, body: bytes) -> bytes:
        n = len(body)
        return bytes([tag]) + (bytes([n]) if n < 128 else (b"\x81" + bytes([n]) if n < 256 else b"\x82" + n.to_bytes(2, "big"))) + body
    cert = der.read(base)
    tbs, sigalg, sig = der.children(base, cert)
    f = der.children(base, tbs)
    spki = tlv(0x30, tlv(0x30, bytes.fromhex("060960864801650304031a")) + tlv(0x03, b"\x00" + bytes(range(64))))
    body = b"".join(base[x.start:x.end] for x in f[:6]) + spki + b"".join(base[x.start:x.end] for x in f[7:])
    made = x509.load_der_x509_certificate(tlv(0x30, tlv(0x30, body) + base[sigalg.start:sigalg.end] + base[sig.start:sig.end]))
    import hashlib
    assert pki.describe_certificate(made) == ("SLH-DSA", "signature", "SHAKE-128s", "sha256:" + hashlib.sha256(spki).hexdigest())
    assert pki._status("SLH-DSA") == "resistant"
    # for keys the library loads, the SPKI bytes give the same key_id as the library
    assert pki.describe_certificate(_cert(base_key, "x"))[3] == keyid.of(base_key.public_key())
    # OIDs, against X.690 examples and the NIST arcs
    for hexed, dotted in (("06096086480165030404 02".replace(" ", ""), "2.16.840.1.101.3.4.4.2"),
                          ("0603883703", "2.999.3"), ("06062a864886f70d", "1.2.840.113549")):
        d = bytes.fromhex(hexed)
        assert der.oid(d, der.read(d)) == dotted


def test_plan_inventory_and_cbom_treat_keystore_keys_as_kept_not_exposed():
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    raw = _jks([("private", "tomcat", [_cert(key, "a")])])
    found = _scan("server.jks", raw)
    locked = _scan("l.p12", (FIX / "trust-encrypted.p12").read_bytes())
    assert {plan.workstream(f) for f in found} == {"trust-anchor"}
    assert [plan.workstream(f) for f in locked] == ["investigate"]
    inv = key_inventory.build([({"id": "a", "asset": "A"}, found)])
    assert inv["totals"]["keys"] == 1 and inv["totals"]["private_exposed"] == 0
    assert sorted(inv["keys"][0]["formats"]) == ["X.509 certificate", "private key in a keystore"]
    bom = cbom.build(found + locked, "A")
    kinds = sorted(c["cryptoProperties"]["relatedCryptoMaterialProperties"]["type"] for c in bom["components"]
                   if c.get("cryptoProperties", {}).get("assetType") == "related-crypto-material")
    assert kinds == ["private-key", "public-key"]
    assert [c["type"] for c in bom["components"] if c["name"] == "encrypted PKCS#12 content"] == ["file"]
    cert = [c for c in bom["components"] if c.get("cryptoProperties", {}).get("assetType") == "certificate"][0]
    assert "certificateExtension" not in cert["cryptoProperties"]["certificateProperties"]
