"""Build a synthetic firmware update package for the binary-scanning demo.

Everything here is invented: "Kestrel Avionics" and its RC-7 radio controller are fictional, and
the image holds no real vendor code. It is laid out the way small embedded updates often are:

    rc7-update-4.2.zip
      manifest.txt
      rc7-4.2.img                 a raw flash image:
        bootloader                  the update-verification public key (RSA-2048, DER) and the
                                    AES and SHA-256 tables it uses to check and decrypt updates
        uImage (gzip)               the application: an mbed TLS 2.28 build, with the P-256 tables,
                                    an ECDSA factory certificate and a device private key baked in
        SquashFS                    a data partition Q-Ready cannot open yet

Keys are generated each time the image is built and never saved anywhere else, so no private key
is ever committed. Usage: python build_image.py OUT_DIR
"""

from __future__ import annotations

import datetime as dt
import gzip
import io
import os
import struct
import sys
import tarfile
import zipfile
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import NameOID

AES_SBOX = bytes.fromhex(
    "637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0add4a2af9ca472c0"
    "b7fd9326363ff7cc34a5e5f171d8311504c723c31896059a071280e2eb27b275")
SHA256_K = struct.pack("<8I", 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
                       0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5)
P256_B = bytes.fromhex("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b")


def _pad(b: bytes, n: int = 4096) -> bytes:
    return b + b"\xff" * (-len(b) % n)


def _code(seed: int, n: int) -> bytes:
    """Filler that looks like machine code to an entropy check, not like random data."""
    out = bytearray()
    x = seed
    while len(out) < n:
        x = (x * 1103515245 + 12345) & 0x7fffffff
        out += bytes((0xe5, 0x9f, (x >> 8) & 0x3f, 0xe1, 0x00, 0x00, 0xa0, 0xe3))
    return bytes(out[:n])


def _cert(key: ec.EllipticCurvePrivateKey) -> bytes:
    name = x509.Name([x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Kestrel Avionics (fictional)"),
                      x509.NameAttribute(NameOID.COMMON_NAME, "RC-7 Factory Device CA")])
    start = dt.datetime(2024, 3, 1, tzinfo=dt.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(0x4B52433730).not_valid_before(start).not_valid_after(start + dt.timedelta(days=3650))
            .sign(key, hashes.SHA256()))
    return cert.public_bytes(serialization.Encoding.DER)


def build(out_dir: Path) -> Path:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    update_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    device_key = ec.generate_private_key(ec.SECP256R1())

    boot = (b"RC7-BOOT v1.9\x00" + _code(1, 6000)
            + update_key.public_key().public_bytes(serialization.Encoding.DER,
                                                   serialization.PublicFormat.SubjectPublicKeyInfo)
            + _code(2, 3000) + AES_SBOX + _code(3, 2000) + SHA256_K + b"\x00verify_update\x00")

    app = (b"RC7-APP 4.2\x00" + _code(4, 20000) + b"\x00mbed TLS 2.28.8\x00"
           + b"\x00mbedtls_ecdsa_sign\x00mbedtls_ecdh_calc_secret\x00mbedtls_rsa_pkcs1_sign\x00"
           + b"mbedtls_sha1_starts\x00" + _code(5, 9000) + P256_B + _code(6, 4000)
           + _cert(device_key) + _code(7, 3000)
           + device_key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL,
                                      serialization.NoEncryption()) + _code(8, 5000))
    body = gzip.compress(app, mtime=0)
    uimage = struct.pack(">IIIIIIIBBBB32s", 0x27051956, 0, 0, len(body), 0x80008000, 0x80008000, 0,
                         5, 2, 2, 1, b"RC-7 application 4.2") + body

    squash = b"hsqs" + os.urandom(64 * 1024)  # an encrypted-looking data partition

    image = _pad(boot) + _pad(uimage) + squash
    manifest = b"product=RC-7 radio controller\nversion=4.2\nvendor=Kestrel Avionics (fictional)\n"
    pkg = out_dir / "rc7-update-4.2.zip"
    with zipfile.ZipFile(pkg, "w", zipfile.ZIP_STORED) as z:
        z.writestr("manifest.txt", manifest)
        z.writestr("rc7-4.2.img", image)
    return pkg


def tarball(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as t:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            t.addfile(info, io.BytesIO(data))
    return buf.getvalue()


if __name__ == "__main__":
    print(build(Path(sys.argv[1] if len(sys.argv) > 1 else "firmware")))
