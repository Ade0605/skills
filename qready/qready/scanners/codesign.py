"""Code signatures: Authenticode on Windows PE files, and JAR signatures.

Authenticode is read as osslsigncode reads it (pe.c): the PE header at the offset in 0x3C, the
certificate table from data directory 4 (152 bytes after the "PE\\0\\0" signature, 168 for PE32+),
its WIN_CERTIFICATE entries (length, revision 0x0200, type 0x0002 PKCS_SIGNED_DATA, quadword
aligned), and in each a CMS SignedData (RFC 5652). Nested signatures (unsigned attribute
1.3.6.1.4.1.311.2.4.1) are read as signatures of their own. A timestamp is an RFC 3161 token
(1.3.6.1.4.1.311.3.3.1 in Authenticode, 1.2.840.113549.1.9.16.2.14 in JARs) or a PKCS#9
countersignature (1.2.840.113549.1.9.6).

A JAR is signed by META-INF/NAME.SF and its block file META-INF/NAME.RSA, .DSA or .EC (OpenJDK's
SignatureFileVerifier): the block is a CMS SignedData. Its extension does not name the algorithm
(EdDSA blocks are .EC, and any other algorithm, ML-DSA included, is .DSA), so the signer's
certificate does.

Each signature is reported with its signer's key, digest, certificate expiry and timestamp. Signatures
are read, not verified: the scan says what a file is signed with, not whether the signature holds.
"""

from __future__ import annotations

import re
import struct

from cryptography import x509
from cryptography.x509.oid import ExtensionOID

from ..models import Finding
from . import der

SIGNED_DATA = "1.2.840.113549.1.7.2"
SPC_INDIRECT_DATA = "1.3.6.1.4.1.311.2.1.4"
NESTED = "1.3.6.1.4.1.311.2.4.1"
RFC3161_MS = "1.3.6.1.4.1.311.3.3.1"
RFC3161_CMS = "1.2.840.113549.1.9.16.2.14"
COUNTERSIGNATURE = "1.2.840.113549.1.9.6"
# digest OIDs (RFC 3279, RFC 5754, NIST CSOR hashAlgs 2.16.840.1.101.3.4.2)
DIGESTS = {"1.2.840.113549.2.5": "MD5", "1.3.14.3.2.26": "SHA-1", "2.16.840.1.101.3.4.2.1": "SHA-256",
           "2.16.840.1.101.3.4.2.2": "SHA-384", "2.16.840.1.101.3.4.2.3": "SHA-512",
           "2.16.840.1.101.3.4.2.4": "SHA-224", "2.16.840.1.101.3.4.2.8": "SHA3-256",
           "2.16.840.1.101.3.4.2.9": "SHA3-384", "2.16.840.1.101.3.4.2.10": "SHA3-512",
           "2.16.840.1.101.3.4.2.11": "SHAKE128", "2.16.840.1.101.3.4.2.12": "SHAKE256"}
WEAK_DIGESTS = {"MD5", "SHA-1"}
JAR_BLOCK = re.compile(r"^META-INF/([^/]+)\.(RSA|DSA|EC)$")
FIX_SIGN = ("A signature made with an RSA or elliptic-curve key can be forged once a large quantum computer exists, "
            "and signed software and firmware are trusted for as long as they are installed. Plan to sign releases "
            "with ML-DSA (FIPS 204) or a stateful hash-based scheme (LMS or XMSS, NIST SP 800-208) as the platforms "
            "that check your signatures accept them, and timestamp every signature.")
FIX_SIGN_DIGEST = ("This signature's digest is MD5 or SHA-1, which no longer resist collisions: sign again with "
                   "SHA-256 or stronger.")
MAX_NESTING = 4


