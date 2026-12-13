import hashlib
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa


def make_keys():
    signing = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    agreement = ec.generate_private_key(ec.SECP256R1())
    shared = agreement.exchange(ec.ECDH(), agreement.public_key())
    sealed = signing.public_key().encrypt(b"secret", padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    legacy = hashlib.md5(shared).hexdigest()
    return sealed, legacy
