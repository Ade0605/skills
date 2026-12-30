"""Java keystores (JKS, JCEKS) and PKCS#12 files, read without their passwords.

JKS and JCEKS are read as OpenJDK writes them (sun.security.provider.JavaKeyStore and
com.sun.crypto.provider.JceKeyStore): magic 0xFEEDFEED or 0xCECECECE, version 1 or 2, then entries of
tag 1 (a private key, encrypted, with its certificate chain in the clear), tag 2 (a trusted
certificate, in the clear) or tag 3 (JCEKS only: a secret key, a serialized javax.crypto.SealedObject,
skipped with a reader of the Java serialization stream format). The keystore's integrity digest needs
the password and is not checked.

PKCS#12 (RFC 7292) is walked as DER or BER: the unencrypted SafeContents are read (certificate bags,
unencrypted key bags, and the presence of shrouded key bags and secret bags); encrypted SafeContents
need the password, so a file whose certificates are all encrypted is reported as not opened. The MAC
is not checked. A shrouded key bag is tied to its certificate by their localKeyId, where that is in
the clear.

Certificates are reported as qr.pki.certificate. A private key is reported with the key_id and algorithm
of its certificate (its own bytes are encrypted, or never kept): an encrypted one, where keys are meant
to be kept, as qr.pki.keystore-key; an unencrypted PKCS#12 key bag, which is exposed, as qr.pki.private-key.
A store whose content cannot be read without its password is qr.pki.keystore-locked. Aliases and friendly
names are shown only if they hold no "@". Secret (symmetric) keys are counted in the snippet only.
"""

from __future__ import annotations

import hashlib
import struct
from pathlib import Path

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization

from ..models import Finding
from . import der, keyid

SUFFIXES = {".jks", ".jceks", ".keystore", ".truststore", ".ks", ".ts", ".p12", ".pfx"}
NAMES = {"cacerts", "jssecacerts", "keystore", "truststore"}
JKS_MAGIC, JCEKS_MAGIC = 0xFEEDFEED, 0xCECECECE
FIX_STORE_KEY = ("This keystore holds a private key: anyone with the file and its password can use the key, and "
                 "keystore passwords are often defaults. Keep keystores out of source control, rotate the key if "
                 "the file was shared, and plan its post-quantum replacement with the certificate.")
FIX_PLAIN_KEY = ("This PKCS#12 file holds a private key that is not encrypted: anyone who can read the file can use "
                 "it. Rotate the key and keep it in a password-protected store or a secrets manager.")
FIX_LOCKED = ("This PKCS#12 file's certificates are encrypted, so the scan cannot list them. Inventory it with "
              "its owner (keytool -list -v or openssl pkcs12 -info) and record what it holds.")

_P7_DATA, _P7_ENCRYPTED, _P7_ENVELOPED = "1.2.840.113549.1.7.1", "1.2.840.113549.1.7.6", "1.2.840.113549.1.7.3"
_BAG = "1.2.840.113549.1.12.10.1."
_KEY_BAG, _SHROUDED, _CERT_BAG, _SECRET_BAG, _SAFE_BAG = (_BAG + n for n in "12356")
_X509_CERT, _LOCAL_KEY_ID, _FRIENDLY_NAME = "1.2.840.113549.1.9.22.1", "1.2.840.113549.1.9.21", "1.2.840.113549.1.9.20"
_MAX_ENTRIES = 10000


def is_candidate(path: Path) -> bool:
    if path.suffix.lower() in SUFFIXES or path.name in NAMES:
        return True
    try:
        with path.open("rb") as fh:
            head = fh.read(12)
    except OSError:
        return False
    if len(head) >= 4 and struct.unpack(">I", head[:4])[0] in (JKS_MAGIC, JCEKS_MAGIC):
        return True
    # PKCS#12 by content: PFX ::= SEQUENCE { version INTEGER (3), authSafe SEQUENCE ... }, any length form
    if head[:1] != b"\x30" or len(head) < 8:
        return False
    n = head[1]
    i = 2 if n < 0x80 else (2 if n == 0x80 else 2 + (n & 0x7F))
    return head[i:i + 4] == b"\x02\x01\x03\x30"


