"""DNSSEC keys and signatures in DNS master files: zone files (signed or not), BIND key files (K<zone>.+<alg>+<tag>.key
and .private), DS sets (dsset-<zone>.), and trust anchor files such as root.key and root.ds.

Records are read from master-file text (RFC 1035 5): comments after ";", records continued over lines in
parentheses, and a record with no owner name taking the owner of the one before. The record types read are
DNSKEY and CDNSKEY (flags, protocol 3, algorithm, public key in base64), DS and CDS (key tag, algorithm, digest
type, digest in hex) and RRSIG (type covered, algorithm, labels, original TTL, expiration, inception, key tag,
signer name, signature), in the field order RFC 4034 sections 2.2, 3.2 and 5.3 give and dnspython 2.9.2 reads.

A DNSKEY's public key is decoded by its algorithm, as dnspython's dnssecalgs decode it: RSA (1, 5, 7, 8, 10) as an
exponent length (one octet, or a zero then two octets), the exponent and the modulus; DSA (3, 6) as T, Q, P, G and
Y; ECDSA (13, 14) as the point's x and y; Ed25519 (15), Ed448 (16) and ML-DSA-44 (18) as the raw key. Its key tag is RFC 4034
appendix B's sum, which BIND writes in each key file's name. A DS or RRSIG names its key by owner, algorithm and key
tag, and is linked to the DNSKEY the same scan finds. A BIND .private file is reported by its Algorithm line only:
the key material is never read into a finding. Algorithm and DS digest numbers, names and usage recommendations
are IANA's registries (dated below); names in $ORIGIN, "@" and relative form are made absolute (RFC 1035 5.1).
"""

from __future__ import annotations

import base64
import binascii
import re
from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import dsa, ec, ed448, ed25519, mldsa

from ..models import Finding
from . import keyid

# IANA's "DNS Security Algorithm Numbers" registry (www.iana.org/assignments/dns-sec-alg-numbers, updated
# 2026-12-03): each algorithm's mnemonic and its "Use for DNSSEC Signing" recommendation.
REGISTRY_DATE = "2026-12-03"
ALGORITHMS = {1: "RSAMD5", 2: "DH", 3: "DSA", 5: "RSASHA1", 6: "DSA-NSEC3-SHA1", 7: "RSASHA1-NSEC3-SHA1",
              8: "RSASHA256", 10: "RSASHA512", 12: "ECC-GOST", 13: "ECDSAP256SHA256", 14: "ECDSAP384SHA384",
              15: "ED25519", 16: "ED448", 17: "SM2SM3", 18: "MLDSA44", 19: "MTLMLDSA44", 23: "ECC-GOST12"}
SIGNING_USE = {1: "MUST NOT", 3: "MUST NOT", 5: "MUST NOT", 6: "MUST NOT", 7: "MUST NOT", 8: "RECOMMENDED",
               10: "NOT RECOMMENDED", 12: "MUST NOT", 13: "RECOMMENDED", 14: "MAY", 15: "RECOMMENDED", 16: "MAY",
               17: "MAY", 18: "MAY", 19: "MAY", 23: "MAY"}
# 18 and 19 are registered from Internet-Drafts. Algorithm 18's key is the raw ML-DSA-44 public key, as dnspython
# 2.9.2 reads it (dns/dnssecalgs/mldsa.py); 19's (ML-DSA-44 with Merkle Tree Ladder mode) is not decoded here.
POST_QUANTUM = {18, 19}
# What a key of each algorithm is, for those not decoded here.
UNDECODED = {2: "Diffie-Hellman", 12: "GOST R 34.10-2001", 17: "SM2", 19: "MTL-ML-DSA-44", 23: "GOST R 34.10-2012"}
DRAFT = {18: "draft-westerbaan-dnssec-mldsa-03", 19: "draft-kaizer-dnsop-ml-dsa-mtl-dnssec-05"}
# Every other registered algorithm is RSA, DSA, Diffie-Hellman or elliptic-curve (ECDSA, EdDSA, GOST R 34.10, SM2).
# The hash each algorithm signs with, from its name; the DS digest types as dns.dnssectypes.DSDigest lists them.
SIG_HASH = {1: "MD5", 3: "SHA-1", 5: "SHA-1", 6: "SHA-1", 7: "SHA-1", 8: "SHA-256", 10: "SHA-512", 13: "SHA-256",
            14: "SHA-384"}