def pe_signature_span(data: bytes) -> tuple[int, int] | None:
    """(offset, length) of a PE file's certificate table, or None."""
    if len(data) < 64 or data[:2] != b"MZ":
        return None
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if pe < 44 or pe + 176 > len(data) or data[pe:pe + 4] != b"PE\0\0":
        return None
    magic = struct.unpack_from("<H", data, pe + 24)[0]
    if magic not in (0x10B, 0x20B):
        return None
    at = pe + 152 + (16 if magic == 0x20B else 0)
    if at + 8 > len(data):
        return None
    pos, size = struct.unpack_from("<II", data, at)
    if pos == 0 or size == 0 or pos >= len(data) or pos + size > len(data) or pos < pe + 160:
        return None
    return pos, size


def _cms_blobs_in_table(table: bytes) -> list[bytes]:
    out, pos = [], 0
    while pos + 8 <= len(table):
        length, revision, ctype = struct.unpack_from("<IHH", table, pos)
        if length < 8 or pos + length > len(table):
            break
        if revision == 0x0200 and ctype == 0x0002:
            out.append(table[pos + 8:pos + length])
        pos += length + (-length % 8)
    return out


def _attributes(data: bytes, tlv: der.TLV) -> list[tuple[str, list[der.TLV]]]:
    out = []
    for attr in der.children(data, tlv):
        parts = der.children(data, attr)
        if len(parts) == 2 and parts[0].tag == der.OID and parts[1].tag == der.SET:
            out.append((der.oid(data, parts[0]), der.children(data, parts[1])))
    return out


def _signer_cert(data: bytes, sid: der.TLV, certs: list[x509.Certificate]) -> x509.Certificate | None:
    if sid.tag == der.SEQUENCE:  # IssuerAndSerialNumber
        issuer, serial = der.children(data, sid)[:2]
        issuer_der = data[issuer.start:issuer.end]
        number = int.from_bytes(data[serial.body:serial.body_end], "big", signed=True)
        for c in certs:
            if c.serial_number == number and c.issuer.public_bytes() == issuer_der:
                return c
    elif sid.tag == 0x80:  # [0] SubjectKeyIdentifier
        ski = data[sid.body:sid.body_end]
        for c in certs:
            try:
                if c.extensions.get_extension_for_oid(ExtensionOID.SUBJECT_KEY_IDENTIFIER).value.digest == ski:
                    return c
            except x509.ExtensionNotFound:
                continue
    return None


def signed_data(blob: bytes, depth: int = 0) -> list[dict]:
    """The signatures in a CMS ContentInfo holding SignedData: one per SignerInfo, then nested ones."""
    if depth > MAX_NESTING:
        return []
    ci = der.read(blob)
    parts = der.children(blob, ci)
    if len(parts) < 2 or der.oid(blob, parts[0]) != SIGNED_DATA:
        raise ValueError("not CMS SignedData")
    sd = der.children(blob, der.children(blob, parts[1])[0])
    certs, signer_infos = [], []
    content_digest = None
    try:  # Authenticode: SpcIndirectDataContent's DigestInfo holds the digest of the file itself
        eci = der.children(blob, sd[2])
        if der.oid(blob, eci[0]) == SPC_INDIRECT_DATA and len(eci) > 1:
            body = der.children(blob, der.children(blob, eci[1])[0])
            alg = der.children(blob, der.children(blob, body[1])[0])[0]
            oid = der.oid(blob, alg)
            content_digest = DIGESTS.get(oid, f"digest OID {oid}")
    except (ValueError, IndexError):
        content_digest = None
    for item in sd[3:]:
        if item.tag == 0xA0:  # [0] IMPLICIT CertificateSet
            for c in der.children(blob, item):
                if c.tag == der.SEQUENCE:
                    try:
                        certs.append(x509.load_der_x509_certificate(blob[c.start:c.end]))
                    except ValueError:
                        pass
        elif item.tag == der.SET:
            signer_infos = der.children(blob, item)
    out, nested = [], []
    for si in signer_infos:
        f = der.children(blob, si)
        sid, digest_alg = f[1], f[2]
        i = 3
        if i < len(f) and f[i].tag == 0xA0:
            i += 1  # signed attributes
        unsigned = f[i + 2] if i + 2 < len(f) and f[i + 2].tag == 0xA1 else None
        digest_oid = der.oid(blob, der.children(blob, digest_alg)[0])
        sig = {"digest": DIGESTS.get(digest_oid, f"digest OID {digest_oid}"), "signer": _signer_cert(blob, sid, certs),
               "timestamp": None, "nested": depth > 0, "content_digest": content_digest}
        for oid, values in (_attributes(blob, unsigned) if unsigned else []):
            if oid in (RFC3161_MS, RFC3161_CMS) and values:
                try:
                    tsa = signed_data(blob[values[0].start:values[0].end], MAX_NESTING)  # no nesting below a token
                    sig["timestamp"] = ("RFC 3161", tsa[0]["signer"] if tsa else None)
                except (ValueError, IndexError):
                    sig["timestamp"] = ("RFC 3161", None)
            elif oid == COUNTERSIGNATURE and values:
                cs = der.children(blob, values[0])
                sig["timestamp"] = ("countersignature", _signer_cert(blob, cs[1], certs) if len(cs) > 1 else None)
            elif oid == NESTED:
                for v in values:
                    try:
                        nested += signed_data(blob[v.start:v.end], depth + 1)
                    except (ValueError, IndexError):
                        continue
        out.append(sig)
    return out + nested


