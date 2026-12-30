"""JSON Web Keys: JWK and JWK Set files (RFC 7517), for example .well-known/jwks.json.

A key counts only if it is a JSON object with a known "kty" and the members that type requires, decoded
from base64url without padding (RFC 7515 2). The size comes from the key material, never from "alg"
or "kid":

* RSA: the bit length of the modulus "n" (RFC 7518 6.3).
* EC: the curve "crv" (P-256, P-384, P-521 in RFC 7518 6.2; secp256k1 in RFC 8812); "x" and "y" must
  have that curve's coordinate length.
* OKP: Ed25519, Ed448, X25519 or X448 (RFC 8037), "x" of that curve's key length.
* AKP: an ML-DSA key, "alg" ML-DSA-44, -65 or -87 with "pub" of that parameter set's public key size
  (FIPS 204 table 2), as the jwcrypto library implements the AKP key type. Post-quantum.
* A key under "epk" is a JWE ephemeral public key, used for ECDH-ES key agreement (RFC 7518 4.6.1.1).
* oct: a symmetric key "k". Its presence in a file is the finding: a shared secret in a repository.

Any key holding private material ("d", "priv" or an oct "k") is reported as an exposed private key, to
rotate; its value is never copied. A key that appears more than once in a file is reported once, as
private if any copy holds private material. The evidence is the key type, size, "alg", "use" and "kid"
(cut to 40 characters, and left out if it holds an @, as an email address would), and the RFC 7638 thumbprint (SHA-256, base64url), so the same key can be matched
elsewhere. RFC 7638 thumbprint members: RSA e, kty, n; EC crv, kty, x, y; OKP crv, kty, x (RFC 8037);
AKP alg, kty, pub (as jwcrypto computes it). A symmetric (oct) key gets none: its thumbprint is a hash
of the secret, which a weak secret could be guessed from.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
from pathlib import Path

from ..models import Finding
from . import keyid

SUFFIXES = {".json", ".jwk", ".jwks"}
FIX_JWK = ("Token signing and encryption keys published as JWKs use RSA or elliptic curves, broken by a large "
           "quantum computer. Plan for ML-DSA (FIPS 204) signing keys, publish both during the transition, and "
           "keep keys rotated so the change of algorithm is a routine rotation.")
FIX_SECRET = ("Private key material is in this file: anyone who can read the repository can sign or decrypt as "
              "this key. Rotate the key now and keep private keys in a secrets store, not in files.")
_EC = {"P-256": ("secp256r1", 32), "P-384": ("secp384r1", 48), "P-521": ("secp521r1", 66), "secp256k1": ("secp256k1", 32)}
_OKP = {"Ed25519": ("Ed25519", 32, "signature"), "Ed448": ("Ed448", 57, "signature"),
        "X25519": ("X25519", 32, "key-agree"), "X448": ("X448", 56, "key-agree")}
_MLDSA = {"ML-DSA-44": 1312, "ML-DSA-65": 1952, "ML-DSA-87": 2592}  # public key bytes, FIPS 204 table 2
_MAX_KEYS = 200


def b64url(v) -> bytes | None:
    if not isinstance(v, str) or not v or "=" in v:
        return None
    try:
        return base64.urlsafe_b64decode(v + "=" * (-len(v) % 4))
    except (binascii.Error, ValueError):
        return None


_MEMBERS = {"RSA": ("e", "kty", "n"), "EC": ("crv", "kty", "x", "y"), "OKP": ("crv", "kty", "x"),
            "oct": ("k", "kty"), "AKP": ("alg", "kty", "pub")}


def _canonical(k: dict) -> str | None:
    """The key's required public members, as RFC 7638 orders them: what makes two copies the same key."""
    members = _MEMBERS.get(k.get("kty"))
    if not members or not all(isinstance(k.get(m), str) for m in members):
        return None
    return json.dumps({m: k[m] for m in members}, separators=(",", ":"), sort_keys=True, ensure_ascii=False)


def thumbprint(k: dict) -> str | None:
    canon = _canonical(k)
    if canon is None:
        return None
    return base64.urlsafe_b64encode(hashlib.sha256(canon.encode()).digest()).decode().rstrip("=")


def key_id(k: dict) -> str | None:
    """The key's SPKI identity (scanners/keyid.py), from its JWK members."""
    num = lambda v: int.from_bytes(b64url(v), "big")  # noqa: E731  (describe() has checked the members)
    kty = k.get("kty")
    if kty == "RSA":
        return keyid.of(keyid.rsa_key(num(k["n"]), num(k["e"])))
    if kty == "EC":
        return keyid.of(keyid.ec_xy(_EC[k["crv"]][0], num(k["x"]), num(k["y"])))
    if kty == "OKP":
        return keyid.of(keyid.raw(k["crv"], b64url(k["x"])))
    if kty == "AKP":
        return keyid.of(keyid.raw(k["alg"], b64url(k["pub"])))
    return None  # oct: a shared secret, not a public key