# IANA's DS "Digest Algorithms" registry (www.iana.org/assignments/ds-rr-types, updated 2026-01-13): name, digest
# length in bytes where it is checked, and "Use for DNSSEC Delegation".
DS_DIGESTS = {1: ("SHA-1", 20, "MUST NOT"), 2: ("SHA-256", 32, "RECOMMENDED"), 3: ("GOST R 34.11-94", 32, "MUST NOT"),
              4: ("SHA-384", 48, "MAY"), 5: ("GOST R 34.11-2012", None, "MAY"), 6: ("SM3", None, "MAY")}
WEAK = {"MD5", "SHA-1"}
RSA_ALGS = {1, 5, 7, 8, 10}
KEY_TYPES = {"DNSKEY", "CDNSKEY"}
DS_TYPES = {"DS", "CDS"}
CLASSES = {"IN", "CH", "HS", "CS"}

SUFFIXES = {".zone", ".signed", ".db", ".key", ".private", ".ds", ".dnskey", ".anchor", ".anchors"}
PREFIXES = ("db.", "dsset-", "keyset-", "trusted-key")
_BIND_KEY = re.compile(r"^K(.+)\+(\d{3})\+(\d{5})\.(key|private)$")
_TTL = re.compile(r"^\d+[smhdwSMHDW]?(\d+[smhdwSMHDW])*$")
_STAMP = re.compile(r"^\d{14}$")

FIX = ("This DNSSEC key signs with RSA, DSA, ECDSA, EdDSA, GOST or SM2, which a quantum computer could forge. Plan the zone's "
       "algorithm rollover: keep the key inventory and the parent's DS records current so a later rollover to a "
       "post-quantum algorithm, once one is assigned and supported by resolvers, is a routine change.")
FIX_PQ = ("This DNSSEC key uses a post-quantum algorithm that IANA registered from an Internet-Draft (ML-DSA-44, "
          "algorithm 18, or MTL-ML-DSA-44, algorithm 19). Check that the resolvers that must validate the zone support "
          "it, and keep a classical key or a fallback until they do.")
FIX_UNKNOWN = ("This DNSSEC record names an algorithm number IANA's registry does not assign. Find out what the "
               "zone signs with before planning its migration.")
FIX_PRIVATE = ("A DNSSEC private key is stored in this tree. Keep signing keys in a key store or HSM, out of the "
               "source tree; if this one was shared, roll the zone's key over and remove it.")
FIX_DIGEST = ("This DNSSEC record uses a SHA-1 or MD5 based algorithm or DS digest. IANA's registries say signing with "
              "RSAMD5, DSA, RSASHA1 and their NSEC3 variants, and SHA-1 DS records for delegation, MUST NOT be used "
              "(RFC 9905 deprecated RSASHA1 and RSASHA1-NSEC3-SHA1); move to a SHA-256 based algorithm and DS digest.")


def is_candidate(path: Path) -> bool:
    name = path.name.lower()
    return path.suffix.lower() in SUFFIXES or name.startswith(PREFIXES) or bool(_BIND_KEY.match(path.name))


def _records(text: str, origin: str | None = None):
    """(line, owner, type, fields) for each DNSKEY, CDNSKEY, DS, CDS and RRSIG record of a master file. Owner names
    are made absolute with $ORIGIN (RFC 1035 5.1: "@" is the origin, a name not ending in "." is relative to it);
    with no origin known, a relative name is kept as written."""
    owner = None
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        start, raw = i + 1, lines[i]
        line, depth = _strip(raw)
        while depth > 0 and i + 1 < len(lines):
            i += 1
            more, d = _strip(lines[i])
            line, depth = line + " " + more, depth + d
        i += 1
        tokens = line.replace("(", " ").replace(")", " ").split()
        if not tokens:
            continue
        if tokens[0].upper() == "$ORIGIN" and len(tokens) > 1:
            origin = _absolute(tokens[1], origin)
            continue
        if tokens[0].startswith("$"):
            continue
        if not raw[:1].isspace():
            owner, tokens = _absolute(tokens[0], origin), tokens[1:]
        while tokens and (_TTL.match(tokens[0]) or tokens[0].upper() in CLASSES):
            tokens = tokens[1:]
        if not tokens:
            continue
        rtype = tokens[0].upper()
        if rtype in KEY_TYPES | DS_TYPES | {"RRSIG"}:
            fields = tokens[1:]
            if rtype == "RRSIG" and len(fields) >= 8:
                fields[7] = _absolute(fields[7], origin)
            yield start, owner, rtype, fields


