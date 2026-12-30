"""OpenPGP keys: armored (.asc) and binary (.gpg, .pgp) public and secret keys, apt keyrings included.

The packets are parsed as RFC 9580 defines them (section 4.2 packet headers, 5.5 key packets, 5.2
signatures). Every primary key and subkey is reported with its algorithm, read from the key packet:

* RSA (1, 2, 3), DSA (17), Elgamal (16, 20): the bit length of the first MPI (n or p).
* ECDH (18), ECDSA (19), EdDSA legacy (22): the curve OID (GnuPG common/openpgp-oid.c).
* X25519 (25), X448 (26), Ed25519 (27), Ed448 (28): RFC 9580.
* 30-36: the composite ML-DSA and ML-KEM keys and SLH-DSA of draft-ietf-openpgp-pqc; 37-40 and 8, 9:
  GnuPG's own ML-KEM and Kyber/Dilithium identifiers (common/openpgpdefs.h). Post-quantum.
The numbers agree in RFC 9580, the PQC draft, GnuPG's openpgpdefs.h and Sequoia's PublicKeyAlgorithm.

Whether a key signs or encrypts comes from the key flags (subpacket 27) of its self-signatures, else
from its algorithm; its expiry from the key expiration time (subpacket 9) of its newest self-signature.
Signatures are read, not verified: flags and expiry are what the key file states (gpg would also check
that each self-signature is valid). The fingerprint is computed as RFC 9580 5.5.4 says (v4: SHA-1 over 0x99, a two-octet
length and the public key body; v6: SHA-256 over 0x9B and a four-octet length; v5, LibrePGP: 0x9A), as
gpg prints it. A secret key packet is reported as exposed private key material, protected by a
passphrase or not, and its secret part is never read. User IDs (names and email addresses) are never
copied.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import re
import struct
from datetime import datetime, timezone
from pathlib import Path

from ..models import Finding
from . import keyid

SUFFIXES = {".asc", ".gpg", ".pgp", ".key", ".pub"}
FIX_PGP = ("OpenPGP keys sign software, repositories and commits with RSA, DSA or elliptic curves, all broken "
           "by a large quantum computer. Plan new post-quantum keys (ML-DSA-65+Ed25519 for signing, ML-KEM-768+"
           "X25519 for encryption, draft-ietf-openpgp-pqc) once your tools support them, and set expiry dates so "
           "old keys can be retired on schedule.")
FIX_SECRET = ("An OpenPGP secret key is in this file: anyone who can read it can try the passphrase offline, or "
              "use the key directly if it has none. Revoke and replace the key, and keep secret keys out of files "
              "that are shared or committed.")

_ARMOR = re.compile(rb"-----BEGIN PGP (PUBLIC|PRIVATE) KEY BLOCK-----\r?\n(.*?)-----END PGP \1 KEY BLOCK-----", re.S)
_KEY_TAGS = {5: (True, False), 6: (False, False), 7: (True, True), 14: (False, True)}  # tag: (secret, subkey)

# OID bytes (without the length octet) to (algorithm label for ECDSA/EdDSA, label for ECDH, params)
_CURVES = {
    bytes.fromhex("2A8648CE3D030107"): ("ECDSA", "ECDH", "secp256r1"),
    bytes.fromhex("2B81040022"): ("ECDSA", "ECDH", "secp384r1"),
    bytes.fromhex("2B81040023"): ("ECDSA", "ECDH", "secp521r1"),
    bytes.fromhex("2B8104000A"): ("ECDSA", "ECDH", "secp256k1"),
    bytes.fromhex("2B2403030208010107"): ("ECDSA", "ECDH", "brainpoolP256r1"),
    bytes.fromhex("2B240303020801010B"): ("ECDSA", "ECDH", "brainpoolP384r1"),
    bytes.fromhex("2B240303020801010D"): ("ECDSA", "ECDH", "brainpoolP512r1"),
    bytes.fromhex("2B06010401DA470F01"): ("Ed25519", "Ed25519", None),   # 1.3.6.1.4.1.11591.15.1 (legacy)
    bytes.fromhex("2B060104019755010501"): ("X25519", "X25519", None),   # 1.3.6.1.4.1.3029.1.5.1 (legacy)
    bytes.fromhex("2B656E"): ("X25519", "X25519", None),                 # 1.3.101.110
    bytes.fromhex("2B6570"): ("Ed25519", "Ed25519", None),               # 1.3.101.112
    bytes.fromhex("2B656F"): ("X448", "X448", None),                     # 1.3.101.111
    bytes.fromhex("2B6571"): ("Ed448", "Ed448", None),                   # 1.3.101.113
}
# id: (algorithm, params, primitive, status, public key octets in a v4 packet or None if MPIs/OID)
_FIXED = {
    25: ("X25519", None, "key-agree", "broken", 32), 26: ("X448", None, "key-agree", "broken", 56),
    27: ("Ed25519", None, "signature", "broken", 32), 28: ("Ed448", None, "signature", "broken", 57),
    30: ("ML-DSA", "65+Ed25519", "signature", "resistant", None), 31: ("ML-DSA", "87+Ed448", "signature", "resistant", None),
    32: ("SLH-DSA", "SHAKE-128s", "signature", "resistant", None),
    33: ("SLH-DSA", "SHAKE-128f", "signature", "resistant", None),
    34: ("SLH-DSA", "SHAKE-256s", "signature", "resistant", None),
    35: ("ML-KEM", "768+X25519", "kem", "resistant", 32 + 1184), 36: ("ML-KEM", "1024+X448", "kem", "resistant", None),
    37: ("ML-KEM", "768+ECDH-P-384 (GnuPG)", "kem", "resistant", None),
    38: ("ML-KEM", "1024+ECDH-P-521 (GnuPG)", "kem", "resistant", None),
    39: ("ML-KEM", "768+ECDH-brainpoolP384r1 (GnuPG)", "kem", "resistant", None),
    40: ("ML-KEM", "1024+ECDH-brainpoolP512r1 (GnuPG)", "kem", "resistant", None),
    8: ("ML-KEM", "Kyber (GnuPG id 8)", "kem", "resistant", None),
    9: ("ML-DSA", "Dilithium (GnuPG id 9)", "signature", "resistant", None),
}
_MPI_ALGS = {1: ("RSA", 2, "either"), 2: ("RSA", 2, "pke"), 3: ("RSA", 2, "signature"),
             16: ("ElGamal", 3, "pke"), 20: ("ElGamal", 3, "either"), 17: ("DSA", 4, "signature")}


def packets(data: bytes):
    """(tag, body) for each packet, stopping at the first malformed or partial-length packet."""
    i = 0
    while i < len(data):
        h = data[i]
        if not h & 0x80:
            return
        if h & 0x40:  # new format (RFC 9580 4.2.1)
            tag, i = h & 0x3F, i + 1
            if i >= len(data):
                return
            o = data[i]
            if o < 192:
                n, i = o, i + 1
            elif o < 224:
                if i + 1 >= len(data):
                    return
                n, i = ((o - 192) << 8) + data[i + 1] + 192, i + 2
            elif o == 255:
                if i + 5 > len(data):
                    return
                n, i = struct.unpack(">I", data[i + 1:i + 5])[0], i + 5
            else:
                return  # partial body lengths: not used for key material
        else:  # legacy format (4.2.2)
            tag, ltype, i = (h >> 2) & 0x0F, h & 3, i + 1
            if ltype == 3:
                return
            size = (1, 2, 4)[ltype]
            if i + size > len(data):
                return
            n, i = int.from_bytes(data[i:i + size], "big"), i + size
        if i + n > len(data):
            return
        yield tag, data[i:i + n]
        i += n


def _mpi(body: bytes, i: int) -> tuple[int, int]:
    """(value, next offset) of the MPI at i: a two-octet bit count, then the octets (RFC 9580 3.2)."""
    if i + 2 > len(body):
        raise ValueError("short MPI")
    bits = struct.unpack(">H", body[i:i + 2])[0]
    end = i + 2 + (bits + 7) // 8
    if end > len(body):
        raise ValueError("short MPI")
    return int.from_bytes(body[i + 2:end], "big"), end


def parse_key(body: bytes) -> dict | None:
    """A key packet's version, creation date, algorithm and the length of its public part, or None."""
    try:
        ver = body[0]
        if ver in (2, 3):
            created, algo, start, mat_len = body[1:5], body[7], 8, None
        elif ver == 4:
            created, algo, start, mat_len = body[1:5], body[5], 6, None
        elif ver in (5, 6):
            created, algo, start = body[1:5], body[5], 10
            mat_len = struct.unpack(">I", body[6:10])[0]
        else:
            return None
        ts = struct.unpack(">I", created)[0]
        out = {"version": ver, "algo": algo, "_created_ts": ts,
               "created": datetime.fromtimestamp(ts, timezone.utc).date().isoformat()}
        i = start
        if algo in _MPI_ALGS:
            name, count, prim = _MPI_ALGS[algo]
            mpis = []
            for _ in range(count):
                v, i = _mpi(body, i)
                mpis.append(v)
            if not mpis[0]:
                return None
            out.update(algorithm=name, params=str(mpis[0].bit_length()), primitive=prim, status="broken")
            if name == "RSA":  # n, e
                out["key_id"] = keyid.of(keyid.rsa_key(mpis[0], mpis[1]))
            elif name == "DSA":  # p, q, g, y
                out["key_id"] = keyid.of(keyid.dsa_key(*mpis))
        elif algo in (18, 19, 22):
            n = body[i]
            if n in (0, 0xFF):
                return None
            oid = body[i + 1:i + 1 + n]
            if len(oid) != n:
                return None
            point_at = i + 1 + n
            _, i = _mpi(body, point_at)
            point = body[point_at + 2:i]
            if algo == 18:  # ECDH adds its KDF parameters (RFC 9580 5.5.5.6)
                k = body[i]
                if i + 1 + k > len(body):
                    return None
                i += 1 + k
            c = _CURVES.get(oid)
            if c is None:
                out.update(algorithm="ECC (unknown curve)", params=oid.hex(), status="unknown",
                           primitive="key-agree" if algo == 18 else "signature")
            else:
                out.update(algorithm=c[1] if algo == 18 else c[0], params=c[2], status="broken",
                           primitive="key-agree" if algo == 18 else "signature")
                if c[2]:  # a Weierstrass curve: the point in SEC 1 encoding (RFC 9580 11.2)
                    out["key_id"] = keyid.of(keyid.ec_point(c[2], point))
                elif out["algorithm"] in ("Ed25519", "X25519") and len(point) == 33 and point[0] == 0x40:
                    # the legacy 25519 keys: 0x40, then the native point (RFC 9580 5.5.5.5, 5.5.5.6)
                    out["key_id"] = keyid.of(keyid.raw(out["algorithm"], point[1:]))
                elif out["algorithm"] in ("Ed448", "X448") and len(point) <= {"Ed448": 57, "X448": 56}[out["algorithm"]]:
                    # GnuPG's own Ed448 and X448 keys under these algorithms: the native point with no prefix,
                    # in an MPI, which drops leading zero octets; they are put back. Checked against the same
                    # key exported by gpg --export-ssh-key as ssh-ed448.
                    size = {"Ed448": 57, "X448": 56}[out["algorithm"]]
                    out["key_id"] = keyid.of(keyid.raw(out["algorithm"], point.rjust(size, b"\0")))
        elif algo in _FIXED:
            name, params, prim, status, size = _FIXED[algo]
            if mat_len is None:  # v4: only the fixed-size keys can be measured without a length field
                if size is None:
                    return None
                i += size
            out.update(algorithm=name, params=params, primitive=prim, status=status)
            if algo in (25, 26, 27, 28):  # the native public key, nothing else (RFC 9580 5.5.5.7-10)
                size = {25: 32, 26: 56, 27: 32, 28: 57}[algo]
                out["key_id"] = keyid.of(keyid.raw(name, body[start:start + size]))
        else:
            out.update(algorithm=f"OpenPGP algorithm {algo}", params=None, primitive="other", status="unknown")
            if mat_len is None:
                out["pub_end"] = None
                return out
        if mat_len is not None:
            i = start + mat_len
        if i > len(body):
            return None
        out["pub_end"] = i
        return out
    except (IndexError, ValueError, struct.error, OverflowError, OSError):
        return None


