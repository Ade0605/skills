"""Benchmark corpus. Lines tagged expect: must be found; nothing else may be.

Decoys in prose: rsa.generate_private_key(key_size=1024) and hashlib.md5 are mentioned here.
"""
import hashlib
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.mlkem import (
    MLKEM768PrivateKey,
    MLKEM768PublicKey,
)

KEY_BITS = 3072

# rsa.generate_private_key(public_exponent=65537, key_size=1024)  old code, commented out
HELP = "call rsa.generate_private_key(key_size=2048) to make a key"
MOCK_TARGET = "cryptography.hazmat.primitives.asymmetric.x25519.X25519PrivateKey.generate"
TEMPLATE = f"use {'ec.ECDH()'} for key agreement"


class MLKEM768X25519Suite:
    """Look-alike name: not an ML-KEM key."""


def fingerprint(data):
    return hashlib.md5(data).hexdigest()  # expect: qr.py.md5


def make_rsa():
    return rsa.generate_private_key(public_exponent=65537, key_size=KEY_BITS)  # expect: qr.py.rsa-keygen 3072


def make_weak_rsa():
    return rsa.generate_private_key(  # expect: qr.py.rsa-keygen 1024
        public_exponent=65537, key_size=1024,
    )


def agree(priv, peer):
    return priv.exchange(ec.ECDH(), peer)  # expect: qr.py.ecdh


def ephemeral():
    return X25519PrivateKey.generate()  # expect: qr.py.x25519


def is_x25519(key) -> bool:
    return isinstance(key, X25519PrivateKey)  # expect: qr.py.x25519 low


def load(blob: bytes) -> X25519PrivateKey:  # expect: qr.py.x25519 low
    return None


def decoys(myrsa, fake_ec):
    myrsa.generate_private_key(key_size=512)
    fake_ec.ECDH()
    return hashes.SHA3_256()
