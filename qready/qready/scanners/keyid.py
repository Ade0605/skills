"""One identity for a public key whatever file format it was found in.

key_id is "sha256:" and the SHA-256 of the key's SubjectPublicKeyInfo DER (RFC 5280 4.1.2.7), the
encoding X.509 certificates use. The same RSA, DSA, elliptic-curve, Edwards or ML-DSA key therefore gets
the same key_id in a certificate, an SSH file, a JWK and an OpenPGP key. The scanners build the key from
its format's own fields with the cryptography library and never keep it; keys that have no SPKI encoding
there (ElGamal, the composite post-quantum OpenPGP keys, SLH-DSA) get none.
"""

from __future__ import annotations

import hashlib

from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import dsa, ec, ed448, ed25519, mldsa, rsa, x448, x25519

CURVES = {"secp256r1": ec.SECP256R1, "secp384r1": ec.SECP384R1, "secp521r1": ec.SECP521R1,
          "secp256k1": ec.SECP256K1, "brainpoolP256r1": ec.BrainpoolP256R1,
          "brainpoolP384r1": ec.BrainpoolP384R1, "brainpoolP512r1": ec.BrainpoolP512R1}
RAW = {"Ed25519": ed25519.Ed25519PublicKey, "Ed448": ed448.Ed448PublicKey,
       "X25519": x25519.X25519PublicKey, "X448": x448.X448PublicKey,
       "ML-DSA-44": mldsa.MLDSA44PublicKey, "ML-DSA-65": mldsa.MLDSA65PublicKey, "ML-DSA-87": mldsa.MLDSA87PublicKey}
ERRORS = (ValueError, TypeError, UnsupportedAlgorithm, OverflowError)


def of(key) -> str | None:
    if key is None:
        return None
    try:
        der = key.public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
    except ERRORS:
        return None
    return "sha256:" + hashlib.sha256(der).hexdigest()


def rsa_key(n: int, e: int):
    try:
        return rsa.RSAPublicNumbers(e, n).public_key()
    except ERRORS:
        return None


def dsa_key(p: int, q: int, g: int, y: int):
    try:
        return dsa.DSAPublicNumbers(y, dsa.DSAParameterNumbers(p, q, g)).public_key()
    except ERRORS:
        return None


def ec_point(curve: str, point: bytes):
    """A curve point in SEC 1 encoding (0x04 || x || y, or compressed)."""
    try:
        return ec.EllipticCurvePublicKey.from_encoded_point(CURVES[curve](), point)
    except (KeyError, *ERRORS):
        return None


def ec_xy(curve: str, x: int, y: int):
    try:
        return ec.EllipticCurvePublicNumbers(x, y, CURVES[curve]()).public_key()
    except (KeyError, *ERRORS):
        return None


def raw(name: str, data: bytes):
    try:
        return RAW[name].from_public_bytes(data)
    except (KeyError, *ERRORS):
        return None