def fingerprint(ver: int, public: bytes) -> str | None:
    if ver == 4:
        return hashlib.sha1(b"\x99" + struct.pack(">H", len(public)) + public).hexdigest().upper()
    if ver in (5, 6):
        prefix = b"\x9a" if ver == 5 else b"\x9b"
        return hashlib.sha256(prefix + struct.pack(">I", len(public)) + public).hexdigest().upper()
    return None  # v3 fingerprints hash the MPI bodies with MD5; v3 keys are long obsolete


def subpackets(body: bytes) -> dict[int, bytes]:
    """The hashed subpackets of a v4 or v6 signature (RFC 9580 5.2.3), first of each type."""
    out: dict[int, bytes] = {}
    try:
        if body[0] == 4:
            n, i = struct.unpack(">H", body[4:6])[0], 6
        elif body[0] == 6:
            n, i = struct.unpack(">I", body[4:8])[0], 8
        else:
            return out
        end = min(i + n, len(body))
        while i < end:
            o = body[i]
            if o < 192:
                ln, i = o, i + 1
            elif o < 255:
                ln, i = ((o - 192) << 8) + body[i + 1] + 192, i + 2
            else:
                ln, i = struct.unpack(">I", body[i + 1:i + 5])[0], i + 5
            if ln:
                out.setdefault(body[i] & 0x7F, body[i + 1:i + ln])
            i += ln
    except (IndexError, struct.error):
        return out
    return out