def _strip(line: str) -> tuple[str, int]:
    """The line without its comment, and how many more "(" than ")" it has, outside quoted strings."""
    out, depth, quoted, escaped = [], 0, False, False
    for c in line:
        if escaped:
            escaped = False
        elif c == "\\":
            escaped = True
        elif c == '"':
            quoted = not quoted
        elif not quoted:
            if c == ";":
                break
            depth += (c == "(") - (c == ")")
            if c in "()":
                out.append(" ")
                continue
        out.append(c)
    return "".join(out), depth


def _absolute(name: str, origin: str | None) -> str:
    if name == "@":
        return origin or "@"
    if name.endswith("."):
        return name.lower()
    if origin is None:
        return name.lower()
    return name.lower() + ("." + origin if origin != "." else ".")


def _b64(text: str) -> bytes | None:
    try:
        return base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        return None


def key_tag(flags: int, alg: int, key: bytes) -> int:
    """RFC 4034 appendix B; for algorithm 1, the modulus's octets just above its lowest one (appendix B.1)."""
    if alg == 1:
        return int.from_bytes(key[-3:-1], "big") if len(key) >= 3 else 0
    rdata = flags.to_bytes(2, "big") + bytes([3, alg]) + key
    ac = sum(b << 8 if n % 2 == 0 else b for n, b in enumerate(rdata))
    ac += (ac >> 16) & 0xFFFF
    return ac & 0xFFFF


def public_key(alg: int, key: bytes):
    """The public key a DNSKEY holds, or None when it cannot be decoded (or its algorithm has no decoder here)."""
    try:
        if alg in RSA_ALGS:
            n, pos = key[0], 1
            if n == 0:
                n, pos = int.from_bytes(key[1:3], "big"), 3
            e, mod = key[pos:pos + n], key[pos + n:]
            if not e or not mod:
                return None
            return keyid.rsa_key(int.from_bytes(mod, "big"), int.from_bytes(e, "big"))
        if alg in (3, 6):
            t = key[0]
            size = 64 + t * 8
            q, rest = key[1:21], key[21:]
            p, g, y = rest[:size], rest[size:2 * size], rest[2 * size:3 * size]
            if len(y) != size:
                return None
            params = dsa.DSAParameterNumbers(int.from_bytes(p, "big"), int.from_bytes(q, "big"), int.from_bytes(g, "big"))
            return dsa.DSAPublicNumbers(int.from_bytes(y, "big"), params).public_key()
        if alg in (13, 14):
            curve, size = (ec.SECP256R1(), 64) if alg == 13 else (ec.SECP384R1(), 96)
            return ec.EllipticCurvePublicKey.from_encoded_point(curve, b"\x04" + key) if len(key) == size else None
        if alg == 15:
            return ed25519.Ed25519PublicKey.from_public_bytes(key)
        if alg == 16:
            return ed448.Ed448PublicKey.from_public_bytes(key)
        if alg == 18:
            return mldsa.MLDSA44PublicKey.from_public_bytes(key)
    except (ValueError, IndexError, TypeError):
        return None
    return None


