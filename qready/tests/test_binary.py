"""Binary and firmware scanning: constants, versions, symbols, keys, containers and evidence."""

from __future__ import annotations

import gzip
import importlib.util
import io
import json
import lzma
import os
import struct
import tarfile
import zipfile
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import NameOID

from qready import certify
from qready.cli import main
from qready.scanners import binary

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("build_image", ROOT / "examples" / "firmware" / "build_image.py")
build_image = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build_image)

# Published tables, typed in from the reference implementations, so they check the scanner's own
# derivation of the NTT roots rather than repeat it.
MLKEM_REF_ZETAS = (-1044, -758, -359, -1517, 1493, 1422, 287, 202, -171, 622)  # Kyber/ML-KEM ref, int16
MLDSA_REF_ZETAS = (0, 25847, -2608894, -518909, 237124, -777960, -876248, 466468, 1826347)  # Dilithium ref
FILLER = bytes(range(7, 250)) * 20  # not random: entropy below the "opaque" threshold


def _scan_bytes(tmp_path, name: str, data: bytes, **kw):
    folder = tmp_path / f"in-{name}"
    folder.mkdir()
    (folder / name).write_bytes(data)
    return binary.scan(folder, **kw)


def _rules(findings):
    return {f.rule_id for f in findings}


def test_constant_tables_found(tmp_path):
    blob = (FILLER + bytes.fromhex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0") + FILLER
            + struct.pack(">5I", 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b) + FILLER
            + bytes.fromhex("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b")[::-1] + FILLER)
    found = _scan_bytes(tmp_path, "fw.bin", blob)
    assert _rules(found) == {"qr.bin.aes-sbox", "qr.bin.sha256-k", "qr.bin.p256"}
    p256 = next(f for f in found if f.rule_id == "qr.bin.p256")
    assert (p256.module, p256.quantum_status, p256.params, p256.label) == ("binary", "broken", "P-256", "ECC-P-256")
    assert "Implemented in this binary" in p256.fix_hint


def test_post_quantum_ntt_tables_match_reference_implementations(tmp_path):
    kem = struct.pack("<10h", *MLKEM_REF_ZETAS)
    dsa = struct.pack("<9i", *MLDSA_REF_ZETAS)
    found = _scan_bytes(tmp_path, "pq.so", FILLER + kem + FILLER + dsa + FILLER)
    by = {f.rule_id: f for f in found}
    assert by["qr.bin.mlkem-ntt"].quantum_status == "resistant"
    assert by["qr.bin.mldsa-ntt"].algorithm == "ML-DSA"


def test_scattered_md5_needs_most_constants(tmp_path):
    some = b"".join(struct.pack("<I", k) for k in binary.MD5_T[:20])
    assert "qr.bin.md5" not in _rules(_scan_bytes(tmp_path, "a.bin", FILLER + some))
    all_of = b"".join(struct.pack("<I", k) + b"\x90\x90" for k in binary.MD5_T)
    assert "qr.bin.md5" in _rules(_scan_bytes(tmp_path, "b.bin", FILLER + all_of))


def test_library_versions(tmp_path):
    old = _scan_bytes(tmp_path, "old.so", FILLER + b"\x00OpenSSL 1.1.1w  11 Sep 2023\x00")
    new = _scan_bytes(tmp_path, "new.so", FILLER + b"\x00OpenSSL 3.5.1 1 Jul 2025\x00")
    o = next(f for f in old if f.rule_id == "qr.bin.lib-openssl")
    n = next(f for f in new if f.rule_id == "qr.bin.lib-openssl")
    assert (o.params, o.quantum_status, o.label) == ("1.1.1w", "broken", "OpenSSL 1.1.1w")
    assert (n.params, n.quantum_status) == ("3.5.1", "resistant")
    wolf = _scan_bytes(tmp_path, "w.so", FILLER + b"wolfSSL 5.7.2\x00")
    assert next(f for f in wolf if f.rule_id == "qr.bin.lib-wolfssl").quantum_status == "unknown"


def test_symbols_and_parameter_sets(tmp_path):
    blob = FILLER + b"\x00mbedtls_rsa_pkcs1_sign\x00OQS_KEM_ml_kem_768_keypair\x00OQS_KEM_ml_kem_1024_encaps\x00"
    by = {f.rule_id: f for f in _scan_bytes(tmp_path, "s.elf", blob)}
    assert by["qr.bin.sym-rsa"].quantum_status == "broken"
    assert by["qr.bin.sym-mlkem"].params == "768/1024"
    # a longer identifier that merely contains a name is not a match
    assert not _scan_bytes(tmp_path, "t.elf", FILLER + b"\x00my_RSA_signer_v2\x00")


