"""Binary and firmware scanner: cryptography inside compiled code, libraries and firmware images.

Source scanning cannot see code a supplier ships only as a binary. This scanner reads the bytes:

- **Algorithm constants.** Tables an implementation cannot do without: the AES S-box, SHA-2 and
  Keccak round constants, elliptic-curve parameters, and the NTT roots of ML-KEM and ML-DSA. The
  NTT roots are computed here from their definitions (zeta = 17 mod 3329; zeta = 1753 mod 8380417)
  in each encoding common implementations use, not copied from one library. Constants survive
  stripping, so they find cryptography in firmware with no symbol table. MD5 and SHA-1 are often
  compiled as scattered instructions, not tables: they count when most of their constants appear.
- **Library versions** (OpenSSL, LibreSSL, BoringSSL, mbed TLS, wolfSSL, GnuTLS, liboqs, libgcrypt).
- **API names** left in symbol tables and strings (RSA_sign, mbedtls_ecdsa_sign, OQS_KEM_ml_kem_768,
  the X25519MLKEM768 TLS group, ...).
- **Algorithm identifiers** (DER-encoded OIDs).
- **Embedded keys and certificates.** PEM or DER certificates, public keys (often the key that
  verifies firmware updates or secure boot), and private keys. Of a private key only its header
  is kept, never the key.

It opens the containers firmware usually ships in: zip, tar, gzip, xz/LZMA, bzip2, U-Boot
uImage, cpio, Intel HEX and Motorola S-record, and compressed streams found inside a raw image.
What it cannot open (SquashFS, UBI, encrypted or unknown compression) is reported as a finding,
not passed over: cryptography inside it has not been checked.

One finding per rule per file, with the first offset and the number of matches. A constant table
shows the algorithm is implemented in that file, not that the product calls it.
"""

from __future__ import annotations

import bz2
import hashlib
import io
import lzma
import math
import re
import struct
import tarfile
import zipfile
import zlib
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization

from ..models import Finding
from ..rules import (
    FIX_AES_UNKNOWN,
    FIX_EC_KEYGEN,
    FIX_KEX,
    FIX_RSA_KEYGEN,
    FIX_SHA256,
    FIX_SIGN,
    FIX_TLS,
    FIX_WEAK_HASH,
    _pem,
)
from . import iter_files, keyid, looks_like_test, note_unreadable, rel_path, sha384_hex
from .pki import FIX_CERT, _describe_key, _status, describe_certificate
from . import codesign, keystore

MAX_BINARY_BYTES = 128 * 1024 * 1024
MAX_EXPANDED_BYTES = 512 * 1024 * 1024  # everything unpacked from one file, in total
MAX_DEPTH = 4
MAX_MEMBERS = 5000
MAX_CARVE_TRIES = 64  # compressed streams tried inside one raw image
OPAQUE_ENTROPY = 7.95  # bits per byte
OPAQUE_MIN_BYTES = 16 * 1024

FIRMWARE_EXTS = {".bin", ".img", ".fw", ".rom", ".elf", ".hex", ".ihex", ".srec", ".s19", ".s28", ".s37", ".mot",
                 ".so", ".dll", ".exe", ".sys", ".ko", ".o", ".a", ".lib", ".dylib", ".axf", ".out", ".uimage",
                 ".itb", ".dfu", ".cap", ".ubi", ".squashfs", ".cpio", ".zip", ".tar", ".tgz", ".gz", ".xz",
                 ".lzma", ".bz2", ".pkg", ".upd", ".apk", ".jar", ".war"}
SKIP_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".ico", ".webp", ".tif", ".tiff", ".svg", ".pdf",
             ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".odt", ".ods", ".odp", ".ttf", ".otf",
             ".woff", ".woff2", ".eot", ".mp3", ".mp4", ".wav", ".ogg", ".mov", ".avi", ".pyc", ".pyo",
             ".class", ".pem", ".crt", ".cer", ".der", ".cert", ".db", ".sqlite", ".npy", ".pkl", ".parquet"}

FIX_IMPLEMENTED = "Implemented in this binary. Find the product code that calls it and plan the migration: "
FIX_FW_KEY = ("A private key built into firmware is shared by every device that runs it: anyone who extracts "
              "it can impersonate them all. Remove it, give each device its own key (ideally in a secure "
              "element), and rotate.")
FIX_VERIFY_KEY = ("An embedded public key often verifies firmware updates or secure boot. If a quantum "
                  "attacker can forge signatures under it, they can install their own firmware. Plan a "
                  "post-quantum update-signing key (ML-DSA-65, or LMS/XMSS or SLH-DSA for long-lived roots) "
                  "and a way to roll it out to devices in the field.")
FIX_OPAQUE = ("Q-Ready could not open this: cryptography inside it has not been checked. Scan the unpacked or "
              "decrypted image (for example after unsquashfs or the vendor's extraction tool), or ask the "
              "supplier for its own Q-Ready evidence.")
FIX_LIB = "Find the product code that calls this library and plan the move to ML-KEM / ML-DSA."


# ---------------------------------------------------------------- constant tables

def _brv(i: int, bits: int) -> int:
    return int(f"{i:0{bits}b}"[::-1], 2)


