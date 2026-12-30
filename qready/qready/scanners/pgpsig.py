"""OpenPGP signatures that stand on their own: detached signatures (.sig, .asc), APT repository files
(InRelease, Release.gpg) and the signatures in RPM packages.

A signature packet (RFC 9580 5.2) is read as Sequoia (parse.rs) reads it:
* v3: version, 5, type, creation time (4), issuer key ID (8), public-key algorithm, hash algorithm.
* v4: version, type, public-key algorithm, hash algorithm, hashed subpackets (two-octet length),
  unhashed subpackets (two-octet length), the digest prefix, then the signature.
* v6: as v4 with four-octet subpacket lengths, then the digest prefix and a salt.
The issuer is the issuer fingerprint (subpacket 33) or the issuer key ID (subpacket 16), hashed or not;
the creation time is subpacket 2 and the expiry subpacket 3. Hash algorithms are GnuPG's openpgpdefs.h
and Sequoia's HashAlgorithm (12 and 14 are SHA3, RFC 9580); public-key algorithms are openpgp.py's.

An RPM package is read as rpm reads it (lib/header.c, lib/rpmlead.c, lib/rpmvs.cc, rpmtag.h): a 96-octet lead
(magic ED AB EE DB), then the signature header (magic 8E AD E8 01 and four zero octets, the number of
index entries and the data size, big-endian; 16-octet entries of tag, type, offset and count). OpenPGP
signatures are in tags 267 (DSA header), 268 (RSA header), 1002 (PGP: header and payload) and 1005 (GPG),
each one packet, and in tag 278 (OPENPGP, newer rpm source), a string array of base64 packets.

The signature says which algorithm made it, not the key's size or curve: those come from the signer's key
when the same scan finds it (by fingerprint or key ID), as pki.scan links them. Signatures are read, not
verified.
"""

from __future__ import annotations

import base64
import binascii
import re
import struct
from datetime import datetime, timezone
from pathlib import Path

from ..models import Finding
from . import openpgp

HASHES = {1: "MD5", 2: "SHA-1", 3: "RIPEMD-160", 8: "SHA-256", 9: "SHA-384", 10: "SHA-512", 11: "SHA-224",
          12: "SHA3-256", 14: "SHA3-512"}
WEAK = {"MD5", "SHA-1"}
TYPES = {0x00: "binary document", 0x01: "text document", 0x02: "standalone"}
# public-key algorithm IDs (openpgp.py's tables; Sequoia's PublicKeyAlgorithm)
ALGORITHMS = {1: "RSA", 3: "RSA", 17: "DSA", 19: "ECDSA", 22: "EdDSA", 27: "Ed25519", 28: "Ed448",
              30: "ML-DSA", 31: "ML-DSA", 32: "SLH-DSA", 33: "SLH-DSA", 34: "SLH-DSA"}
PARAMS = {30: "65+Ed25519", 31: "87+Ed448", 32: "SHAKE-128s", 33: "SHAKE-128f", 34: "SHAKE-256s"}
RESISTANT = {30, 31, 32, 33, 34}
RPM_LEAD = b"\xed\xab\xee\xdb"
RPM_HEADER = b"\x8e\xad\xe8\x01\x00\x00\x00\x00"
# what each tag signs; the tag's name is not the algorithm (rpm 4.18 puts EdDSA signatures in DSAHEADER)
RPM_TAGS = {267: "header", 268: "header", 1002: "header and payload", 1005: "header and payload", 278: "header"}
NAMES = {"inrelease", "release.gpg"}
SUFFIXES = {".sig", ".asc", ".gpg", ".rpm"}
_ARMOR = re.compile(rb"-----BEGIN PGP SIGNATURE-----\r?\n(.*?)-----END PGP SIGNATURE-----", re.S)
FIX = ("This signature was made with an RSA, DSA or elliptic-curve OpenPGP key, which a large quantum computer "
       "could forge. Plan to sign releases, repositories and packages with a post-quantum OpenPGP key (ML-DSA-65+"
       "Ed25519, draft-ietf-openpgp-pqc) once the tools that check your signatures support it, and publish the "
       "new key alongside the old one so users can move over.")
FIX_DIGEST = "This signature uses an MD5 or SHA-1 digest, which no longer resists collisions: sign again with SHA-256 or stronger."


def _areas(body: bytes, pos: int, width: int) -> tuple[list[tuple[int, bytes]], int]:
    """The subpackets of one area (RFC 9580 5.2.3.7) starting at pos, and the position after the area."""
    n = int.from_bytes(body[pos:pos + width], "big")
    i, end, out = pos + width, pos + width + n, []
    if end > len(body):
        raise ValueError("subpacket area longer than the packet")
    while i < end:
        o = body[i]
        if o < 192:
            ln, i = o, i + 1
        elif o < 255:
            ln, i = ((o - 192) << 8) + body[i + 1] + 192, i + 2
        else:
            ln, i = struct.unpack(">I", body[i + 1:i + 5])[0], i + 5
        if ln == 0 or i + ln > end:
            raise ValueError("bad subpacket")
        out.append((body[i] & 0x7F, body[i + 1:i + ln]))
        i += ln
    return out, end