def authenticode(data: bytes) -> list[dict]:
    span = pe_signature_span(data)
    if not span:
        return []
    out = []
    for cms in _cms_blobs_in_table(data[span[0]:span[0] + span[1]]):
        try:
            out += signed_data(cms)
        except (ValueError, IndexError):
            continue
    return out


def catalog(data: bytes) -> list[dict]:
    """A Windows catalog (.cat) file: a CMS SignedData whose content is a certificate trust list."""
    try:
        return signed_data(data[:der.read(data).end])
    except (ValueError, IndexError):
        return []


_SF_DIGEST = re.compile(r"^([A-Za-z0-9-]+?)-Digest(?:-Manifest)?:", re.M)
_DIGEST_NAMES = {"SHA": "SHA-1", "SHA1": "SHA-1", "SHA-1": "SHA-1", "MD5": "MD5", "SHA-224": "SHA-224",
                 "SHA-256": "SHA-256", "SHA-384": "SHA-384", "SHA-512": "SHA-512", "SHA256": "SHA-256",
                 "SHA384": "SHA-384", "SHA512": "SHA-512", "SHA3-256": "SHA3-256", "SHA3-384": "SHA3-384",
                 "SHA3-512": "SHA3-512"}


def _sf_digest(sf: bytes) -> str | None:
    """The digest the .SF file records the manifest with: its NAME-Digest-Manifest header, as OpenJDK's
    JarSigner writes it, or in a file without one, the first per-entry NAME-Digest."""
    text = sf.decode("utf-8", "replace")
    m = _SF_DIGEST.search(text)  # the main section, which holds NAME-Digest-Manifest, comes first
    if not m:
        return None
    return _DIGEST_NAMES.get(m.group(1).upper(), m.group(1))


def jar(members: dict[str, bytes]) -> list[tuple[str, list[dict]]]:
    """(block file name, its signatures) for each signature block whose .SF file is in the JAR. Each
    signature also carries the manifest digest of its .SF file: the digest that covers the JAR's files."""
    out = []
    for name in sorted(members):
        m = JAR_BLOCK.match(name)
        sf = f"META-INF/{m.group(1)}.SF" if m else None
        if not m or sf not in members:
            continue
        try:
            sigs = signed_data(members[name])
        except (ValueError, IndexError):
            continue
        for sig in sigs:
            sig["content_digest"] = _sf_digest(members[sf])
        out.append((name, sigs))
    return out


# APK Signature Schemes v2, v3 and v3.1, as AOSP's apksig 35.0.2 reads them (ApkUtilsLite.findApkSigningBlock,
# ApkSigningBlockUtilsLite.findApkSignatureSchemeBlock, V2SchemeVerifier, V3SchemeVerifier): an "APK Sig Block 42"
# block just before the ZIP central directory, holding (uint64 length, uint32 ID, value) pairs.
APK_MAGIC = b"APK Sig Block 42"
APK_SCHEMES = {0x7109871A: "APK Signature Scheme v2", 0xF05368C0: "APK Signature Scheme v3",
               0x1B93AD61: "APK Signature Scheme v3.1"}