def _time(text: str) -> datetime | None:
    """An RRSIG time: YYYYMMDDHHmmSS (UTC), or seconds since 1970 (RFC 4034 3.2)."""
    try:
        if _STAMP.match(text):
            return datetime.strptime(text, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
        return datetime.fromtimestamp(int(text), tz=timezone.utc)
    except (ValueError, OverflowError, OSError):
        return None


def read(text: str, origin: str | None = None) -> dict:
    """The DNSKEYs, DS records and RRSIG summaries of a master file."""
    keys, ds, sigs = [], [], {}
    for line, owner, rtype, f in _records(text, origin):
        owner = owner or "?"
        if rtype in KEY_TYPES and len(f) >= 4 and f[0].isdigit() and f[1] == "3" and f[2].isdigit():
            flags, alg = int(f[0]), int(f[2])
            raw = _b64("".join(f[3:]))
            if raw is None:
                continue
            keys.append({"line": line, "owner": owner, "type": rtype, "flags": flags, "alg": alg,
                         "tag": key_tag(flags, alg, raw), "key": public_key(alg, raw)})
        elif rtype in DS_TYPES and len(f) >= 4 and all(x.isdigit() for x in f[:3]):
            digest = "".join(f[3:])
            dtype = int(f[2])
            ok = re.fullmatch(r"[0-9A-Fa-f]+", digest) is not None and \
                (DS_DIGESTS.get(dtype, (0, None))[1] is None or len(digest) == 2 * DS_DIGESTS[dtype][1])
            if ok:
                ds.append({"line": line, "owner": owner, "type": rtype, "tag": int(f[0]), "alg": int(f[1]),
                           "digest": dtype})
        elif rtype == "RRSIG" and len(f) >= 8 and f[1].isdigit() and f[6].isdigit():
            alg, tag, signer = int(f[1]), int(f[6]), f[7]
            expires, incepts = _time(f[4]), _time(f[5])
            s = sigs.setdefault((signer, alg, tag), {"line": line, "signer": signer, "alg": alg, "tag": tag,
                                                     "count": 0, "first": None, "last": None})
            s["count"] += 1
            if expires:
                s["first"] = min(filter(None, (s["first"], expires)))
                s["last"] = max(filter(None, (s["last"], expires)))
    return {"keys": keys, "ds": ds, "sigs": list(sigs.values())}


def _alg_text(alg: int) -> str:
    if alg not in ALGORITHMS:
        return f"algorithm {alg} (not assigned in IANA's registry)"
    text = f"algorithm {alg} {ALGORITHMS[alg]}" + (f" ({DRAFT[alg]}, an Internet-Draft)" if alg in DRAFT else "")
    if SIGNING_USE.get(alg) in ("MUST NOT", "NOT RECOMMENDED"):
        text += f" (IANA: signing {SIGNING_USE[alg]})"
    return text


def _fix(alg: int) -> str:
    return FIX_PQ if alg in POST_QUANTUM else FIX if alg in ALGORITHMS else FIX_UNKNOWN


def _alg_status(alg: int) -> str:
    """Every registered algorithm but the two ML-DSA ones is RSA, DSA, Diffie-Hellman or elliptic-curve, which Shor's
    algorithm breaks; an algorithm not registered is unknown."""
    return "resistant" if alg in POST_QUANTUM else "broken" if alg in ALGORITHMS else "unknown"


def _role(flags: int) -> str:
    parts = ["key-signing key (SEP)" if flags & 1 else "zone-signing key"] if flags & 256 else ["not a zone key"]
    if flags & 128:
        parts.append("revoked")
    return ", ".join(parts)


def _private_alg(text: str) -> int | None:
    m = re.search(r"^Algorithm:\s*(\d+)", text, re.M)
    return int(m.group(1)) if m and text.startswith("Private-key-format:") else None


def scan_file(path: Path, rel: str, raw: bytes, in_tests: bool, digest: str, as_of: datetime | None = None) -> list[Finding]:
    from .pki import _status
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return []
    base = {"module": "pki", "path": rel, "confidence": "high", "file_sha384": digest, "in_tests": in_tests}
    out = []
    m = _BIND_KEY.match(path.name)
    if path.suffix == ".private":
        alg = _private_alg(text)
        if alg is None:
            return []
        kid = algorithm = params = None
        sibling = path.with_suffix(".key")
        if sibling.is_file():
            try:
                found = read(sibling.read_text(encoding="utf-8"))["keys"]
            except (OSError, UnicodeDecodeError):
                found = []
            if found and found[0]["key"] is not None:
                kid = keyid.of(found[0]["key"])
                algorithm, _, params = _describe(found[0]["key"])
        if algorithm is None:
            algorithm = ALGORITHMS.get(alg, f"DNSSEC algorithm {alg}")
        tag = f", key tag {int(m.group(3))}" if m else ""
        out.append(Finding(rule_id="qr.dnssec.private-key", algorithm=algorithm, primitive="signature",
                           quantum_status=_status(algorithm) if kid else _alg_status(alg),
                           params=params, line=None, fix_hint=FIX_PRIVATE, key_id=kid,
                           snippet=f"BIND DNSSEC private key for {_absolute(m.group(1), '.') if m else '?'}: "
                                   f"{_alg_text(alg)}{tag}; only the Algorithm line is read", **base))
        return out
    found = read(text)
    for k in found["keys"]:
        key = k["key"]
        if key is not None:
            algorithm, primitive, params = _describe(key)
            status, kid = _status(algorithm), keyid.of(key)
        else:
            algorithm = UNDECODED.get(k["alg"]) or ALGORITHMS.get(k["alg"], f"DNSSEC algorithm {k['alg']}")
            primitive, params, kid = "signature", None, None
            status = _alg_status(k["alg"])
        text_ = (f"{k['type']} for {k['owner']}: {_role(k['flags'])} (flags {k['flags']}), {_alg_text(k['alg'])}, "
                 f"key tag {k['tag']}")
        if m and int(m.group(3)) != k["tag"]:
            text_ += f"; the file name says key tag {int(m.group(3))}"
        out.append(Finding(rule_id="qr.dnssec.dnskey", algorithm=algorithm, primitive=primitive, quantum_status=status,
                           params=params, line=k["line"], fix_hint=_fix(k["alg"]), key_id=kid, snippet=text_, **base))
        if SIG_HASH.get(k["alg"]) in WEAK:
            out.append(_weak(SIG_HASH[k["alg"]], k["line"], f"{k['type']} for {k['owner']} key tag {k['tag']} uses "
                             f"{ALGORITHMS[k['alg']]}", base))
    for d in found["ds"]:
        dname, _, use = DS_DIGESTS.get(d["digest"], (f"digest type {d['digest']}", None, None))
        out.append(Finding(rule_id="qr.dnssec.ds", algorithm=ALGORITHMS.get(d["alg"], f"DNSSEC algorithm {d['alg']}"),
                           primitive="signature", quantum_status=_alg_status(d["alg"]), params=None, line=d["line"], fix_hint=_fix(d["alg"]),
                           snippet=f"{d['type']} for {d['owner']}: key tag {d['tag']}, {_alg_text(d['alg'])}, "
                                   f"{dname} digest" + (f" (IANA: delegation use {use})" if use == "MUST NOT" else ""),
                           **base))
        if dname in WEAK:
            out.append(_weak(dname, d["line"], f"{d['type']} for {d['owner']} key tag {d['tag']} uses a {dname} digest",
                             base))
    now = as_of or datetime.now(timezone.utc)
    for s in found["sigs"]:
        window = ""
        if s["first"]:
            first, last = s["first"].strftime("%Y-%m-%dT%H:%M:%SZ"), s["last"].strftime("%Y-%m-%dT%H:%M:%SZ")
            window = f", expiring {first}" if first == last else f", expiring from {first} to {last}"
            if s["first"] < now:
                window += f"; {'all' if s['last'] < now else 'some'} already expired on {now.date().isoformat()}"
        out.append(Finding(rule_id="qr.dnssec.rrsig", algorithm=ALGORITHMS.get(s["alg"], f"DNSSEC algorithm {s['alg']}"),
                           primitive="signature", quantum_status=_alg_status(s["alg"]), params=None, line=s["line"], fix_hint=_fix(s["alg"]),
                           snippet=f"{s['count']} RRSIG{'s' if s['count'] > 1 else ''} by {s['signer']} key tag {s['tag']}, "
                                   f"{_alg_text(s['alg'])}{window}", **base))
    return out


def _weak(name: str, line: int, text: str, base: dict) -> Finding:
    return Finding(rule_id="qr.dnssec.weak-digest", algorithm=name, primitive="hash", quantum_status="broken",
                   params=None, line=line, fix_hint=FIX_DIGEST, snippet=text, **base)


def _describe(key):
    from .pki import _describe_key
    algorithm, primitive, params = _describe_key(key)
    return algorithm, "signature" if primitive == "pke" else primitive, params


def link(findings: list[Finding]) -> None:
    """Give each DS record and RRSIG summary the DNSKEY it names (owner, algorithm, key tag), when the scan found it."""
    keys = {}
    for f in findings:
        if f.rule_id == "qr.dnssec.dnskey" and f.snippet and f.key_id:
            m = re.match(r"^C?DNSKEY for (\S+): .*?algorithm (\d+) .*?key tag (\d+)", f.snippet)
            if m:
                keys.setdefault((m.group(1), int(m.group(2)), int(m.group(3))), f)
    for f in findings:
        if f.rule_id not in ("qr.dnssec.ds", "qr.dnssec.rrsig") or not f.snippet:
            continue
        if f.rule_id == "qr.dnssec.ds":
            m = re.match(r"^C?DS for (\S+): key tag (\d+), algorithm (\d+)", f.snippet)
            ref = (m.group(1), int(m.group(3)), int(m.group(2))) if m else None
        else:
            m = re.match(r"^\d+ RRSIGs? by (\S+) key tag (\d+), algorithm (\d+)", f.snippet)
            ref = (m.group(1), int(m.group(3)), int(m.group(2))) if m else None
        key = keys.get(ref) if ref else None
        if key is not None:
            f.key_id, f.algorithm, f.params, f.quantum_status = key.key_id, key.algorithm, key.params, key.quantum_status
            f.snippet += "; key found in this scan" + (f" ({key.path})" if key.path != f.path else "")