def parse(body: bytes) -> dict | None:
    """One signature packet's body, or None if it is not one this reads."""
    try:
        version = body[0]
        if version == 3:
            if body[1] != 5:
                return None
            sigtype, created, issuer, pk, h = body[2], struct.unpack(">I", body[3:7])[0], body[7:15].hex().upper(), body[15], body[16]
            sub, fpr, expires = [], None, None
        elif version in (4, 6):
            sigtype, pk, h = body[1], body[2], body[3]
            width = 2 if version == 4 else 4
            hashed, pos = _areas(body, 4, width)
            unhashed, _ = _areas(body, pos, width)
            sub = hashed + unhashed
            first = {}
            for t, v in sub:
                first.setdefault(t, v)
            created = struct.unpack(">I", first[2])[0] if len(first.get(2, b"")) == 4 else None
            life = struct.unpack(">I", first[3])[0] if len(first.get(3, b"")) == 4 else 0
            expires = created + life if created is not None and life else None
            fp = first.get(33)
            fpr = fp[1:].hex().upper() if fp and len(fp) in (21, 33) else None
            issuer = first[16].hex().upper() if len(first.get(16, b"")) == 8 else None
            if issuer is None and fpr:
                issuer = fpr[-16:] if version == 4 else fpr[:16]  # RFC 9580 5.5.4: v4 key ID is the low 64 bits
        else:
            return None
    except (IndexError, ValueError, struct.error, KeyError):
        return None
    when = (lambda t: datetime.fromtimestamp(t, timezone.utc) if t is not None else None)
    return {"version": version, "type": sigtype, "pk": pk, "algorithm": ALGORITHMS.get(pk, f"public-key algorithm {pk}"),
            "params": PARAMS.get(pk), "hash": HASHES.get(h, f"hash algorithm {h}"), "created": when(created),
            "expires": when(expires), "issuer": issuer, "fingerprint": fpr}


def signatures(data: bytes) -> list[dict]:
    """The signature packets of a packet stream that holds no key (a detached signature): any other packet
    ends the run, so key files and their self-signatures are left to openpgp.py."""
    out = []
    for tag, body in openpgp.packets(data):
        if tag != 2:
            return out if tag in (4, 8, 11) else []  # one-pass, compressed or literal data: a signed message
        s = parse(body)
        if s:
            out.append(s)
    return out


def armored(raw: bytes) -> list[tuple[int, dict]]:
    """(line, signature) for each signature in each "BEGIN PGP SIGNATURE" block (detached or clearsigned)."""
    out = []
    for m in _ARMOR.finditer(raw):
        data = openpgp._armored(m.group(1))
        if data:
            line = raw.count(b"\n", 0, m.start()) + 1
            out += [(line, s) for s in signatures(data)]
    return out


def rpm(raw: bytes) -> list[tuple[str, dict]]:
    """(tag description, signature) for each OpenPGP signature in an RPM package's signature header."""
    if len(raw) < 96 + 16 or raw[:4] != RPM_LEAD or raw[96:104] != RPM_HEADER:
        return []
    count, size = struct.unpack(">II", raw[104:112])
    index, store = 112, 112 + 16 * count
    if count > 4096 or store + size > len(raw):
        return []
    out = []
    for n in range(count):
        tag, typ, off, cnt = struct.unpack(">IIiI", raw[index + 16 * n:index + 16 * n + 16])
        if tag not in RPM_TAGS or off < 0 or off >= size:
            continue
        data = raw[store + off:store + size]
        blobs = []
        if typ == 7:  # RPM_BIN_TYPE: cnt octets
            blobs = [data[:cnt]]
        elif typ in (6, 8) and tag == 278:  # RPM_STRING_ARRAY_TYPE: cnt NUL-terminated base64 strings
            for text in data.split(b"\0")[:cnt]:
                try:
                    blobs.append(base64.b64decode(text, validate=True))
                except (binascii.Error, ValueError):
                    continue
        for blob in blobs:
            out += [(f"{RPM_TAGS[tag]} (tag {tag})", s) for s in signatures(blob)]
    return out


def is_candidate(path: Path) -> bool:
    return path.name.lower() in NAMES or path.suffix.lower() in SUFFIXES


def read(raw: bytes) -> list[tuple[str | None, int | None, dict]]:
    """(where in the file, line, signature) for every signature this file holds."""
    if raw[:4] == RPM_LEAD:
        return [(where, None, s) for where, s in rpm(raw)]
    found = armored(raw)
    if found:
        return [(None, line, s) for line, s in found]
    return [(None, None, s) for s in signatures(raw)]


def scan_file(rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    out = []
    is_rpm = raw[:4] == RPM_LEAD
    for where, line, s in read(raw):
        what = f"RPM {where} signature" if is_rpm else "OpenPGP signature"
        kind = TYPES.get(s["type"], f"type 0x{s['type']:02x}")
        who = (f"issuer fingerprint {s['fingerprint']}" if s["fingerprint"]
               else f"issuer key ID {s['issuer']}" if s["issuer"] else "no issuer")
        text = (f"{what}: v{s['version']} {s['algorithm']}" + (f" {s['params']}" if s["params"] else "")
                + f", {s['hash']}; {kind}; {who}"
                + (f"; made {s['created'].date().isoformat()}" if s["created"] else "")
                + (f"; expires {s['expires'].date().isoformat()}" if s["expires"] else ""))
        base = {"module": "pki", "path": rel, "line": line, "confidence": "high", "file_sha384": file_sha,
                "in_tests": in_tests}
        out.append(Finding(rule_id="qr.sign.rpm" if is_rpm else "qr.sign.openpgp", algorithm=s["algorithm"],
                           primitive="signature", quantum_status="resistant" if s["pk"] in RESISTANT else
                           ("broken" if s["pk"] in ALGORITHMS else "unknown"), params=s["params"], fix_hint=FIX,
                           snippet=text, **base))
        if s["hash"] in WEAK:
            out.append(Finding(rule_id="qr.sign.weak-digest", algorithm=s["hash"], primitive="hash",
                               quantum_status="broken", params=None, fix_hint=FIX_DIGEST,
                               snippet=f"{what} uses a {s['hash']} digest; {who}", **base))
    return out