PROOF_OF_ROTATION = 0x3BA06F8C
# SignatureAlgorithm.java: (signature, digest of the content); 0x0301 is DSA or deterministic DSA, both SHA-256
APK_ALGORITHMS = {0x0101: ("RSASSA-PSS", "SHA-256"), 0x0102: ("RSASSA-PSS", "SHA-512"),
                  0x0103: ("RSASSA-PKCS1-v1_5", "SHA-256"), 0x0104: ("RSASSA-PKCS1-v1_5", "SHA-512"),
                  0x0201: ("ECDSA", "SHA-256"), 0x0202: ("ECDSA", "SHA-512"), 0x0301: ("DSA", "SHA-256"),
                  0x0421: ("RSASSA-PKCS1-v1_5", "SHA-256 verity"), 0x0423: ("ECDSA", "SHA-256 verity"),
                  0x0425: ("DSA", "SHA-256 verity")}


def _prefixed(buf: bytes, pos: int) -> tuple[bytes, int]:
    """A uint32-length-prefixed field at pos, and the position after it."""
    if pos + 4 > len(buf):
        raise ValueError("truncated length")
    n = struct.unpack_from("<I", buf, pos)[0]
    if pos + 4 + n > len(buf):
        raise ValueError("field longer than its buffer")
    return buf[pos + 4:pos + 4 + n], pos + 4 + n


def _items(buf: bytes) -> list[bytes]:
    out, pos = [], 0
    while pos < len(buf):
        item, pos = _prefixed(buf, pos)
        out.append(item)
    return out


def apk_signing_block(data: bytes) -> dict[int, bytes] | None:
    """The APK Signing Block's (ID, value) pairs, or None when the ZIP file has none."""
    eocd = data.rfind(b"PK\x05\x06", max(0, len(data) - 22 - 65535))
    if eocd < 0 or eocd + 22 > len(data):
        return None
    cd_size, cd_offset = struct.unpack_from("<II", data, eocd + 12)
    if cd_offset + cd_size != eocd or cd_offset < 32 or data[cd_offset - 16:cd_offset] != APK_MAGIC:
        return None
    size = struct.unpack_from("<Q", data, cd_offset - 24)[0]
    start = cd_offset - (size + 8)
    if size < 24 or start < 0 or struct.unpack_from("<Q", data, start)[0] != size:
        return None
    pairs, pos, end, out = data[start + 8:cd_offset - 24], 0, cd_offset - 24 - (start + 8), {}
    while pos < end:
        if pos + 12 > end:
            return None
        length = struct.unpack_from("<Q", pairs, pos)[0]
        if length < 4 or pos + 8 + length > end:
            return None
        out.setdefault(struct.unpack_from("<I", pairs, pos + 8)[0], pairs[pos + 12:pos + 8 + length])
        pos += 8 + length
    return out


def apk(data: bytes) -> list[tuple[str, list[dict]]]:
    """(scheme, its signers) for each APK Signature Scheme block in the file. A signer's certificate is the first
    in its signed data, as apksig takes it."""
    block = apk_signing_block(data)
    out = []
    for scheme_id, name in APK_SCHEMES.items():
        if not block or scheme_id not in block:
            continue
        sigs = []
        try:
            for signer in _items(_prefixed(block[scheme_id], 0)[0]):
                signed, pos = _prefixed(signer, 0)
                sdk = struct.unpack_from("<ii", signer, pos) if scheme_id != 0x7109871A else None
                pos += 8 if sdk else 0
                algorithms = [struct.unpack_from("<I", a, 0)[0] for a in _items(_prefixed(signer, pos)[0])]
                _digests, p = _prefixed(signed, 0)
                certs, p = _prefixed(signed, p)
                if sdk:
                    p += 8
                attrs = _items(_prefixed(signed, p)[0]) if p < len(signed) else []
                cert_list = _items(certs)
                try:
                    cert = x509.load_der_x509_certificate(cert_list[0]) if cert_list else None
                except ValueError:
                    cert = None
                names = [APK_ALGORITHMS.get(a, (f"algorithm 0x{a:04x}", None)) for a in algorithms]
                sigs.append({"signer": cert, "digest": ", ".join(sorted({d for _, d in names if d})) or "unknown",
                             "algorithms": [f"{sig} with {d}" if d else sig for sig, d in names],
                             "sdk": tuple(sdk) if sdk else None, "timestamp": None, "nested": False,
                             "rotation": any(len(a) >= 4 and struct.unpack_from("<I", a, 0)[0] == PROOF_OF_ROTATION
                                             for a in attrs)})
        except (ValueError, struct.error):
            pass
        if sigs:
            out.append((name, sigs))
    return out