def _shown(name: str | None) -> str | None:
    if not name or "@" in name:
        return None
    name = "".join(ch for ch in name if ch.isprintable() and ch != ":")[:64]
    return name or None


# ---- Java serialization: skip one object (java.io.ObjectStreamConstants) ----

class _Java:
    def __init__(self, data: bytes, pos: int):
        self.d, self.p, self.handles = data, pos, []

    def take(self, n: int) -> bytes:
        if self.p + n > len(self.d):
            raise ValueError("truncated serialization")
        b = self.d[self.p:self.p + n]
        self.p += n
        return b

    def u1(self) -> int:
        return self.take(1)[0]

    def u2(self) -> int:
        return struct.unpack(">H", self.take(2))[0]

    def i4(self) -> int:
        return struct.unpack(">i", self.take(4))[0]

    def utf(self) -> str:
        return self.take(self.u2()).decode("utf-8", "replace")

    def header(self):
        if self.take(4) != b"\xac\xed\x00\x05":
            raise ValueError("not a Java serialization stream")

    def content(self, depth: int = 0):
        if depth > 64:
            raise ValueError("serialization too deep")
        tc = self.u1()
        if tc == 0x70:  # TC_NULL
            return None
        if tc == 0x71:  # TC_REFERENCE
            h = self.i4() - 0x7E0000
            if not 0 <= h < len(self.handles):
                raise ValueError("bad handle")
            return self.handles[h]
        if tc == 0x72:  # TC_CLASSDESC
            return self._classdesc(depth)
        if tc == 0x7D:
            raise ValueError("proxy classes are not expected here")
        if tc == 0x73:  # TC_OBJECT
            desc = self.content(depth + 1)
            self.handles.append("object")
            chain = []
            while isinstance(desc, dict):
                chain.append(desc)
                desc = desc["super"]
            for cls in reversed(chain):  # superclass data first
                if cls["flags"] & 0x04:  # SC_EXTERNALIZABLE
                    if not cls["flags"] & 0x08:
                        raise ValueError("externalizable data without block data")
                    self._annotation(depth)
                    continue
                for code, ftype in cls["fields"]:
                    self._value(code, depth)
                if cls["flags"] & 0x01:  # SC_WRITE_METHOD: custom data follows, to TC_ENDBLOCKDATA
                    self._annotation(depth)
            return "object"
        if tc == 0x74:  # TC_STRING
            s = self.utf()
            self.handles.append(s)
            return s
        if tc == 0x7C:  # TC_LONGSTRING
            n = struct.unpack(">q", self.take(8))[0]
            s = self.take(n).decode("utf-8", "replace")
            self.handles.append(s)
            return s
        if tc == 0x75:  # TC_ARRAY
            desc = self.content(depth + 1)
            self.handles.append("array")
            n = self.i4()
            if not isinstance(desc, dict) or n < 0:
                raise ValueError("bad array")
            code = desc["name"][1:2]
            size = {"B": 1, "Z": 1, "C": 2, "S": 2, "I": 4, "F": 4, "J": 8, "D": 8}.get(code)
            if size:
                self.take(n * size)
            else:
                for _ in range(n):
                    self.content(depth + 1)
            return "array"
        if tc == 0x7E:  # TC_ENUM
            self.content(depth + 1)
            self.handles.append("enum")
            self.content(depth + 1)
            return "enum"
        if tc == 0x76:  # TC_CLASS
            self.content(depth + 1)
            self.handles.append("class")
            return "class"
        raise ValueError(f"unexpected serialization code {tc:#x}")

    def _classdesc(self, depth: int) -> dict:
        name = self.utf()
        self.take(8)  # serialVersionUID
        desc = {"name": name}
        self.handles.append(desc)
        desc["flags"] = self.u1()
        fields = []
        for _ in range(self.u2()):
            code = chr(self.u1())
            self.utf()  # field name
            ftype = self.content(depth + 1) if code in "L[" else None
            fields.append((code, ftype))
        desc["fields"] = fields
        self._annotation(depth)
        desc["super"] = self.content(depth + 1)
        return desc

    def _annotation(self, depth: int):
        while True:
            tc = self.d[self.p] if self.p < len(self.d) else None
            if tc is None:
                raise ValueError("truncated annotation")
            if tc == 0x78:  # TC_ENDBLOCKDATA
                self.p += 1
                return
            if tc == 0x77:  # TC_BLOCKDATA
                self.p += 1
                self.take(self.u1())
            elif tc == 0x7A:  # TC_BLOCKDATALONG
                self.p += 1
                self.take(self.i4())
            else:
                self.content(depth + 1)

    def _value(self, code: str, depth: int):
        size = {"B": 1, "Z": 1, "C": 2, "S": 2, "I": 4, "F": 4, "J": 8, "D": 8}.get(code)
        if size:
            self.take(size)
        elif code in "L[":
            self.content(depth + 1)
        else:
            raise ValueError(f"bad field type {code!r}")


