"""FieldLink session keys: hybrid X25519 + ML-KEM-768, behind one agility interface."""
from cryptography.hazmat.primitives.asymmetric import mlkem, x25519


def new_session_keys():
    pq = mlkem.MLKEM768PrivateKey.generate()
    classical = x25519.X25519PrivateKey.generate()
    return pq, classical