FIX_APK = ("Android associates an app with its signing certificate, and allows an update signed with a new certificate "
           "only when the APK's v3 signing-certificate lineage (proof of rotation) links the two (apksig's "
           "SigningCertificateLineage). The key is RSA, ECDSA or DSA, the only algorithms AOSP's apksig 35.0.2 knows, "
           "and can be forged once a large quantum computer exists. Keep it in a hardware-backed store, sign with "
           "v3 so the app can rotate to a new key, and plan to rotate to a post-quantum algorithm when Android "
           "supports one.")


def apk_v4(data: bytes) -> list[dict]:
    """The signers of an APK Signature Scheme v4 file (NAME.apk.idsig), as apksig's V4Signature reads it: int32
    version 2, the hashing info and the signing info, each length-prefixed. The signing info is one SigningInfo
    (APK digest, certificate, additional data, public key, int32 algorithm ID, signature), then optional
    SigningInfoBlocks (int32 block ID, a length-prefixed SigningInfo)."""
    def info(buf: bytes) -> dict:
        _digest, pos = _prefixed(buf, 0)
        cert_der, pos = _prefixed(buf, pos)
        _extra, pos = _prefixed(buf, pos)
        _key, pos = _prefixed(buf, pos)
        algorithm = struct.unpack_from("<I", buf, pos)[0]
        sig, d = APK_ALGORITHMS.get(algorithm, (f"algorithm 0x{algorithm:04x}", None))
        try:
            cert = x509.load_der_x509_certificate(cert_der)
        except ValueError:
            cert = None
        return {"signer": cert, "digest": d or "unknown", "algorithms": [f"{sig} with {d}" if d else sig],
                "sdk": None, "timestamp": None, "nested": False, "rotation": False}
    try:
        if len(data) < 12 or struct.unpack_from("<i", data, 0)[0] != 2:
            return []
        _hashing, pos = _prefixed(data, 4)
        signing, _ = _prefixed(data, pos)
        out = [info(signing)]
        pos = 0  # the end of the first SigningInfo
        for _ in range(4):
            _, pos = _prefixed(signing, pos)
        pos += 4
        _, pos = _prefixed(signing, pos)
        while pos + 8 <= len(signing):
            block, pos = _prefixed(signing, pos + 4)
            out.append(info(block))
        return out
    except (ValueError, struct.error):
        return []


# AOSP's test signing keys, whose private keys are published with the Android source
# (build/target/product/security/NAME.pk8): key IDs of NAME.x509.pem, the same in the aosp-mirror/platform_build
# repository (master) and in Ubuntu's android-platform-build 10.0.0+r36 source.
AOSP_TEST_KEYS = {
    "sha256:ef57b690165cb561b5026922c00d2d6574e8b184fa7d161e076f06e06e6d35db": "testkey",
    "sha256:3d3df7dc9bf26e02d4cd76256d41d45e41a4dedebe7feb95c40e3697681be8a7": "platform",
    "sha256:2b59625f19b7d0d143a69fb7a02d42b151480ddfe60b0572070ac24afca212a0": "shared",
    "sha256:091377d6fd00e4e217b750571d45cbe1a32c7fa74075138fc529fdf162b5416f": "media",
    "sha256:7bfcc5541e9f18e3738b1d5fa0b8524d44bac99424cfdcc6594d9386d4daaf15": "networkstack",
}
FIX_TEST_KEY = ("This APK is signed with one of AOSP's test keys, whose private key is published with the Android source "
                "(build/target/product/security). Anyone can sign an app with it, so a signature by it proves nothing "
                "about who made the app. That is expected of test builds; a build that is shipped or installed outside "
                "testing must be signed with a key of your own.")


