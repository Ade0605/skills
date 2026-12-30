"""Code signatures (scanners/codesign.py): Authenticode and JAR signatures.

The fixtures were signed with osslsigncode 2.8 and OpenJDK 25's jarsigner, with keys made for them and
deleted afterwards: the .exe files are a minimal PE32+ image built for these tests (headers only, no
code), the JARs hold one compiled class. What the tools report for them is in reference.json.
"""

from __future__ import annotations

import datetime
import json
import zipfile
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import pkcs7
from cryptography.x509.oid import NameOID

from qready import cbom, key_inventory, plan
from qready.scanners import binary, codesign, keyid

FIX = Path(__file__).parent / "fixtures" / "codesign"
REF = json.loads((FIX / "reference.json").read_text())["files"]


def _tool_digest(name: str) -> str:  # osslsigncode prints SHA256, jarsigner SHA-256
    return name if "-" in name else name.replace("SHA", "SHA-")


def test_authenticode_matches_osslsigncode():
    for name, ref in REF.items():
        if not name.endswith(".exe"):
            continue
        data = (FIX / name).read_bytes()
        sigs = codesign.authenticode(data)
        got = [{"file_digest": s["content_digest"], "signature_digest": s["digest"],
                "signer_serial": format(s["signer"].serial_number, "X"),
                "signer_not_after": s["signer"].not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "signer_cn": s["signer"].subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value,
                "timestamped": s["timestamp"] is not None} for s in sigs]
        want = [{"file_digest": _tool_digest(r["file_digest"]), "signature_digest": _tool_digest(r["signature_digest"]),
                 "signer_serial": r["signer_serial"], "signer_not_after": r["signer_not_after"],
                 "signer_cn": r["signer_subject"].split("/CN=")[1], "timestamped": r["timestamped"]} for r in ref]
        assert got == want, name
    nested = codesign.authenticode((FIX / "dual-sha1-nested.exe").read_bytes())
    assert [s["nested"] for s in nested] == [False, True]
    ts = codesign.authenticode((FIX / "ec-sha384-timestamped.exe").read_bytes())[0]["timestamp"]
    assert ts[0] == "RFC 3161" and ts[1].subject.rfc4514_string() == "CN=Albion Timestamp Authority (fictional)"


def test_jar_signatures_match_jarsigner():
    for name, ref in REF.items():
        if not name.endswith(".jar"):
            continue
        with zipfile.ZipFile(FIX / name) as z:
            members = {i.filename: z.read(i) for i in z.infolist() if not i.is_dir()}
        blocks = codesign.jar(members)
        sigs = [s for _, ss in blocks for s in ss]
        assert sorted(s["signer"].subject.rfc4514_string() for s in sigs) == ref["signed_by"], name
        assert sorted({s["content_digest"] for s in sigs}) == ref["manifest_digest"], name
        assert any(s["timestamp"] for s in sigs) == ref["timestamped"]
    # Ed25519: the manifest digest (jarsigner's "Digest algorithm") is SHA-384; CMS fixes the signature's at SHA-512
    with zipfile.ZipFile(FIX / "ed25519.jar") as z:
        ed = codesign.jar({i.filename: z.read(i) for i in z.infolist()})
    assert [(n, s["content_digest"], s["digest"]) for n, ss in ed for s in ss] == [("META-INF/ED.EC", "SHA-384", "SHA-512")]