# ---- JKS and JCEKS ----

def _java_store(raw: bytes) -> dict:
    """{"type", "entries": [(kind, alias, [cert DER, ...])], "secret": n, "complete": bool}"""
    r = _Java(raw, 0)
    magic, version = struct.unpack(">II", r.take(8))
    if magic not in (JKS_MAGIC, JCEKS_MAGIC) or version not in (1, 2):
        raise ValueError("not a Java keystore")
    kind = "JKS" if magic == JKS_MAGIC else "JCEKS"
    count = r.i4()
    if not 0 <= count <= _MAX_ENTRIES:
        raise ValueError("bad entry count")
    entries, secret, complete = [], 0, True

    def certs(n: int) -> list[bytes]:
        out = []
        for _ in range(n):
            ctype = r.utf() if version == 2 else "X.509"
            data = r.take(r.i4())
            if ctype == "X.509":
                out.append(data)
        return out

    for _ in range(count):
        tag = r.i4()
        alias = r.utf()
        r.take(8)  # creation date
        if tag == 1:
            r.take(r.i4())  # the protected private key: never kept
            n = r.i4()
            if not 0 <= n <= 100:
                raise ValueError("bad chain length")
            entries.append(("private", alias, certs(n)))
        elif tag == 2:
            entries.append(("trusted", alias, certs(1)))
        elif tag == 3 and kind == "JCEKS":
            secret += 1
            try:
                r.header()
                r.handles = []
                r.content()
            except ValueError:
                complete = False  # the rest of the store cannot be found without this entry's length
                break
        else:
            raise ValueError(f"unknown entry tag {tag}")
    return {"type": kind, "entries": entries, "secret": secret, "complete": complete}


# ---- PKCS#12 ----

def _attrs(data: bytes, tlv) -> dict:
    out = {}
    for attr in der.children(data, tlv):
        parts = der.children(data, attr)
        if len(parts) != 2 or parts[0].tag != der.OID:
            continue
        name = der.oid(data, parts[0])
        values = der.children(data, parts[1])
        if not values:
            continue
        v = values[0]
        if name == _LOCAL_KEY_ID and v.tag == der.OCTET_STRING:
            out["local_key_id"] = data[v.body:v.body_end]
        elif name == _FRIENDLY_NAME and v.tag == 0x1E:  # BMPString
            out["friendly_name"] = data[v.body:v.body_end].decode("utf-16-be", "replace")
    return out