def _ntt_encodings(q: int, zeta: int, n_bits: int, r_bits: int, widths: tuple[str, ...]) -> list[bytes]:
    """Roots 1..8 of the NTT, plain and in Montgomery form (centred and not), in little- and big-endian."""
    plain = [pow(zeta, _brv(i, n_bits), q) for i in range(1, 9)]
    mont = [(r << r_bits) % q for r in plain]
    centred = [m - q if m > q // 2 else m for m in mont]
    out = []
    for fmt in widths:  # upper case: unsigned, plain and Montgomery; lower case: signed, centred
        for vals in ((plain, mont) if fmt.isupper() else (centred,)):
            for endian in "<>":
                out.append(struct.pack(f"{endian}8{fmt}", *vals))
    return out


def _words(fmt: str, *vals: int) -> list[bytes]:
    return [struct.pack(f"{e}{len(vals)}{fmt}", *vals) for e in "<>"]


@dataclass(frozen=True)
class Const:
    rule_id: str
    algorithm: str
    primitive: str
    status: str
    fix: str
    patterns: tuple[bytes, ...]
    params: str | None = None


_P256_B = bytes.fromhex("5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b")
_P384_B = bytes.fromhex("b3312fa7e23ee7e4988e056be3f82d19181d9c6efe8141120314088f"
                        "5013875ac656398d8a2ed19d2a85c8edd3ec2aef")
_P521_B = bytes.fromhex("0051953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef1"
                        "09e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00")
_K256_P = bytes.fromhex("fffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f")
_ED25519_D = bytes.fromhex("52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3")

CONSTANTS: tuple[Const, ...] = (
    Const("qr.bin.aes-sbox", "AES", "block-cipher", "weakened", FIX_AES_UNKNOWN,
          (bytes.fromhex("637c777bf26b6fc53001672bfed7ab76ca82c97dfa5947f0"),
           bytes.fromhex("52096ad53036a538bf40a39e81f3d7fb7ce339829b2fff87"),
           *_words("I", 0xc66363a5, 0xf87c7c84, 0xee777799, 0xf67b7b8d))),
    Const("qr.bin.sha256-k", "SHA-256", "hash", "weakened", FIX_SHA256,
          tuple(_words("I", 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b))),
    Const("qr.bin.sha512-k", "SHA-512", "hash", "resistant", "No action: SHA-512 keeps adequate strength.",
          tuple(_words("Q", 0x428a2f98d728ae22, 0x7137449123ef65cd, 0xb5c0fbcfec4d3b2f))),
    Const("qr.bin.keccak-rc", "SHA-3", "hash", "resistant",
          "No action: SHA-3/SHAKE (Keccak) keeps adequate strength; ML-KEM and ML-DSA also use it.",
          tuple(_words("Q", 0x1, 0x8082, 0x800000000000808A, 0x8000000080008000, 0x808B))),
    Const("qr.bin.p256", "ECC", "signature", "broken", FIX_EC_KEYGEN, (_P256_B, _P256_B[::-1]), "P-256"),
    Const("qr.bin.p384", "ECC", "signature", "broken", FIX_EC_KEYGEN, (_P384_B, _P384_B[::-1]), "P-384"),
    Const("qr.bin.p521", "ECC", "signature", "broken", FIX_EC_KEYGEN, (_P521_B[1:], _P521_B[1:][::-1]), "P-521"),
    Const("qr.bin.secp256k1", "ECC", "signature", "broken", FIX_EC_KEYGEN, (_K256_P, _K256_P[::-1]), "secp256k1"),
    Const("qr.bin.ed25519", "Ed25519", "signature", "broken", FIX_SIGN, (_ED25519_D, _ED25519_D[::-1])),
    Const("qr.bin.curve25519", "X25519", "key-agree", "broken", FIX_KEX,
          (bytes.fromhex("ed" + "ff" * 30 + "7f"), bytes.fromhex("7f" + "ff" * 30 + "ed"))),
    Const("qr.bin.mlkem-ntt", "ML-KEM", "kem", "resistant", "No action: post-quantum key establishment.",
          tuple(_ntt_encodings(3329, 17, 7, 16, ("H", "h", "I", "i")))),
    Const("qr.bin.mldsa-ntt", "ML-DSA", "signature", "resistant", "No action: post-quantum signature.",
          tuple(_ntt_encodings(8380417, 1753, 8, 32, ("I", "i", "Q", "q")))),
)

# Compiled as instructions in many implementations: count how many distinct constants appear.
MD5_T = tuple(int(abs(math.sin(i + 1)) * 2 ** 32) & 0xffffffff for i in range(64))
SHA1_K = (0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6, 0xc3d2e1f0)
SCATTERED = (
    ("qr.bin.md5", "MD5", MD5_T, 48),
    ("qr.bin.sha1", "SHA-1", SHA1_K, 5),
)

# ---------------------------------------------------------------- library versions and API names

# name -> (regex with a version group, first version with ML-KEM and ML-DSA, or None if not checked)
LIBRARIES = (
    ("OpenSSL", re.compile(rb"OpenSSL (\d+\.\d+\.\d+[a-z]?)[ \x00]"), "3.5.0"),
    ("LibreSSL", re.compile(rb"LibreSSL (\d+\.\d+\.\d+)"), None),
    ("BoringSSL", re.compile(rb"BoringSSL()"), None),
    ("mbed TLS", re.compile(rb"[Mm]bed ?TLS (\d+\.\d+\.\d+)"), None),
    ("wolfSSL", re.compile(rb"wolfSSL[ _v]+(\d+\.\d+\.\d+)"), None),
    ("GnuTLS", re.compile(rb"GnuTLS (\d+\.\d+\.\d+)"), None),
    ("libgcrypt", re.compile(rb"Libgcrypt (\d+\.\d+\.\d+)"), None),
    ("liboqs", re.compile(rb"liboqs[ /v]+(\d+\.\d+\.\d+)"), None),
)
# Checked against OpenSSL's release notes: 3.5.0 (April 2025) added ML-KEM, ML-DSA and SLH-DSA.

S = re.compile
SYMBOLS = (
    ("qr.bin.sym-rsa", "RSA", "pke", "broken", FIX_RSA_KEYGEN,
     S(rb"\b(?:RSA_generate_key(?:_ex)?|RSA_sign|RSA_verify|RSA_public_encrypt|RSA_private_decrypt|"
       rb"mbedtls_rsa_(?:gen_key|pkcs1_sign|pkcs1_encrypt|pkcs1_decrypt)|wc_MakeRsaKey|wc_RsaSSL_Sign|"
       rb"wc_RsaPublicEncrypt|br_rsa_\w+_sign)\b")),
    ("qr.bin.sym-ecdsa", "ECDSA", "signature", "broken", FIX_SIGN,
     S(rb"\b(?:ECDSA_(?:do_)?sign|ECDSA_verify|mbedtls_ecdsa_(?:sign|write_signature|genkey)|"
       rb"wc_ecc_sign_hash|uECC_sign|br_ecdsa_\w+)\b")),
    ("qr.bin.sym-ecdh", "ECDH", "key-agree", "broken", FIX_KEX,
     S(rb"\b(?:ECDH_compute_key|mbedtls_ecdh_(?:calc_secret|compute_shared)|wc_ecc_shared_secret|"
       rb"uECC_shared_secret)\b")),
    ("qr.bin.sym-x25519", "X25519", "key-agree", "broken", FIX_KEX,
     S(rb"\b(?:X25519_keypair|X25519|curve25519_donna|crypto_scalarmult_curve25519|wc_curve25519_shared_secret)\b")),
    ("qr.bin.sym-ed25519", "Ed25519", "signature", "broken", FIX_SIGN,
     S(rb"\b(?:ED25519_sign|crypto_sign_ed25519\w*|wc_ed25519_sign_msg|Ed25519)\b")),
    ("qr.bin.sym-dh", "DH", "key-agree", "broken", FIX_KEX,
     S(rb"\b(?:DH_generate_key|DH_compute_key|mbedtls_dhm_(?:make_public|calc_secret)|wc_DhAgree)\b")),
    ("qr.bin.sym-dsa", "DSA", "signature", "broken", FIX_SIGN, S(rb"\b(?:DSA_sign|DSA_generate_key|wc_DsaSign)\b")),
    ("qr.bin.sym-md5", "MD5", "hash", "broken", FIX_WEAK_HASH, S(rb"\b(?:MD5_Init|mbedtls_md5_starts\w*|wc_InitMd5)\b")),
    ("qr.bin.sym-sha1", "SHA-1", "hash", "broken", FIX_WEAK_HASH, S(rb"\b(?:SHA1_Init|mbedtls_sha1_starts\w*|wc_InitSha)\b")),
    ("qr.bin.sym-legacy-tls", "TLS < 1.2", "other", "broken", FIX_TLS,
     S(rb"\b(?:SSLv3_(?:client_|server_)?method|TLSv1_(?:1_)?(?:client_|server_)?method)\b")),
    ("qr.bin.sym-mlkem", "ML-KEM", "kem", "resistant", "No action: post-quantum key establishment.",
     S(rb"\b(?:ML-KEM-(?P<params>512|768|1024)|OQS_KEM_ml_kem_(?P<p2>512|768|1024)\w*|PQCLEAN_MLKEM(?P<p3>512|768|1024)\w*|"
       rb"mlkem(?P<p4>512|768|1024))\b")),
    ("qr.bin.sym-kyber", "Kyber", "kem", "resistant",
     "Pre-standard Kyber: move to the final ML-KEM (FIPS 203), which is not interoperable with it.",
     S(rb"\b(?:OQS_KEM_kyber_(?P<params>512|768|1024)\w*|PQCLEAN_KYBER(?P<p2>512|768|1024)\w*|Kyber(?P<p3>512|768|1024))\b")),
    ("qr.bin.sym-mldsa", "ML-DSA", "signature", "resistant", "No action: post-quantum signature.",
     S(rb"\b(?:ML-DSA-(?P<params>44|65|87)|OQS_SIG_ml_dsa_(?P<p2>44|65|87)\w*|PQCLEAN_MLDSA(?P<p3>44|65|87)\w*)\b")),
    ("qr.bin.sym-slhdsa", "SLH-DSA", "signature", "resistant", "No action: post-quantum hash-based signature.",
     S(rb"\b(?:SLH-DSA-\w+|OQS_SIG_sphincs\w*)\b")),
    ("qr.bin.sym-hybrid-tls", "X25519MLKEM768", "key-agree", "resistant",
     "No action: hybrid post-quantum TLS key exchange.", S(rb"\b(?:X25519MLKEM768|SecP256r1MLKEM768)\b")),
)

# DER-encoded OIDs: a library's algorithm tables. Weak evidence on their own.
OIDS = (
    ("qr.bin.oid-rsa", "RSA", "pke", "broken", FIX_RSA_KEYGEN, bytes.fromhex("06092a864886f70d010101"), None),
    ("qr.bin.oid-ec", "ECC", "signature", "broken", FIX_EC_KEYGEN, bytes.fromhex("06072a8648ce3d0201"), None),
    ("qr.bin.oid-mlkem", "ML-KEM", "kem", "resistant", "No action: post-quantum key establishment.",
     bytes.fromhex("06096086480165030404"), {1: "512", 2: "768", 3: "1024"}),
    ("qr.bin.oid-mldsa", "ML-DSA", "signature", "resistant", "No action: post-quantum signature.",
     bytes.fromhex("06096086480165030403"), {0x11: "44", 0x12: "65", 0x13: "87"}),
)

_PEM_CERT = re.compile(rb"-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]{40,}?-----END CERTIFICATE-----")
# A header followed by a key body: a parser's bare header string (GnuTLS has several) is not a key.
# Built in pieces so this source never holds a whole private-key header (see rules._pem).
_PRIV = b"PRIVATE" + b" KEY-----"
_PEM_PRIV = re.compile(rb"-----BEGIN ((?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?)" + _PRIV
                       + rb"\s*(?:[\w:-]+: [^\n]*\n)*\s*[A-Za-z0-9+/=\r\n]{64,}?-----END [A-Z ]*KEY-----")
_PEM_PUB = re.compile(rb"-----BEGIN (?:RSA )?PUBLIC KEY-----[A-Za-z0-9+/=\s]{40,}?-----END (?:RSA )?PUBLIC KEY-----")
# A certificate: SEQUENCE { SEQUENCE tbsCertificate ... }, with long-form lengths
_DER_SEQ = re.compile(rb"\x30(?:\x82..|\x81.)\x30[\x81\x82]", re.DOTALL)
_DER_SPKI = re.compile(rb"\x30(?:\x82..|\x81.|[\x30-\x7f])\x30(?:\x0d\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x01\x01|"
                       rb"\x13\x06\x07\x2a\x86\x48\xce\x3d\x02\x01|\x10\x06\x07\x2a\x86\x48\xce\x3d\x02\x01)", re.DOTALL)


# ---------------------------------------------------------------- file selection and unpacking

def _looks_binary(head: bytes) -> bool:
    if not head:
        return False
    if b"\x00" in head:
        return True
    text = sum(1 for b in head if b in b"\t\n\r" or 32 <= b < 127)
    return text / len(head) < 0.85


def is_candidate(path: Path) -> bool:
    ext = path.suffix.lower()
    if ext in SKIP_EXTS:
        return False
    if keystore.is_candidate(path):  # a keystore the keystore scanner reads is not firmware
        try:
            if path.stat().st_size <= 8 * 1024 * 1024 and keystore.recognised(path.read_bytes()):
                return False
        except OSError:
            return False
    if ext in FIRMWARE_EXTS:
        return True
    try:
        with path.open("rb") as fh:
            head = fh.read(8192)
    except OSError:
        return False
    return _looks_binary(head)


def entropy(data: bytes) -> float:
    if not data:
        return 0.0
    n = len(data)
    return -sum(c / n * math.log2(c / n) for c in Counter(data).values())


def _intel_hex(text: str) -> bytes | None:
    out, base, origin = bytearray(), 0, None
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines or not all(ln.startswith(":") for ln in lines):
        return None
    try:
        for ln in lines:
            rec = bytes.fromhex(ln[1:])
            count, addr, kind = rec[0], int.from_bytes(rec[1:3], "big"), rec[3]
            if kind == 0:
                origin = base + addr if origin is None else origin  # flash often starts high (0x08000000)
                at = base + addr - origin
                if at < 0:
                    return None
                if at - len(out) > 16 * 1024 * 1024:
                    return None
                if at > len(out):
                    out.extend(b"\xff" * (at - len(out)))
                out[at:at + count] = rec[4:4 + count]
            elif kind == 2:
                base = int.from_bytes(rec[4:6], "big") << 4
            elif kind == 4:
                base = int.from_bytes(rec[4:6], "big") << 16
            elif kind == 1:
                break
    except (ValueError, IndexError):
        return None
    return bytes(out)


def _srec(text: str) -> bytes | None:
    out = bytearray()
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if not lines or not all(ln[:1] == "S" and ln[1:2].isdigit() for ln in lines):
        return None
    try:
        for ln in lines:
            kind, rec = ln[1], bytes.fromhex(ln[2:])
            alen = {"1": 2, "2": 3, "3": 4}.get(kind)
            if alen:
                out.extend(rec[1 + alen:-1])  # data only: addresses do not matter for a byte search
    except ValueError:
        return None
    return bytes(out)


def _cpio(data: bytes) -> list[tuple[str, bytes]] | None:
    out, pos = [], 0
    while pos + 110 <= len(data) and data[pos:pos + 6] in (b"070701", b"070702"):
        try:
            namesize, filesize = int(data[pos + 94:pos + 102], 16), int(data[pos + 54:pos + 62], 16)
        except ValueError:
            return out or None
        name = data[pos + 110:pos + 110 + namesize - 1].decode("utf-8", "replace")
        start = (pos + 110 + namesize + 3) & ~3
        if name == "TRAILER!!!":
            break
        out.append((name, data[start:start + filesize]))
        pos = (start + filesize + 3) & ~3
    return out or None


UNOPENED = ((b"hsqs", "a SquashFS filesystem"), (b"sqsh", "a SquashFS filesystem"), (b"UBI#", "a UBI image"),
            (b"\x45\x3d\xcd\x28", "a CramFS filesystem"), (b"\x28\xcd\x3d\x45", "a CramFS filesystem"))


def _decompress(data: bytes) -> tuple[bytes, int] | None:
    """Decompress the stream at the start of a buffer. Returns (body, bytes left over after the
    stream), or None if no known stream starts there."""
    limit = MAX_EXPANDED_BYTES
    try:
        if data[:2] == b"\x1f\x8b":
            d = zlib.decompressobj(wbits=31)
            body = d.decompress(data, limit)
            return body, len(d.unused_data)
        if data[:6] == b"\xfd7zXZ\x00" or data[:3] == b"\x5d\x00\x00":
            d = lzma.LZMADecompressor(format=lzma.FORMAT_AUTO)
            body = d.decompress(data, max_length=limit)
            return body, len(d.unused_data)
        if data[:3] == b"BZh":
            d = bz2.BZ2Decompressor()
            body = d.decompress(data)[:limit]
            return body, len(d.unused_data)
    except (OSError, EOFError, lzma.LZMAError, ValueError, zlib.error):
        return None
    return None


def partitions(data: bytes) -> list[tuple[int, str]]:
    """Filesystems Q-Ready cannot open, found at a 512-byte boundary (where partitions start)."""
    out = []
    for magic, name in UNOPENED:
        at = data.find(magic)
        while at >= 0:
            if at % 512 == 0:
                out.append((at, name))
                break
            at = data.find(magic, at + 1)
    return sorted(out)


@dataclass
class Blob:
    path: str  # file path, or "outer.zip!/inner/file" for unpacked members
    data: bytes
    depth: int


def unpack(blob: Blob, budget: list[int], notes: list[tuple[str, str]]) -> list[Blob]:
    """Members of a container, or the decompressed body of a stream; [] if it is neither."""
    d, out = blob.data, []
    if blob.depth >= MAX_DEPTH:
        return []

    def add(name: str, data: bytes):
        if budget[0] <= 0 or budget[1] <= 0:
            notes.append((blob.path, "the unpacking limit was reached"))
            return
        budget[0] -= len(data)
        budget[1] -= 1
        out.append(Blob(f"{blob.path}!/{name}", data, blob.depth + 1))

    if d[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(d)) as z:
                for info in z.infolist():
                    if info.is_dir():
                        continue
                    if info.flag_bits & 0x1:
                        notes.append((f"{blob.path}!/{info.filename}", "it is encrypted"))
                        continue
                    if info.file_size > budget[0]:
                        notes.append((f"{blob.path}!/{info.filename}", "it is too large to unpack"))
                        continue
                    add(info.filename, z.read(info))
            return out
        except (zipfile.BadZipFile, NotImplementedError, OSError, RuntimeError):
            return []
    if d[257:262] == b"ustar":
        try:
            with tarfile.open(fileobj=io.BytesIO(d)) as t:
                for m in t.getmembers():
                    if m.isfile() and m.size <= budget[0]:
                        fh = t.extractfile(m)
                        if fh:
                            add(m.name, fh.read())
            return out
        except tarfile.TarError:
            return []
    if d[:4] == b"\x27\x05\x19\x56" and len(d) > 64:  # U-Boot legacy uImage: 64-byte header, then the payload
        add("uImage-payload", d[64:])
        return out
    members = _cpio(d) if d[:5] == b"07070" else None
    if members:
        for name, data in members:
            add(name, data)
        return out
    stream = _decompress(d)
    if stream and stream[0]:
        body, rest = stream
        add("(decompressed)", body)
        if rest > 64:  # something follows the stream: read that too
            add("(after stream)", d[len(d) - rest:])
        return out
    if blob.path.lower().endswith((".hex", ".ihex", ".srec", ".s19", ".s28", ".s37", ".mot")):
        text = d.decode("ascii", errors="replace")
        image = _intel_hex(text) or _srec(text)
        if image:
            add("(image)", image)
    return out


def carve(blob: Blob, budget: list[int]) -> list[Blob]:
    """Compressed streams embedded in a raw image (a kernel or filesystem after a bootloader)."""
    out, tries = [], 0
    for magic in (b"\x1f\x8b\x08", b"\xfd7zXZ\x00", b"\x5d\x00\x00\x80\x00"):
        start = 1
        while tries < MAX_CARVE_TRIES and budget[0] > 0:
            at = blob.data.find(magic, start)
            if at < 0:
                break
            tries += 1
            start = at + 1
            stream = _decompress(blob.data[at:])
            body = stream[0] if stream else b""
            if len(body) > 512:
                budget[0] -= len(body)
                out.append(Blob(f"{blob.path}!/@0x{at:x}", body, blob.depth + 1))
    return out


# ---------------------------------------------------------------- detection

def _first(data: bytes, patterns: tuple[bytes, ...]) -> tuple[int, int]:
    """(first offset, number of matches) over all patterns; (-1, 0) if none."""
    first, count = -1, 0
    for p in patterns:
        at = data.find(p)
        while at >= 0:
            count += 1
            first = at if first < 0 else min(first, at)
            if count > 999:
                return first, count
            at = data.find(p, at + 1)
    return first, count


def _context(data: bytes, at: int) -> str:
    """The printable string around an offset, for a symbol or version match."""
    lo, hi = at, at
    while lo > 0 and 32 <= data[lo - 1] < 127 and at - lo < 60:
        lo -= 1
    while hi < len(data) and 32 <= data[hi] < 127 and hi - at < 80:
        hi += 1
    return data[lo:hi].decode("ascii", "replace")


def _vtuple(v: str) -> tuple[int, ...]:
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3])