def key_flags(body: bytes) -> int | None:
    """The first octet of the key flags subpacket (27)."""
    f = subpackets(body).get(27)
    return f[0] if f else None


def keys(data: bytes) -> list[dict]:
    """Every key in a run of packets, with its flags from the self-signatures that follow it."""
    out, current = [], None
    for tag, body in packets(data):
        if tag in _KEY_TAGS:
            k = parse_key(body)
            if k is None:
                current = None
                continue
            k["secret"], k["subkey"] = _KEY_TAGS[tag]
            pub = body[:k["pub_end"]] if k.get("pub_end") else None
            k["fingerprint"] = fingerprint(k["version"], pub) if pub else None
            if k["secret"] and k.get("pub_end") and k["pub_end"] < len(body):
                k["protected"] = body[k["pub_end"]] != 0  # S2K usage octet: 0 means not protected
            out.append(k)
            current = k
        elif tag == 2 and current is not None and len(body) > 1:
            sigtype = body[1]
            binds = sigtype == 0x18 if current["subkey"] else sigtype in (0x10, 0x11, 0x12, 0x13, 0x1F)
            if binds:
                sub = subpackets(body)
                if sub.get(27):
                    current["flags"] = current.get("flags", 0) | sub[27][0]
                made = struct.unpack(">I", sub[2])[0] if len(sub.get(2, b"")) == 4 else 0
                if made >= current.get("_sig_time", -1):  # the newest self-signature decides the expiry
                    current["_sig_time"] = made
                    life = struct.unpack(">I", sub[9])[0] if len(sub.get(9, b"")) == 4 else 0
                    end = datetime.fromtimestamp(current["_created_ts"] + life, timezone.utc) if life else None
                    current["expires"] = end.date().isoformat() if end else None
                    current["not_after"] = end.strftime("%Y-%m-%dT%H:%M:%SZ") if end else None
    return out