def findings(where: str, kind: str, sigs: list[dict], digest: str, snippets: bool, in_tests: bool) -> list[Finding]:
    from .pki import _status, describe_certificate
    is_apk = kind.startswith("APK")
    rule = "qr.sign.apk" if is_apk else "qr.sign.jar" if kind.startswith("JAR") else "qr.sign.authenticode"
    out = []
    for n, s in enumerate(sigs, 1):
        cert = s["signer"]
        if cert is not None:
            algorithm, primitive, params, kid = describe_certificate(cert)
            who = cert.subject.rfc4514_string() or "(empty subject)"
            expires = cert.not_valid_after_utc
        else:
            algorithm, primitive, params, kid, who, expires = "unknown signer key", "signature", None, None, "an unlisted signer", None
        if is_apk:
            stamp = None  # APK signatures carry no timestamp, and apksigner does not check certificate dates
        elif s["timestamp"]:
            how, tsa = s["timestamp"]
            if tsa is not None:
                a, _, p, _ = describe_certificate(tsa)
                stamp = f"timestamped ({how}; timestamp authority key {a}-{p})" if p else f"timestamped ({how}; timestamp authority key {a})"
            else:
                stamp = f"timestamped ({how})"
        else:
            stamp = "not timestamped: the signature stops being valid when the signer's certificate expires"
        what = "manifest" if "JAR" in kind else "file"
        if s.get("algorithms"):
            digests = "signed with " + ", ".join(s["algorithms"])
        elif s.get("content_digest"):
            digests = f"{s['content_digest']} {what} digest, {s['digest']} signature digest"
        else:
            digests = f"{s['digest']} digest"
        extra = ""
        if s.get("sdk"):
            lo, hi = s["sdk"]
            extra += (f"; declared for Android API levels {lo} to {hi}" if hi != 0x7FFFFFFF
                      else f"; declared for Android API level {lo} and later")
        if s.get("rotation"):
            extra += "; carries a proof of key rotation"
        text = (f"{kind} signature {n}{' (nested)' if s['nested'] else ''} by {who}; {digests}"
                + (f"; {stamp}" if stamp else "") + extra
                + (f"; signer certificate expires {expires.date().isoformat()}" if expires else ""))
        base = {"module": "binary", "path": where, "line": None, "confidence": "high", "file_sha384": digest,
                "in_tests": in_tests}
        out.append(Finding(rule_id=rule, algorithm=algorithm, primitive=primitive,
                           quantum_status=_status(algorithm) if cert is not None else "unknown", params=params,
                           fix_hint=FIX_APK if is_apk else FIX_SIGN, snippet=text if snippets else None, key_id=kid,
                           not_after=expires.strftime("%Y-%m-%dT%H:%M:%SZ") if expires else None, **base))
        if is_apk and kid in AOSP_TEST_KEYS:
            out.append(Finding(rule_id="qr.sign.apk-test-key", algorithm=algorithm, primitive=primitive,
                               quantum_status=_status(algorithm), params=params, fix_hint=FIX_TEST_KEY, key_id=kid,
                               snippet=(f"{kind} signature {n} uses the AOSP {AOSP_TEST_KEYS[kid]} key"
                                        if snippets else None), **base))
        for weak in sorted({d for d in (s["digest"], s.get("content_digest")) if d in WEAK_DIGESTS}):
            out.append(Finding(rule_id="qr.sign.weak-digest", algorithm=weak, primitive="hash",
                               quantum_status="broken", params=None, fix_hint=FIX_SIGN_DIGEST,
                               snippet=f"{kind} signature {n} uses a {weak} digest" if snippets else None, **base))
    return out