def detect(blob: Blob, digest: str, snippets: bool, in_tests: bool) -> list[Finding]:
    d, out = blob.data, []

    def add(rule_id, algorithm, primitive, status, fix, confidence, params=None, snippet=None):
        out.append(Finding(rule_id=rule_id, module="binary", algorithm=algorithm, primitive=primitive,
                           quantum_status=status, params=params, path=blob.path, line=None, confidence=confidence,
                           fix_hint=fix, file_sha384=digest, snippet=snippet if snippets else None,
                           in_tests=in_tests))

    for c in CONSTANTS:
        at, n = _first(d, c.patterns)
        if at >= 0:
            fix = c.fix if c.status == "resistant" else FIX_IMPLEMENTED + c.fix
            add(c.rule_id, c.algorithm, c.primitive, c.status, fix, "high", c.params,
                f"{c.algorithm} constant table at offset 0x{at:x}" + (f" ({n} matches)" if n > 1 else ""))
    for rule_id, algorithm, consts, need in SCATTERED:
        present = [k for k in consts if struct.pack("<I", k) in d or struct.pack(">I", k) in d]
        if len(present) >= need:
            add(rule_id, algorithm, "hash", "broken", FIX_IMPLEMENTED + FIX_WEAK_HASH, "medium", None,
                f"{len(present)} of {len(consts)} {algorithm} constants present")

    for name, rx, pq_since in LIBRARIES:
        m = rx.search(d)
        if not m:
            continue
        version = m.group(1).decode() or None
        if pq_since and version:
            ok = _vtuple(version) >= _vtuple(pq_since)
            status = "resistant" if ok else "broken"
            fix = (f"{name} {version} supports ML-KEM and ML-DSA: check the product enables them."
                   if ok else f"{name} {version} has no post-quantum algorithms (added in {pq_since}): upgrade, "
                              f"then enable ML-KEM / ML-DSA. " + FIX_LIB)
        else:
            status, fix = "unknown", f"Check whether this {name} version supports ML-KEM and ML-DSA. " + FIX_LIB
        add(f"qr.bin.lib-{re.sub(r'[^a-z]+', '', name.lower())}", name, "library", status, fix, "low", version,
            f"{_context(d, m.start())} (offset 0x{m.start():x})")

    for rule_id, algorithm, primitive, status, fix, rx in SYMBOLS:
        matches = list(rx.finditer(d))
        if not matches:
            continue
        sizes = sorted({g.decode() for m in matches for g in m.groups() if g}, key=int)
        params = "/".join(sizes) or None
        names = sorted({m.group(0).decode("ascii", "replace") for m in matches})
        fix = fix if status == "resistant" else FIX_IMPLEMENTED + fix
        add(rule_id, algorithm, primitive, status, fix, "medium", params,
            f"{', '.join(names[:4])}{' ...' if len(names) > 4 else ''} (offset 0x{matches[0].start():x})")

    keys, spans = _keys_and_certs(blob, digest, snippets, in_tests)
    for rule_id, algorithm, primitive, status, fix, oid, variants in OIDS:
        # An identifier inside a key or certificate already reported is part of that finding.
        hits = [i for i in _all(d, oid) if not any(a <= i < b for a, b in spans)]
        if variants:
            hits = [i for i in hits if i + len(oid) < len(d) and d[i + len(oid)] in variants]
        if not hits:
            continue
        params = "/".join(sorted({variants[d[i + len(oid)]] for i in hits}, key=int)) if variants else None
        add(rule_id, algorithm, primitive, status, fix if status == "resistant" else FIX_IMPLEMENTED + fix, "low",
            params, f"{algorithm} algorithm identifier at offset 0x{hits[0]:x}")
    return out + keys