def _primitive(k: dict) -> str:
    if k["primitive"] != "either":
        return k["primitive"]
    f = k.get("flags")
    if f is not None and f & 0x0C and not f & 0x03:  # encrypt only
        return "pke"
    return "signature"  # certify or sign, or no flags: the usual use of an RSA primary key


_HEADER = re.compile(rb"^[A-Za-z][A-Za-z0-9-]*: ")
_CRC = re.compile(rb"^=[A-Za-z0-9+/]{4}$")


def _armored(text: bytes) -> bytes | None:
    """The packet data of one armored block: armor headers (Key: Value) end at a blank line, then base64,
    then an optional checksum line of "=" and four base64 characters (RFC 9580 6.2)."""
    lines = [x.strip() for x in text.replace(b"\r", b"").split(b"\n")]
    if b"" in lines and all(_HEADER.match(x) for x in lines[:lines.index(b"")]):
        lines = lines[lines.index(b"") + 1:]
    lines = [x for x in lines if x and not _HEADER.match(x)]
    if lines and _CRC.match(lines[-1]):
        lines = lines[:-1]
    try:
        return base64.b64decode(b"".join(lines), validate=True)
    except (binascii.Error, ValueError):
        return None


def blocks(raw: bytes) -> list[tuple[int | None, bytes]]:
    """(line, packet data) for each armored key block, or the whole file if it is a binary key or keyring
    (its first packet a public or secret key)."""
    found = []
    for m in _ARMOR.finditer(raw):
        data = _armored(m.group(2))
        if data:
            found.append((raw.count(b"\n", 0, m.start()) + 1, data))
    if not found:
        first = next(packets(raw), None)
        if first is not None and first[0] in (5, 6):
            found.append((None, raw))
    return found


