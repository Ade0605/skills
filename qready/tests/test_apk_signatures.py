"""Android APK signatures (scanners/codesign.py): v1 (JAR), APK Signature Schemes v2, v3 and v4.

The fixtures were signed with apksigner (Ubuntu's 31.0.2-1ubuntu1) with keys made for them and deleted
afterwards; the APK holds a placeholder manifest and dex file. What apksigner reports for each, for Android
API levels 21-23 (v1), 24-27 (v2) and 28 on (v3 and v4), is in reference.json. aosp-testkey.x509.pem is
AOSP's public test certificate (build/target/product/security/testkey.x509.pem), identical in the
aosp-mirror/platform_build repository and in Ubuntu's android-platform-build 10.0.0+r36 source.
"""

from __future__ import annotations

import json
import struct
import zipfile
from pathlib import Path

from cryptography import x509

from qready import cbom, cert_horizon, key_inventory, plan
from qready.scanners import binary, codesign, keyid

FIX = Path(__file__).parent / "fixtures" / "apk"
REF = json.loads((FIX / "reference.json").read_text())["files"]
V2, V3, V4 = "APK Signature Scheme v2", "APK Signature Scheme v3", "APK Signature Scheme v4"


def _kid(cert) -> str:
    return keyid.of(cert.public_key()).split(":", 1)[1]


def test_schemes_and_signers_match_apksigner():
    for name, ref in REF.items():
        data = (FIX / name).read_bytes()
        schemes = {scheme: [_kid(s["signer"]) for s in sigs] for scheme, sigs in codesign.apk(data)}
        want = {}
        if 2 in ref["api_24_27"]["schemes"]:
            want[V2] = ref["api_24_27"]["signer_key_sha256"]
        if 3 in ref["api_28_on"]["schemes"]:
            want[V3] = ref["api_28_on"]["signer_key_sha256"]
        assert schemes == want, name
        with zipfile.ZipFile(FIX / name) as z:
            v1 = codesign.jar({i.filename: z.read(i) for i in z.infolist() if not i.is_dir()})
        assert [_kid(s["signer"]) for _, ss in v1 for s in ss] == ref["api_21_23"]["signer_key_sha256"], name
        v4 = codesign.apk_v4((FIX / (name + ".idsig")).read_bytes())
        assert 4 in ref["api_28_on"]["schemes"]
        assert [_kid(s["signer"]) for s in v4] == ref["api_28_on"]["signer_key_sha256"], name


def test_algorithms_sdk_range_and_rotation():
    got = {name: [(scheme, s["algorithms"], s["sdk"], s["rotation"]) for scheme, sigs in codesign.apk((FIX / name).read_bytes())
                  for s in sigs] for name in REF}
    # apksig's V2/V3SchemeSigner: RSA up to 3072 bits with SHA-256, larger with SHA-512; DSA and ECDSA with SHA-256
    assert got["rotated.apk"] == [(V2, ["RSASSA-PKCS1-v1_5 with SHA-256"], None, False),
                                  (V3, ["RSASSA-PKCS1-v1_5 with SHA-512"], (24, 0x7FFFFFFF), True)]
    assert got["dsa.apk"] == [(V2, ["DSA with SHA-256"], None, False), (V3, ["DSA with SHA-256"], (24, 0x7FFFFFFF), False)]
    assert got["ec-v2only.apk"] == [(V2, ["ECDSA with SHA-256"], None, False)]


def test_scan_reports_every_scheme(tmp_path):
    for p in FIX.iterdir():
        if p.suffix in (".apk", ".idsig"):
            (tmp_path / p.name).write_bytes(p.read_bytes())
    found = binary.scan(tmp_path)
    rows = sorted((f.path, f.rule_id, f.label, f.snippet.split(" signature ")[0]) for f in found)
    assert rows == [
        ("dsa.apk", "qr.sign.apk", "DSA-2048", "APK Signature Scheme v2"),
        ("dsa.apk", "qr.sign.apk", "DSA-2048", "APK Signature Scheme v3"),
        ("dsa.apk", "qr.sign.apk", "DSA-2048", "APK v1 JAR (META-INF/DSA.DSA)"),
        ("dsa.apk.idsig", "qr.sign.apk", "DSA-2048", "APK Signature Scheme v4"),
        ("ec-v2only.apk", "qr.sign.apk", "ECDSA-secp256r1", "APK Signature Scheme v2"),
        ("ec-v2only.apk.idsig", "qr.sign.apk", "ECDSA-secp256r1", "APK Signature Scheme v4"),
        ("expired.apk", "qr.sign.apk", "RSA-2048", "APK Signature Scheme v2"),
        ("expired.apk", "qr.sign.apk", "RSA-2048", "APK Signature Scheme v3"),
        ("expired.apk", "qr.sign.apk", "RSA-2048", "APK v1 JAR (META-INF/OLD.RSA)"),
        ("expired.apk.idsig", "qr.sign.apk", "RSA-2048", "APK Signature Scheme v4"),
        ("rotated.apk", "qr.sign.apk", "RSA-3072", "APK Signature Scheme v2"),
        ("rotated.apk", "qr.sign.apk", "RSA-3072", "APK v1 JAR (META-INF/RSA.RSA)"),
        ("rotated.apk", "qr.sign.apk", "RSA-4096", "APK Signature Scheme v3"),
        ("rotated.apk.idsig", "qr.sign.apk", "RSA-4096", "APK Signature Scheme v4"),
        ("rsa-v1v2v3.apk", "qr.sign.apk", "RSA-3072", "APK Signature Scheme v2"),
        ("rsa-v1v2v3.apk", "qr.sign.apk", "RSA-3072", "APK Signature Scheme v3"),
        ("rsa-v1v2v3.apk", "qr.sign.apk", "RSA-3072", "APK v1 JAR (META-INF/RSA.RSA)"),
        ("rsa-v1v2v3.apk.idsig", "qr.sign.apk", "RSA-3072", "APK Signature Scheme v4"),
    ]
    v3 = next(f for f in found if f.path == "rotated.apk" and "v3" in f.snippet)
    assert v3.snippet == ("APK Signature Scheme v3 signature 1 by CN=Albion Android rsa2 (fictional); signed with "
                          "RSASSA-PKCS1-v1_5 with SHA-512; declared for Android API level 24 and later; carries a proof of key "
                          "rotation; signer certificate expires 2029-09-25")
    # APK signatures carry no timestamp and apksigner accepts an expired signer: no timestamp claim is made
    assert all("timestamp" not in f.snippet for f in found)
    assert REF["expired.apk"]["api_28_on"]["verifies"]
    # a JAR that is not an APK keeps the JAR wording
    jar = Path(__file__).parent / "fixtures" / "codesign" / "rsa.jar"
    (tmp_path / "lib.jar").write_bytes(jar.read_bytes())
    assert {f.rule_id for f in binary.scan(tmp_path) if f.path == "lib.jar"} == {"qr.sign.jar"}


