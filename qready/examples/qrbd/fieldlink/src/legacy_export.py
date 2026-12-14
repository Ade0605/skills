"""Export to the 2019 ground station, which only verifies RSA. Retired with the station in 2029."""
from cryptography.hazmat.primitives.asymmetric import rsa


def export_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=3072)