def _primitive(k: dict, default: str, member: str | None = None) -> str:
    if member == "epk":  # a JWE ephemeral public key, used only for ECDH-ES key agreement (RFC 7518 4.6.1.1)
        return "key-agree"
    alg = k.get("alg") if isinstance(k.get("alg"), str) else ""
    if alg.startswith(("RSA-OAEP", "RSA1_5")):
        return "pke"
    if alg.startswith("ECDH-ES"):
        return "key-agree"
    if k.get("use") == "enc" and default == "signature":
        return "pke" if k.get("kty") == "RSA" else "key-agree"
    return default


def describe(k: dict, member: str | None = None) -> dict | None:
    """{algorithm, params, primitive, status, private} for one JWK, or None if it is not a well-formed key."""
    kty = k.get("kty")
    if kty == "RSA":
        n, e = b64url(k.get("n")), b64url(k.get("e"))
        if not n or not e:
            return None
        bits = int.from_bytes(n, "big").bit_length()
        return {"algorithm": "RSA", "params": str(bits), "primitive": _primitive(k, "signature", member), "status": "broken",
                "private": "d" in k}
    if kty == "EC":
        if k.get("crv") not in _EC:
            return None
        curve, size = _EC[k["crv"]]
        x, y = b64url(k.get("x")), b64url(k.get("y"))
        if not x or not y or len(x) != size or len(y) != size:
            return None
        prim = _primitive(k, "signature", member)
        return {"algorithm": "ECDSA" if prim == "signature" else "ECDH", "params": curve, "primitive": prim,
                "status": "broken", "private": "d" in k}
    if kty == "OKP":
        if k.get("crv") not in _OKP:
            return None
        name, size, prim = _OKP[k["crv"]]
        x = b64url(k.get("x"))
        if not x or len(x) != size:
            return None
        return {"algorithm": name, "params": None, "primitive": prim, "status": "broken", "private": "d" in k}
    if kty == "AKP":
        alg, pub = k.get("alg"), b64url(k.get("pub"))
        if alg not in _MLDSA or not pub or len(pub) != _MLDSA[alg]:
            return None
        return {"algorithm": "ML-DSA", "params": alg.rsplit("-", 1)[1], "primitive": "signature",
                "status": "resistant", "private": "priv" in k}
    if kty == "oct":
        key = b64url(k.get("k"))
        if not key:
            return None
        return {"algorithm": f"symmetric key ({len(key) * 8} bits)", "params": None, "primitive": "other",
                "status": "unknown", "private": True}
    return None


def _keys(doc, member=None, depth=0):
    """(key, the member name it sits under) for every object with a string "kty", in a JWK, a JWK Set or a
    document that embeds them."""
    if depth > 8:
        return
    if isinstance(doc, dict):
        if isinstance(doc.get("kty"), str):
            yield doc, member
            return
        for name, v in doc.items():
            yield from _keys(v, name, depth + 1)
    elif isinstance(doc, list):
        for v in doc:
            yield from _keys(v, member, depth + 1)


def _line(text: str, k: dict) -> int | None:
    """The line where this key's identifying member appears, best effort."""
    for member in ("n", "x", "pub", "k"):
        v = k.get(member)
        if isinstance(v, str) and len(v) >= 16:
            i = text.find(v[:32])
            if i >= 0:
                return text.count("\n", 0, i) + 1
    return None


def scan_file(rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    if b'"kty"' not in raw:
        return []
    try:
        text = raw.decode("utf-8")
        doc = json.loads(text)
    except (UnicodeDecodeError, ValueError):
        return []
    seen: dict[str, tuple[dict, dict]] = {}  # one finding per key: the same key may appear more than once
    for n, (k, member) in enumerate(_keys(doc)):
        if n >= _MAX_KEYS:
            break
        d = describe(k, member)
        if not d:
            continue
        ident = _canonical(k) or f"#{n}"
        if ident in seen:
            old_k, old_d = seen[ident]
            if d["private"] and not old_d["private"]:
                seen[ident] = (dict(old_k, **{m: k[m] for m in ("d", "priv") if m in k}), dict(old_d, private=True))
            continue
        seen[ident] = (k, d)
    out = []
    for k, d in seen.values():
        size = {"RSA": f" {d['params']} bits", "ML-DSA": f" ML-DSA-{d['params']}"}.get(
            d["algorithm"], f" {d['params']}" if d["params"] else "")
        extra = "; ".join(f"{m} {str(k[m])[:40]}" for m in ("alg", "use", "kid")
                          if isinstance(k.get(m), str) and not (m == "kid" and "@" in k[m]))  # a kid can be an email
        tp = thumbprint(k) if k["kty"] != "oct" else None  # an oct thumbprint hashes the secret itself
        what = "JWK with PRIVATE key material (value not copied)" if d["private"] else "JWK public key"
        out.append(Finding(
            rule_id="qr.jwk.private-key" if d["private"] else "qr.jwk.public-key", module="pki",
            algorithm=d["algorithm"], primitive=d["primitive"], quantum_status=d["status"], params=d["params"],
            path=rel, line=_line(text, k), confidence="high", key_id=key_id(k),
            fix_hint=FIX_SECRET if d["private"] else FIX_JWK, file_sha384=file_sha,
            snippet=f"{what}: {k['kty']}{size}" + (f"; {extra}" if extra else "") + (f"; thumbprint {tp}" if tp else ""),
            in_tests=in_tests))
    return out