def _bags(data: bytes, tlv, out: dict, depth: int = 0):
    if depth > 8:
        raise ValueError("bags nested too deeply")
    for bag in der.children(data, tlv):
        parts = der.children(data, bag)
        if len(parts) < 2 or parts[0].tag != der.OID or parts[1].tag != 0xA0:
            continue
        bag_id = der.oid(data, parts[0])
        value = der.children(data, parts[1])[0]
        attrs = _attrs(data, parts[2]) if len(parts) > 2 and parts[2].tag == der.SET else {}
        if bag_id == _CERT_BAG:
            cb = der.children(data, value)
            if len(cb) >= 2 and cb[0].tag == der.OID and der.oid(data, cb[0]) == _X509_CERT and cb[1].tag == 0xA0:
                out["certs"].append((der.octets(data, der.children(data, cb[1])[0]), attrs))
        elif bag_id == _KEY_BAG:
            out["keys"].append(("plain", data[value.start:value.end], attrs))
        elif bag_id == _SHROUDED:
            out["keys"].append(("shrouded", None, attrs))
        elif bag_id == _SECRET_BAG:
            out["secret"] += 1
        elif bag_id == _SAFE_BAG:
            _bags(data, value, out, depth + 1)


def _pkcs12(raw: bytes) -> dict:
    pfx = der.read(raw)
    if pfx.tag != der.SEQUENCE or pfx.end != len(raw):
        raise ValueError("not a PKCS#12 file")
    parts = der.children(raw, pfx)
    if len(parts) < 2 or parts[0].tag != der.INTEGER or raw[parts[0].body:parts[0].body_end] != b"\x03":
        raise ValueError("not a PKCS#12 v3 file")
    auth = der.children(raw, parts[1])
    if len(auth) != 2 or der.oid(raw, auth[0]) != _P7_DATA:
        raise ValueError("PKCS#12 public-key integrity mode is not read")
    safe = der.octets(raw, der.children(raw, auth[1])[0])
    out = {"certs": [], "keys": [], "secret": 0, "encrypted": 0}
    for info in der.children(safe, der.read(safe)):
        ci = der.children(safe, info)
        ctype = der.oid(safe, ci[0])
        if ctype == _P7_DATA and len(ci) > 1:
            contents = der.octets(safe, der.children(safe, ci[1])[0])
            _bags(contents, der.read(contents), out)
        elif ctype in (_P7_ENCRYPTED, _P7_ENVELOPED):
            out["encrypted"] += 1
    return out


def recognised(raw: bytes) -> bool:
    """A JKS or JCEKS keystore, or a PKCS#12 file this scanner reads: the firmware scanner leaves these alone."""
    if len(raw) >= 8 and struct.unpack(">I", raw[:4])[0] in (JKS_MAGIC, JCEKS_MAGIC):
        return True
    try:
        _pkcs12(raw)
        return True
    except (ValueError, IndexError):
        return False


# ---- findings ----