def _all(data: bytes, needle: bytes):
    at = data.find(needle)
    while at >= 0:
        yield at
        at = data.find(needle, at + 1)


def _spki_fp(key) -> str:
    return hashlib.sha256(key.public_bytes(serialization.Encoding.DER,
                                           serialization.PublicFormat.SubjectPublicKeyInfo)).hexdigest()


def _keys_and_certs(blob: Blob, digest: str, snippets: bool,
                    in_tests: bool) -> tuple[list[Finding], list[tuple[int, int]]]:
    """Findings for embedded certificates and keys, and the byte spans they occupy."""
    d, out, seen, spans = blob.data, [], set(), []

    def add(rule_id, algorithm, primitive, status, params, fix, snippet, not_after=None, key=None, kid=None):
        out.append(Finding(rule_id=rule_id, module="binary", algorithm=algorithm, primitive=primitive,
                           quantum_status=status, params=params, path=blob.path, line=None, confidence="high",
                           fix_hint=fix, file_sha384=digest, snippet=snippet if snippets else None,
                           in_tests=in_tests, not_after=not_after, key_id=kid or keyid.of(key)))

    def cert(c: x509.Certificate, at: int, size: int):
        spans.append((at, at + size))
        fp = hashlib.sha256(c.public_bytes(serialization.Encoding.DER)).hexdigest()
        if fp in seen:
            return
        algorithm, primitive, params, kid = describe_certificate(c)  # also keys the library cannot load
        seen.add(fp)
        if kid:
            seen.add(kid.split(":", 1)[1])  # its key is not reported again on its own (same digest as _spki_fp)
        subject = c.subject.rfc4514_string() or "(empty subject)"
        add("qr.bin.certificate", algorithm, primitive, _status(algorithm), params, FIX_CERT,
            f"certificate at offset 0x{at:x}: {subject}; expires {c.not_valid_after_utc.date().isoformat()}",
            c.not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"), kid=kid)

    for m in _PEM_CERT.finditer(d):
        try:
            cert(x509.load_pem_x509_certificate(m.group(0)), m.start(), len(m.group(0)))
        except ValueError:
            pass
    for tries, m in enumerate(_DER_SEQ.finditer(d)):
        if tries >= 2000:
            break
        at = m.start()
        head, length = (4, int.from_bytes(d[at + 2:at + 4], "big")) if d[at + 1] == 0x82 else (3, d[at + 2])
        if not 150 <= length <= 16384:
            continue
        try:
            cert(x509.load_der_x509_certificate(d[at:at + head + length]), at, head + length)
        except ValueError:
            pass

    def pub(key, at: int, how: str, size: int):
        spans.append((at, at + size))
        fp = _spki_fp(key)
        if fp in seen:
            return
        seen.add(fp)
        algorithm, primitive, params = _describe_key(key)
        add("qr.bin.public-key", algorithm, "signature" if algorithm == "RSA" else primitive, _status(algorithm),
            params, FIX_VERIFY_KEY, f"{how} public key at offset 0x{at:x} (sha256 {fp[:16]})", key=key)

    for m in _PEM_PUB.finditer(d):
        try:
            pub(serialization.load_pem_public_key(m.group(0)), m.start(), "PEM", len(m.group(0)))
        except (ValueError, TypeError, UnsupportedAlgorithm):
            pass
    for tries, m in enumerate(_DER_SPKI.finditer(d)):
        if tries >= 2000:
            break
        b1 = d[m.start() + 1]
        if b1 == 0x82:
            end = m.start() + 4 + int.from_bytes(d[m.start() + 2:m.start() + 4], "big")
        elif b1 == 0x81:
            end = m.start() + 3 + d[m.start() + 2]
        else:
            end = m.start() + 2 + b1
        try:
            pub(serialization.load_der_public_key(d[m.start():end]), m.start(), "DER", end - m.start())
        except (ValueError, TypeError, UnsupportedAlgorithm):
            pass

    for m in _PEM_PRIV.finditer(d):
        kind = m.group(1).decode().strip()
        algorithm, primitive, params = {"RSA": ("RSA", "pke", None), "EC": ("ECC", "signature", None),
                                        "DSA": ("DSA", "signature", None)}.get(kind, ("unknown", "other", None))
        public = None
        if kind in ("", "RSA", "EC", "DSA"):
            try:  # parsed in memory only to name the algorithm and size; the key itself is never kept
                public = serialization.load_pem_private_key(m.group(0), password=None).public_key()
                algorithm, primitive, params = _describe_key(public)
            except (ValueError, TypeError, NotImplementedError, UnsupportedAlgorithm):
                pass
        add("qr.bin.private-key", algorithm, primitive, _status(algorithm), params, FIX_FW_KEY,
            f"{_pem(m.group(1).decode())} at offset 0x{m.start():x} (only the header is kept)", key=public)
        spans.append(m.span())
    return out, spans


# ---------------------------------------------------------------- the scan

def scan(root: Path, snippets: bool = True, inventory: list[dict] | None = None) -> list[Finding]:
    """Scan every binary under root. If inventory is a list, one entry per binary file is appended:
    path, sha384, bytes, complete (every part of it could be read) and how many members were unpacked."""
    out: list[Finding] = []
    for path in iter_files(root):
        if not is_candidate(path):
            continue
        rel = rel_path(root, path)
        try:
            size = path.stat().st_size
            data = path.read_bytes() if size <= MAX_BINARY_BYTES else b""
        except OSError as err:  # unreadable after all: leave it out and list it, not fail the scan
            note_unreadable(path, err)
            continue
        tests = looks_like_test(rel)
        if size > MAX_BINARY_BYTES:
            out.append(_unopened(rel, "", f"larger than {MAX_BINARY_BYTES // 2**20} MB", tests))
            if inventory is not None:
                inventory.append({"path": rel, "sha384": None, "bytes": size, "complete": False, "unpacked": 0})
            continue
        if not data:
            continue
        digest = sha384_hex(data)
        found, unpacked, complete = _scan_tree(Blob(rel, data, 0), digest, snippets, tests)
        out += found
        if inventory is not None:
            inventory.append({"path": rel, "sha384": digest, "bytes": len(data), "complete": complete,
                              "unpacked": unpacked})
    return out


def _unopened(where: str, digest: str, why: str, tests: bool) -> Finding:
    return Finding(rule_id="qr.bin.unopened", module="binary", algorithm="unchecked content", primitive="other",
                   quantum_status="unknown", params=None, path=where, line=None, confidence="low",
                   fix_hint=FIX_OPAQUE, file_sha384=digest, snippet=f"not checked: {why}", in_tests=tests)


def _scan_tree(root_blob: Blob, digest: str, snippets: bool, tests: bool) -> tuple[list[Finding], int, bool]:
    """Detect in a blob and in everything unpacked from it.

    A container (zip, tar, uImage, cpio, a compressed stream, Intel HEX or S-record) is replaced by
    its members. A raw image is scanned as it is, and the compressed streams inside it are scanned
    as well. Returns (findings, members unpacked, complete): complete is False if any part of the
    file could not be read."""
    out, notes, budget = [], [], [MAX_EXPANDED_BYTES, MAX_MEMBERS]
    queue, unpacked = [root_blob], 0
    while queue:
        blob = queue.pop(0)
        members = unpack(blob, budget, notes)
        unpacked += len(members)
        if members and blob.data[:4] == b"PK\x03\x04":  # a signed JAR: its signatures, not its block files' bytes
            prefix = blob.path + "!/"
            named = {m.path[len(prefix):]: m.data for m in members}
            blocks = codesign.jar(named)
            schemes = codesign.apk(blob.data)
            android = bool(schemes) or blob.path.lower().endswith(".apk") or "AndroidManifest.xml" in named
            for name, sigs in blocks:
                kind = f"APK v1 JAR ({name})" if android else f"JAR ({name})"
                out += codesign.findings(blob.path, kind, sigs, digest, snippets, tests)
            for scheme, sigs in schemes:
                out += codesign.findings(blob.path, scheme, sigs, digest, snippets, tests)
            read = {prefix + name for name, _ in blocks}
            members = [m for m in members if m.path not in read]
        if not members and blob.path.lower().endswith(".idsig"):  # an APK Signature Scheme v4 file
            sigs = codesign.apk_v4(blob.data)
            if sigs:
                out += codesign.findings(blob.path, "APK Signature Scheme v4", sigs, digest, snippets, tests)
                continue
        if not members and blob.path.lower().endswith(".cat"):  # a Windows catalog: one signed CMS object
            sigs = codesign.catalog(blob.data)
            if sigs:
                out += codesign.findings(blob.path, "Authenticode catalog", sigs, digest, snippets, tests)
                continue
        if not members:  # not a container: read it, and anything compressed inside it
            span = codesign.pe_signature_span(blob.data)
            if span:  # Authenticode: report the signatures; the other detectors see the file without them
                out += codesign.findings(blob.path, "Authenticode", codesign.authenticode(blob.data), digest,
                                         snippets, tests)
                masked = blob.data[:span[0]] + bytes(span[1]) + blob.data[span[0] + span[1]:]
                blob = Blob(blob.path, masked, blob.depth)
            found = detect(blob, digest, snippets, tests)
            out += found
            if blob.depth < MAX_DEPTH and len(blob.data) >= 4096:
                members = carve(blob, budget)
                unpacked += len(members)
            for at, fs in partitions(blob.data):
                notes.append((f"{blob.path}@0x{at:x}" if at else blob.path,
                              f"it holds {fs}, which Q-Ready cannot open yet"))
            if (not members and not found and len(blob.data) >= OPAQUE_MIN_BYTES
                    and entropy(blob.data[:1 << 20]) >= OPAQUE_ENTROPY):
                notes.append((blob.path, "it looks encrypted or compressed in a format Q-Ready cannot open"))
        queue += [m for m in members if _looks_binary(m.data[:8192]) or _is_container(m)]
    for where, why in dict(notes).items():
        out.append(_unopened(where, digest, why, tests))
    return out, unpacked, not notes


def _is_container(blob: Blob) -> bool:
    d = blob.data
    return (d[:4] in (b"PK\x03\x04", b"\x27\x05\x19\x56") or d[:2] == b"\x1f\x8b" or d[:3] == b"BZh"
            or d[:6] == b"\xfd7zXZ\x00" or d[257:262] == b"ustar" or d[:5] == b"07070"
            or blob.path.lower().endswith((".hex", ".ihex", ".srec", ".s19", ".bin", ".img", ".fw")))
