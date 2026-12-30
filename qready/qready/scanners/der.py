"""A minimal ASN.1 DER/BER reader: enough to walk PKCS#12 files and certificate structures.

Definite lengths (DER) and indefinite lengths (BER, as some PKCS#12 exporters write) are both read;
a constructed OCTET STRING (BER) is read as the concatenation of its parts. Nothing is decoded that
is not asked for, and malformed input raises ValueError.
"""

from __future__ import annotations

from dataclasses import dataclass

SEQUENCE, SET, OCTET_STRING, OID, INTEGER, BIT_STRING = 0x30, 0x31, 0x04, 0x06, 0x02, 0x03
MAX_DEPTH = 32


@dataclass(frozen=True)
class TLV:
    tag: int          # the identifier octet (single-octet tags only)
    start: int        # where the TLV starts
    body: int         # where the content starts
    body_end: int     # where the content ends (before the end-of-contents octets, if indefinite)
    end: int          # where the TLV ends

    @property
    def constructed(self) -> bool:
        return bool(self.tag & 0x20)


def read(data: bytes, pos: int = 0, depth: int = 0) -> TLV:
    if depth > MAX_DEPTH:
        raise ValueError("too deeply nested")
    if pos + 2 > len(data):
        raise ValueError("truncated")
    tag = data[pos]
    if tag & 0x1F == 0x1F:
        raise ValueError("multi-octet tags are not used here")
    n = data[pos + 1]
    i = pos + 2
    if n == 0x80:  # indefinite length: constructed only, ends with 00 00
        if not tag & 0x20:
            raise ValueError("indefinite length on a primitive")
        j = i
        while True:
            if j + 2 > len(data):
                raise ValueError("unterminated indefinite length")
            if data[j] == 0 and data[j + 1] == 0:
                return TLV(tag, pos, i, j, j + 2)
            j = read(data, j, depth + 1).end
    if n & 0x80:
        k = n & 0x7F
        if k == 0 or k > 4 or i + k > len(data):
            raise ValueError("bad length")
        length = int.from_bytes(data[i:i + k], "big")
        i += k
    else:
        length = n
    if i + length > len(data):
        raise ValueError("truncated")
    return TLV(tag, pos, i, i + length, i + length)


def children(data: bytes, tlv: TLV, depth: int = 0) -> list[TLV]:
    out, pos = [], tlv.body
    while pos < tlv.body_end:
        child = read(data, pos, depth + 1)
        out.append(child)
        pos = child.end
    if pos != tlv.body_end:
        raise ValueError("children overrun")
    return out


def octets(data: bytes, tlv: TLV, depth: int = 0) -> bytes:
    """An OCTET STRING's bytes, primitive or constructed (BER)."""
    if tlv.tag == OCTET_STRING:
        return data[tlv.body:tlv.body_end]
    if tlv.tag == OCTET_STRING | 0x20:
        if depth > MAX_DEPTH:
            raise ValueError("too deeply nested")
        return b"".join(octets(data, c, depth + 1) for c in children(data, tlv, depth))
    raise ValueError(f"not an OCTET STRING: tag {tlv.tag:#x}")


def oid(data: bytes, tlv: TLV) -> str:
    if tlv.tag != OID:
        raise ValueError("not an OID")
    raw = data[tlv.body:tlv.body_end]
    if not raw:
        raise ValueError("empty OID")
    if raw[-1] & 0x80:
        raise ValueError("unterminated OID")
    subids, value = [], 0
    for b in raw:
        value = (value << 7) | (b & 0x7F)
        if not b & 0x80:
            subids.append(value)
            value = 0
    first = min(subids[0] // 40, 2)  # X.690 8.19.4: the first two arcs share one subidentifier
    return ".".join(map(str, [first, subids[0] - 40 * first] + subids[1:]))


def certificate_spki(cert_der: bytes) -> bytes:
    """The SubjectPublicKeyInfo DER of an X.509 certificate (RFC 5280 4.1), whatever its key type."""
    cert = read(cert_der)
    tbs = children(cert_der, cert)[0]
    fields = children(cert_der, tbs)
    i = 1 if fields and fields[0].tag == 0xA0 else 0  # [0] version is optional
    spki = fields[i + 5]  # serialNumber, signature, issuer, validity, subject, subjectPublicKeyInfo
    if spki.tag != SEQUENCE:
        raise ValueError("no SubjectPublicKeyInfo")
    return cert_der[spki.start:spki.end]