def test_aosp_test_key_is_flagged():
    cert = x509.load_pem_x509_certificate((FIX / "aosp-testkey.x509.pem").read_bytes())
    assert keyid.of(cert.public_key()) in codesign.AOSP_TEST_KEYS
    sig = {"signer": cert, "digest": "SHA-256", "algorithms": ["RSASSA-PKCS1-v1_5 with SHA-256"], "sdk": None,
           "timestamp": None, "nested": False, "rotation": False}
    found = codesign.findings("app.apk", V2, [sig], "x", True, False)
    assert [(f.rule_id, f.label, f.snippet) for f in found][1] == \
        ("qr.sign.apk-test-key", "RSA-2048", "APK Signature Scheme v2 signature 1 uses the AOSP testkey key")
    assert [f.rule_id for f in codesign.findings("lib.jar", "JAR (META-INF/X.RSA)", [sig], "x", True, False)] == ["qr.sign.jar"]


def test_signing_block_edge_cases():
    data = (FIX / "rsa-v1v2v3.apk").read_bytes()
    assert set(codesign.apk_signing_block(data)) >= {0x7109871A, 0xF05368C0}
    # the magic is checked, and the sizes in the header and the footer must agree
    at = data.index(codesign.APK_MAGIC)
    assert codesign.apk_signing_block(data[:at] + b"APK Sig Block 43" + data[at + 16:]) is None
    size = struct.unpack_from("<Q", data, at - 8)[0]
    bad = bytearray(data)
    start = at + 16 - (size + 8)  # the block's first byte: its header size field
    assert struct.unpack_from("<Q", data, start)[0] == size
    struct.pack_into("<Q", bad, start, size + 1)  # the header disagrees with the footer
    assert codesign.apk_signing_block(bytes(bad)) is None
    # a plain ZIP file has no signing block
    plain = (Path(__file__).parent / "fixtures" / "codesign" / "rsa.jar").read_bytes()
    assert codesign.apk_signing_block(plain) is None and codesign.apk(plain) == []
    # a v4 file with a second SigningInfo in a SigningInfoBlock (as apksig writes for v3.1 rotation)
    v4 = (FIX / "rsa-v1v2v3.apk.idsig").read_bytes()
    other = (FIX / "rotated.apk.idsig").read_bytes()

    def signing(buf):
        n = struct.unpack_from("<I", buf, 4)[0]
        m = struct.unpack_from("<I", buf, 8 + n)[0]
        return buf[4:8 + n], buf[12 + n:12 + n + m], buf[12 + n + m:]
    hashing, info, tree = signing(v4)
    info2 = signing(other)[1]
    joined = info + struct.pack("<I", 0x1B93AD61) + struct.pack("<I", len(info2)) + info2
    both = v4[:4] + hashing + struct.pack("<I", len(joined)) + joined + tree
    assert [s["signer"].subject.rfc4514_string() for s in codesign.apk_v4(both)] == \
        ["CN=Albion Android rsa (fictional)", "CN=Albion Android rsa2 (fictional)"]
    assert codesign.apk_v4(b"\x03\x00\x00\x00" + v4[4:]) == []  # only version 2 is read


def test_plan_inventory_cbom_and_horizon():
    found = codesign.findings("app.apk", V3, [s for _, ss in codesign.apk((FIX / "rsa-v1v2v3.apk").read_bytes())
                                             for s in ss], "x", True, False)
    assert {plan.workstream(f) for f in found} == {"trust-anchor"}
    inv = key_inventory.build([({"id": "a", "asset": "A"}, found)])
    assert [k["formats"] for k in inv["keys"]] == [["APK signature"]]
    bom = cbom.build(found, "A")
    keys = [c for c in bom["components"] if c.get("cryptoProperties", {}).get("assetType") == "related-crypto-material"]
    assert [k["cryptoProperties"]["relatedCryptoMaterialProperties"]["format"] for k in keys] == ["APK signature"]
    # Android does not limit an APK signature by its certificate's dates, so APK signers are not on the horizon
    import datetime
    from qready import deadlines
    out = cert_horizon.build(deadlines.SOURCES[0]["id"], [({"id": "s", "asset": "A"}, found)], datetime.date(2026, 12, 30))
    assert out["certificates"] == []