def test_embedded_keys_and_certificates(tmp_path):
    ca = ec.generate_private_key(ec.SECP384R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Fictional Boot CA")])
    import datetime as dt
    now = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(ca.public_key())
            .serial_number(7).not_valid_before(now).not_valid_after(now + dt.timedelta(days=365))
            .sign(ca, hashes.SHA384()))
    upd = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    dev = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    dev_pem = dev.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                                serialization.NoEncryption())
    blob = (FILLER + cert.public_bytes(serialization.Encoding.DER) + FILLER
            + upd.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
            + FILLER + dev_pem + FILLER)
    found = _scan_bytes(tmp_path, "img.bin", blob)
    by = {f.rule_id: f for f in found}
    assert by["qr.bin.certificate"].params == "secp384r1" and "Fictional Boot CA" in by["qr.bin.certificate"].snippet
    assert (by["qr.bin.public-key"].algorithm, by["qr.bin.public-key"].params) == ("RSA", "3072")
    assert "secure boot" in by["qr.bin.public-key"].fix_hint
    priv = by["qr.bin.private-key"]
    assert (priv.algorithm, priv.params, priv.quantum_status) == ("RSA", "2048", "broken")
    assert "only the header is kept" in priv.snippet
    # the certificate's own key and the identifiers inside the key and certificate are not repeated
    assert sum(f.rule_id == "qr.bin.public-key" for f in found) == 1
    assert not {"qr.bin.oid-rsa", "qr.bin.oid-ec"} & _rules(found)
    body = dev_pem.split(b"\n")[1].decode()
    assert all(body not in json.dumps(f.to_dict()) for f in found)


def test_bare_pem_header_is_not_a_key(tmp_path):
    header = b"-----BEGIN RSA " + b"PRIVATE KEY-----"
    assert not _scan_bytes(tmp_path, "parser.so", FILLER + b"\x00" + header + b"\x00%s\x00" + FILLER)


def test_containers_are_opened(tmp_path):
    payload = FILLER + bytes.fromhex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0") + FILLER
    tar = build_image.tarball({"usr/lib/libcrypt.so": payload, "etc/motd": b"hello\n"})
    z = io.BytesIO()
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("rootfs.tar.xz", lzma.compress(tar))
    inv: list[dict] = []
    found = _scan_bytes(tmp_path, "update.pkg", z.getvalue(), inventory=inv)
    assert [f.path for f in found] == ["update.pkg!/rootfs.tar.xz!/(decompressed)!/usr/lib/libcrypt.so"]
    assert inv[0]["complete"] and inv[0]["unpacked"] == 4


def test_intel_hex_and_srec(tmp_path):
    data = FILLER[:64] + struct.pack(">5I", 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b)

    def ihex(rec_type, addr, payload):
        rec = bytes([len(payload)]) + addr.to_bytes(2, "big") + bytes([rec_type]) + payload
        return ":" + (rec + bytes([(-sum(rec)) & 0xff])).hex().upper()

    lines = [ihex(4, 0, b"\x08\x00")] + [ihex(0, i, data[i:i + 16]) for i in range(0, len(data), 16)] + [ihex(1, 0, b"")]
    found = _scan_bytes(tmp_path, "app.hex", "\n".join(lines).encode())
    assert [f.rule_id for f in found] == ["qr.bin.sha256-k"]

    def srec(addr, payload):
        rec = bytes([len(payload) + 5]) + addr.to_bytes(4, "big") + payload
        return "S3" + (rec + bytes([(~sum(rec)) & 0xff])).hex().upper()

    s = "\n".join(srec(0x8000000 + i, data[i:i + 16]) for i in range(0, len(data), 16))
    assert [f.rule_id for f in _scan_bytes(tmp_path, "app.s19", s.encode())] == ["qr.bin.sha256-k"]


def test_what_cannot_be_opened_is_reported(tmp_path):
    random_blob = os.urandom(64 * 1024)
    found = _scan_bytes(tmp_path, "secure.bin", random_blob)
    assert [f.rule_id for f in found] == ["qr.bin.unopened"]
    assert found[0].quantum_status == "unknown" and "encrypted" in found[0].snippet
    inv: list[dict] = []
    found = _scan_bytes(tmp_path, "flash.img", FILLER[:4096] + b"hsqs" + os.urandom(8192), inventory=inv)
    assert any("SquashFS" in (f.snippet or "") for f in found)
    assert not next(i for i in inv if i["path"] == "flash.img")["complete"]
    # small random files (a raw public key, a salt) are not flagged
    assert not _scan_bytes(tmp_path, "key.raw", os.urandom(1952))


def test_files_that_are_not_binaries_are_skipped(tmp_path):
    sbox = bytes.fromhex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0")
    folder = tmp_path / "repo"
    folder.mkdir()
    (folder / "logo.png").write_bytes(b"\x89PNG" + sbox)
    (folder / "notes.txt").write_text("AES S-box starts 63 7c 77 7b\n")
    (folder / "ls").write_bytes(b"\x7fELF" + FILLER)
    assert binary.scan(folder) == []