def scan_file(rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    out = []
    for line, data in blocks(raw):
        for k in keys(data):
            role = ("secret " if k["secret"] else "") + ("subkey" if k["subkey"] else "primary key")
            prim = _primitive(k)
            size = f", {k['params']} bits" if k["algorithm"] in ("RSA", "DSA", "ElGamal") else \
                (f", {k['params']}" if k["params"] else "")
            prot = ""
            if k["secret"]:
                prot = ", passphrase-protected" if k.get("protected") else ", NOT passphrase-protected" \
                    if k.get("protected") is False else ""
            fp = f"; fingerprint {k['fingerprint']}" if k.get("fingerprint") else ""
            out.append(Finding(
                rule_id="qr.pgp.private-key" if k["secret"] else "qr.pgp.public-key", module="pki",
                algorithm=k["algorithm"], primitive=prim, quantum_status=k["status"], params=k["params"],
                path=rel, line=line, confidence="high", fix_hint=FIX_SECRET if k["secret"] else FIX_PGP,
                file_sha384=file_sha, in_tests=in_tests, key_id=k.get("key_id"), not_after=k.get("not_after"),
                snippet=f"OpenPGP {role}{prot}: v{k['version']} {k['algorithm']}{size}; created {k['created']}"
                        + (f"; expires {k['expires']}" if k.get("expires") else "") + fp))
    return out


NAMES = {"KEYS"}  # the Apache Software Foundation's name for a project's release-signing keys
PREFIXES = ("RPM-GPG-KEY",)  # package-signing keys as RPM-based systems keep them (/etc/pki/rpm-gpg)


def is_candidate(path: Path) -> bool:
    return path.suffix.lower() in SUFFIXES or path.name in NAMES or path.name.startswith(PREFIXES)