def test_scan_reports_signatures_once_and_flags_weak_digests(tmp_path):
    for p in FIX.iterdir():
        if p.suffix in (".exe", ".jar"):
            (tmp_path / p.name).write_bytes(p.read_bytes())
    found = binary.scan(tmp_path)
    rows = sorted((f.path, f.rule_id, f.label) for f in found)
    assert rows == [
        ("dual-sha1-nested.exe", "qr.sign.authenticode", "ECDSA-secp256r1"),
        ("dual-sha1-nested.exe", "qr.sign.authenticode", "RSA-3072"),
        ("dual-sha1-nested.exe", "qr.sign.weak-digest", "SHA-1"),
        ("ec-sha384-timestamped.exe", "qr.sign.authenticode", "ECDSA-secp256r1"),
        ("ed25519.jar", "qr.sign.jar", "Ed25519"),
        ("rsa-sha256.exe", "qr.sign.authenticode", "RSA-3072"),
        ("rsa.jar", "qr.sign.jar", "RSA-3072"),
        ("sha1-manifest.jar", "qr.sign.jar", "RSA-3072"),
        ("sha1-manifest.jar", "qr.sign.weak-digest", "SHA-1"),
        ("two-signers.jar", "qr.sign.jar", "ECDSA-secp384r1"),
        ("two-signers.jar", "qr.sign.jar", "RSA-3072"),
    ]  # no qr.bin.certificate or OID hits from inside the signatures
    by = {(f.path, f.label): f for f in found if f.rule_id.startswith("qr.sign.") and f.rule_id != "qr.sign.weak-digest"}
    ts = by[("ec-sha384-timestamped.exe", "ECDSA-secp256r1")]
    assert ts.snippet == ("Authenticode signature 1 by CN=Albion Code Signing EC (fictional); SHA-384 file digest, "
                          "SHA-384 signature digest; timestamped (RFC 3161; timestamp authority key ECDSA-secp384r1); "
                          "signer certificate expires 2029-12-29")
    assert ts.not_after == "2029-12-29T17:19:43Z" and ts.quantum_status == "broken"
    nested = by[("dual-sha1-nested.exe", "ECDSA-secp256r1")]
    assert "signature 2 (nested)" in nested.snippet and "not timestamped" in nested.snippet
    assert by[("sha1-manifest.jar", "RSA-3072")].snippet.split("; ")[1] == "SHA-1 manifest digest, SHA-384 signature digest"
    # the signer's key ID, from its certificate in the signature
    cert = codesign.authenticode((FIX / "rsa-sha256.exe").read_bytes())[0]["signer"]
    assert by[("rsa-sha256.exe", "RSA-3072")].key_id == keyid.of(cert.public_key())
    # without snippets, nothing of the signer is kept
    assert all(f.snippet is None for f in binary.scan(tmp_path, snippets=False))


def test_signatures_inside_containers_and_unsigned_files(tmp_path):
    exe = (FIX / "rsa-sha256.exe").read_bytes()
    with zipfile.ZipFile(tmp_path / "release.zip", "w") as z:
        z.writestr("bin/tool.exe", exe)
        z.writestr("lib/app.jar", (FIX / "rsa.jar").read_bytes())
    unsigned = bytearray(exe[:512])  # the image before it was signed: no certificate table
    unsigned[64 + 4 + 20 + 112 + 32: 64 + 4 + 20 + 112 + 40] = bytes(8)
    (tmp_path / "unsigned.exe").write_bytes(bytes(unsigned))
    found = binary.scan(tmp_path)
    assert sorted((f.path, f.rule_id) for f in found) == [
        ("release.zip!/bin/tool.exe", "qr.sign.authenticode"),
        ("release.zip!/lib/app.jar", "qr.sign.jar"),
    ]
    assert codesign.pe_signature_span(bytes(unsigned)) is None
    # damaged tables and blocks: no signature, and no error
    span = codesign.pe_signature_span(exe)
    assert codesign.authenticode(exe[:span[0]] + b"\xff" * span[1]) == []
    assert codesign.jar({"META-INF/X.SF": b"", "META-INF/X.RSA": b"\x30\x03\x02\x01\x00"}) == []
    assert codesign.jar({"META-INF/X.RSA": (FIX / "rsa-sha256.exe").read_bytes()}) == []  # no .SF: not a signature


def test_catalog_and_subject_key_identifier_signers():
    key = ec.generate_private_key(ec.SECP384R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Albion catalog signer (fictional)")])
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(42).not_valid_before(datetime.datetime(2026, 1, 1))
            .not_valid_after(datetime.datetime(2028, 1, 1))
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(key, hashes.SHA384()))
    builder = pkcs7.PKCS7SignatureBuilder().set_data(b"catalog body").add_signer(cert, key, hashes.SHA384())
    cms = builder.sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.Binary])
    sigs = codesign.catalog(cms)
    assert [(s["digest"], s["signer"].serial_number, s["timestamp"], s["content_digest"]) for s in sigs] == \
        [("SHA-384", 42, None, None)]


def test_plan_inventory_and_cbom():
    found = codesign.findings("t.exe", "Authenticode",
                              codesign.authenticode((FIX / "dual-sha1-nested.exe").read_bytes()), "x", True, False)
    assert {plan.workstream(f) for f in found} == {"trust-anchor"}
    inv = key_inventory.build([({"id": "a", "asset": "A"}, found)])
    assert inv["totals"]["keys"] == 2 and inv["totals"]["private_exposed"] == 0
    assert {tuple(k["formats"]) for k in inv["keys"]} == {("Authenticode signature",)}
    bom = cbom.build(found, "A")
    keys = [c for c in bom["components"] if c.get("cryptoProperties", {}).get("assetType") == "related-crypto-material"]
    assert sorted(k["cryptoProperties"]["relatedCryptoMaterialProperties"]["format"] for k in keys) == \
        ["Authenticode signature", "Authenticode signature"]