def test_firmware_example_end_to_end(tmp_path):
    fw = tmp_path / "fw"
    pkg = build_image.build(fw)
    key = str(tmp_path / "c.key")
    assert main(["scan", str(fw), "--asset", "RC-7", "--component-kind", "firmware", "--exposure", "external",
                 "--as-of", "2026-12-23", "--key", key, "--out", str(tmp_path / "scan")]) == 0
    assert main(["verify", str(tmp_path / "scan")]) == 0
    findings = [json.loads(x) for x in (tmp_path / "scan" / "findings.jsonl").read_text().splitlines()]
    rules = {f["rule_id"] for f in findings}
    assert {"qr.bin.public-key", "qr.bin.private-key", "qr.bin.certificate", "qr.bin.lib-mbedtls",
            "qr.bin.sym-ecdsa", "qr.bin.p256", "qr.bin.aes-sbox", "qr.bin.unopened"} <= rules
    assert any("!/@0x" in f["path"] for f in findings)  # found inside the gzip stream inside the raw image
    inv = json.loads((tmp_path / "scan" / "binaries.json").read_text())
    assert inv[0]["path"] == pkg.name and inv[0]["complete"] is False  # the SquashFS partition was not read
    manifest = json.loads((tmp_path / "scan" / "manifest.json").read_text())
    assert "binaries.json" in {f["path"] for f in manifest["files"]} and manifest["options"]["binaries"]
    assert "ECC" in {c["name"].split("-")[0] for c in json.loads((tmp_path / "scan" / "cbom.json").read_text())["components"]}

    assert main(["scan", str(fw), "--asset", "RC-7", "--no-binaries", "--as-of", "2026-12-23", "--key", key,
                 "--out", str(tmp_path / "nobin")]) == 0
    assert not (tmp_path / "nobin" / "binaries.json").exists()
    assert (tmp_path / "nobin" / "findings.jsonl").read_text() == ""

    # a review carries the signed inventory forward
    assert main(["review-sheet", str(tmp_path / "scan"), "--out", str(tmp_path / "s.csv")]) == 0
    assert main(["apply-review", str(tmp_path / "scan"), str(tmp_path / "s.csv"), "--out", str(tmp_path / "rev"),
                 "--key", key]) == 0
    assert (tmp_path / "rev" / "binaries.json").read_text() == (tmp_path / "scan" / "binaries.json").read_text()


def test_binary_component_evidence_must_cover_the_declared_image(tmp_path):
    fw = tmp_path / "fw"
    fw.mkdir()
    image = FILLER + bytes.fromhex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0") + FILLER
    (fw / "dsp.bin").write_bytes(image)
    (fw / "blob.bin").write_bytes(gzip.compress(b"x") + os.urandom(64 * 1024))
    assert main(["scan", str(fw), "--asset", "DSP", "--as-of", "2026-12-01", "--key", str(tmp_path / "c.key"),
                 "--out", str(tmp_path / "scan")]) == 0
    bundle = certify.Bundle(tmp_path / "scan", None)
    import hashlib
    good = hashlib.sha384(image).hexdigest()
    opaque = hashlib.sha384((fw / "blob.bin").read_bytes()).hexdigest()
    app = {"binary_components": [
        {"name": "DSP firmware", "evidence": "DSP", "sha384": good},
        {"name": "Old DSP", "evidence": "DSP", "sha384": "0" * 96},
        {"name": "Codec blob", "evidence": "DSP", "sha384": opaque},
        {"name": "Source-scanned lib", "evidence": "DSP"},
    ]}
    gaps = certify.binary_gaps(app, [bundle])
    assert gaps == ["Old DSP (evidence DSP did not scan an image with that SHA-384)",
                    "Codec blob (evidence DSP could not read all of the image)"]


def test_resample_includes_binaries_only_for_bundles_that_scanned_them(tmp_path):
    fw = tmp_path / "fw"
    fw.mkdir()
    (fw / "a.bin").write_bytes(FILLER + bytes.fromhex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0"))
    key = str(tmp_path / "c.key")
    assert main(["scan", str(fw), "--asset", "A", "--as-of", "2026-12-01", "--key", key,
                 "--out", str(tmp_path / "s1")]) == 0
    assert certify.resample(certify.Bundle(tmp_path / "s1", None), fw)["not_in_evidence"] == []
    assert main(["scan", str(fw), "--asset", "A", "--no-binaries", "--as-of", "2026-12-01", "--key", key,
                 "--out", str(tmp_path / "s2")]) == 0
    assert certify.resample(certify.Bundle(tmp_path / "s2", None), fw)["not_in_evidence"] == []