def _cert_finding(cert_der: bytes, where: str, base: dict) -> Finding | None:
    from .pki import FIX_CERT, _status, describe_certificate
    try:
        cert = x509.load_der_x509_certificate(cert_der)
    except ValueError:
        return None
    algorithm, primitive, params, kid = describe_certificate(cert)
    subject = cert.subject.rfc4514_string() or "(empty subject)"
    return Finding(rule_id="qr.pki.certificate", algorithm=algorithm, primitive=primitive,
                   quantum_status=_status(algorithm), params=params, fix_hint=FIX_CERT,
                   snippet=f"certificate in {where}: {subject}; signed with {cert.signature_algorithm_oid._name}; "
                           f"expires {cert.not_valid_after_utc.date().isoformat()}",
                   not_after=cert.not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"), key_id=kid, **base)


def _key_finding(cert_der: bytes | None, public, where: str, state: str, base: dict) -> Finding:
    from .pki import _describe_key, _status, describe_certificate
    algorithm, primitive, params, kid = "unknown", "other", None, None
    if cert_der is not None:
        try:
            algorithm, primitive, params, kid = describe_certificate(x509.load_der_x509_certificate(cert_der))
        except ValueError:
            pass
    elif public is not None:
        algorithm, primitive, params = _describe_key(public)
        kid = keyid.of(public)
    status = _status(algorithm) if algorithm != "unknown" else "unknown"
    plain = state.startswith("NOT")  # an unencrypted key is exposed; an encrypted one is where keys are kept
    return Finding(rule_id="qr.pki.private-key" if plain else "qr.pki.keystore-key", algorithm=algorithm,
                   primitive=primitive, quantum_status=status, params=params,
                   fix_hint=FIX_PLAIN_KEY if plain else FIX_STORE_KEY, key_id=kid,
                   snippet=f"private key ({state}) in {where}; its bytes are not kept", **base)


def scan_file(rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    base = {"module": "pki", "path": rel, "line": None, "confidence": "high", "file_sha384": file_sha,
            "in_tests": in_tests}
    out: list[Finding] = []
    seen: set[str] = set()

    def cert(d: bytes, where: str):
        fp = hashlib.sha256(d).hexdigest()
        if fp in seen:  # the same certificate in several chains of one store: once
            return
        seen.add(fp)
        f = _cert_finding(d, where, base)
        if f:
            out.append(f)

    if len(raw) >= 8 and struct.unpack(">I", raw[:4])[0] in (JKS_MAGIC, JCEKS_MAGIC):
        try:
            store = _java_store(raw)
        except (ValueError, struct.error):
            return []
        for n, (kind, alias, chain) in enumerate(store["entries"], 1):
            name = _shown(alias)
            where = f"{store['type']} entry {n}" + (f" ({name})" if name else "")
            if kind == "private":
                out.append(_key_finding(chain[0] if chain else None, None, where,
                                        "encrypted with its key password", base))
            for d in chain:
                cert(d, where)
        if not store["complete"]:
            out.append(Finding(rule_id="qr.pki.keystore-locked", algorithm="unread keystore entries", primitive="other",
                               quantum_status="unknown", params=None, fix_hint=FIX_LOCKED,
                               snippet=f"{store['type']} keystore: entries after a secret key could not be read", **base))
        return out

    try:
        p12 = _pkcs12(raw)
    except (ValueError, IndexError):
        return []
    by_key_id = {a["local_key_id"]: d for d, a in p12["certs"] if "local_key_id" in a}
    for n, (d, attrs) in enumerate(p12["certs"], 1):
        name = _shown(attrs.get("friendly_name"))
        cert(d, f"PKCS#12 certificate bag {n}" + (f" ({name})" if name else ""))
    for n, (state, body, attrs) in enumerate(p12["keys"], 1):
        name = _shown(attrs.get("friendly_name"))
        where = f"PKCS#12 key bag {n}" + (f" ({name})" if name else "")
        cert_der = by_key_id.get(attrs.get("local_key_id")) if attrs.get("local_key_id") else None
        public = None
        if state == "plain":
            try:  # an unencrypted key: parsed in memory only, for its public half
                public = serialization.load_der_private_key(body, password=None).public_key()
            except (ValueError, TypeError, UnsupportedAlgorithm):
                public = None
        out.append(_key_finding(cert_der if public is None else None, public, where,
                                "NOT encrypted" if state == "plain" else "encrypted with the file's password", base))
    if p12["encrypted"] and not p12["certs"]:
        out.append(Finding(rule_id="qr.pki.keystore-locked", algorithm="encrypted PKCS#12 content", primitive="other",
                           quantum_status="unknown", params=None, fix_hint=FIX_LOCKED,
                           snippet=f"PKCS#12 file: {p12['encrypted']} encrypted part(s), "
                                   f"{len(p12['keys'])} key bag(s) in the clear", **base))
    return out