def _signer_info_sid(blob: bytes):
    from qready.scanners import der
    sd = der.children(blob, der.children(blob, der.children(blob, der.read(blob))[1])[0])
    return der.children(blob, der.children(blob, sd[-1])[0])[1]


def test_certificate_table_entries_and_signer_matching():
    import struct
    exe = (FIX / "rsa-sha256.exe").read_bytes()
    pos, size = codesign.pe_signature_span(exe)
    cms = codesign._cms_blobs_in_table(exe[pos:pos + size])
    assert len(cms) == 1
    # an X.509 entry (type 1) of 13 bytes, padded to 16, then the PKCS#7 entry: only the second is read
    table = struct.pack("<IHH", 13, 0x0200, 0x0001) + b"\x30\x03\x02\x01\x00" + bytes(3) + \
        struct.pack("<IHH", 8 + len(cms[0]), 0x0200, 0x0002) + cms[0]
    assert codesign._cms_blobs_in_table(table) == cms
    # a table that points into the PE header is not a signature
    bad = bytearray(exe)
    struct.pack_into("<II", bad, 64 + 168, 64 + 8, 16)
    assert codesign.pe_signature_span(bytes(bad)) is None
    # the signer is matched by issuer and serial number: a certificate with the same serial from another issuer is not it
    real = codesign.authenticode(exe)[0]["signer"]
    key = ec.generate_private_key(ec.SECP256R1())
    other = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Another issuer (fictional)")])
    decoy = (x509.CertificateBuilder().subject_name(other).issuer_name(other).public_key(key.public_key())
             .serial_number(real.serial_number).not_valid_before(datetime.datetime(2026, 1, 1))
             .not_valid_after(datetime.datetime(2027, 1, 1)).sign(key, hashes.SHA256()))
    assert codesign._signer_cert(cms[0], _signer_info_sid(cms[0]), [decoy, real]) is real
    assert codesign._signer_cert(cms[0], _signer_info_sid(cms[0]), [decoy]) is None


def test_jar_block_needs_its_signature_file_and_catalogs_are_read(tmp_path):
    with zipfile.ZipFile(FIX / "rsa.jar") as z:
        block = z.read("META-INF/RSA.RSA")
        sf = z.read("META-INF/RSA.SF")
    assert codesign.jar({"META-INF/RSA.RSA": block}) == []
    assert len(codesign.jar({"META-INF/RSA.RSA": block, "META-INF/RSA.SF": sf})) == 1
    assert codesign._sf_digest(b"Signature-Version: 1.0\r\nSHA-256-Digest-Manifest: x\r\n\r\nName: a\r\nSHA1-Digest: y\r\n") == "SHA-256"
    assert codesign._sf_digest(b"Signature-Version: 1.0\r\n\r\nName: a\r\nSHA1-Digest: y\r\n") == "SHA-1"
    # a Windows catalog file: its signature is reported, its certificates are not reported again
    key = ec.generate_private_key(ec.SECP384R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Albion catalog signer (fictional)")])
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(7).not_valid_before(datetime.datetime(2026, 1, 1))
            .not_valid_after(datetime.datetime(2028, 1, 1)).sign(key, hashes.SHA384()))
    (tmp_path / "driver.cat").write_bytes(pkcs7.PKCS7SignatureBuilder().set_data(b"catalog body")
                                          .add_signer(cert, key, hashes.SHA384())
                                          .sign(serialization.Encoding.DER, [pkcs7.PKCS7Options.Binary]))
    assert [(f.rule_id, f.label) for f in binary.scan(tmp_path)] == [("qr.sign.authenticode", "ECDSA-secp384r1")]


def test_signer_certificates_are_on_the_certificate_horizon():
    from qready import cert_horizon, deadlines
    found = codesign.findings("t.exe", "Authenticode",
                              codesign.authenticode((FIX / "dual-sha1-nested.exe").read_bytes()), "x", True, False)
    src = deadlines.SOURCES[0]["id"]
    out = cert_horizon.build(src, [({"id": "s", "asset": "A"}, found)], datetime.date(2026, 12, 30))
    assert sorted((c["algorithm"], c["not_after"], c["date_from"]) for c in out["certificates"]) == \
        [("ECDSA-secp256r1", "2029-12-29", "certificate"), ("RSA-3072", "2029-12-29", "certificate")]
    assert sorted(c["subject"] for c in out["certificates"]) == \
        ["CN=Albion Code Signing EC (fictional)", "CN=Albion Code Signing RSA (fictional)"]
