from cryptography.hazmat.primitives.asymmetric import mldsa


def firmware_signer():
    return mldsa.MLDSA65PrivateKey.generate()
