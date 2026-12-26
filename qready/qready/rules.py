"""Detection rules for the code scanner.

Every rule, whatever language it targets, maps a regular expression to one canonical
crypto record (algorithm, primitive, quantum status, fix hint). The platform only ever
sees canonical records, never scanner-specific output.

Primitive names follow CycloneDX 1.6 (pke, signature, key-agree, kem, hash,
block-cipher, other). Quantum status is one of: broken, weakened, resistant, unknown.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

PY = (".py",)
JAVA = (".java", ".kt", ".scala")
GO = (".go",)
C = (".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh")
JS = (".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx")
CS = (".cs",)
ANY = ("*",)

FIX_SIGN = "Plan migration to ML-DSA-65 (FIPS 204), run hybrid with the current algorithm during transition; use SLH-DSA (FIPS 205) for long-lived roots."
FIX_KEX = "Move key establishment to ML-KEM-768 (FIPS 203), hybrid with X25519 (X25519MLKEM768) during transition."
FIX_RSA_ENC = "Replace RSA key transport with ML-KEM-768 (FIPS 203) key establishment, hybrid during transition."
FIX_RSA_KEYGEN = "RSA is broken by a large quantum computer: move signatures to ML-DSA-65 and key establishment to ML-KEM-768."
FIX_EC_KEYGEN = "Elliptic-curve keys are broken by a large quantum computer: move signatures to ML-DSA-65 and key agreement to ML-KEM-768."
FIX_WEAK_HASH = ("Collisions are practical today, without a quantum computer: replace with SHA-384 or SHA3-384 "
                 "wherever it protects something (signatures, integrity checks, key derivation). For stored "
                 "passwords use a password-hashing function such as Argon2id, scrypt or PBKDF2, not any plain "
                 "hash. Used only as an identifier, such as a cache key or to find duplicate files, it carries "
                 "no cryptographic risk: mark it a false positive in review.")
FIX_SHA256 = "Acceptable for most uses; prefer SHA-384 or stronger for long-lived signatures and evidence."
FIX_AES128 = "Use AES-256 for data that must stay secret beyond the 2030s."
FIX_AES_UNKNOWN = "Confirm the key length; use AES-256 for data that must stay secret beyond the 2030s."
FIX_TLS = "Require TLS 1.3 and enable the hybrid X25519MLKEM768 key exchange."
FIX_TLS_NEGOTIATED = ("Negotiates the highest version both sides support. Python turns off SSL 2 and 3, but whether "
                      "TLS 1.0 and 1.1 can still be negotiated depends on the OpenSSL build and its configuration. "
                      "Use PROTOCOL_TLS_CLIENT or PROTOCOL_TLS_SERVER (PROTOCOL_TLS and PROTOCOL_SSLv23 are "
                      "deprecated), set minimum_version to TLSVersion.TLSv1_3 where peers allow, and enable the "
                      "hybrid X25519MLKEM768 key exchange.")
FIX_RC4 = ("Already broken without a quantum computer: RC4 output has exploitable biases and RFC 7465 "
           "prohibits it in TLS. Replace with AES-256-GCM or ChaCha20-Poly1305.")
FIX_DES = ("Already broken without a quantum computer: a 56-bit key can be searched exhaustively. "
           "Replace with AES-256-GCM.")
FIX_3DES = ("Already weak without a quantum computer: NIST disallowed Triple DES for encryption after 2023 "
            "(SP 800-131A Rev. 2), and its 64-bit block is open to Sweet32 attacks. Replace with AES-256-GCM.")
FIX_DSS = "DSA or ECDSA, depending on the key: both are broken by a large quantum computer. " + FIX_SIGN


def _pem(kind: str) -> str:
    # Built in pieces so this source file never contains a full PEM private-key header
    # (secret scanners such as Gitleaks would otherwise flag it).
    head = f"-----BEGIN {kind}PRIVATE"
    return head + " KEY-----"


FIX_KEY_IN_CODE = "Remove the key from source control, rotate it, and keep keys in an HSM or secrets manager."


@dataclass(frozen=True)
class Rule:
    id: str
    algorithm: str
    primitive: str
    status: str
    exts: tuple[str, ...]
    pattern: str
    fix: str
    confidence: str = "high"
    flags: int = 0
    regex: re.Pattern = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "regex", re.compile(self.pattern, self.flags))

    def applies_to(self, suffix: str) -> bool:
        return "*" in self.exts or suffix.lower() in self.exts


R = Rule

RULES: tuple[Rule, ...] = (
    # ---- Python (cryptography, PyCryptodome, hashlib, ssl) ----
    R("qr.py.rsa-keygen", "RSA", "pke", "broken", PY,
      r"\brsa\.generate_private_key\((?:[^)]*?key_size\s*=\s*(?:(?P<bits>\d+)|(?P<bitsvar>[A-Za-z_]\w*)))?", FIX_RSA_KEYGEN),
    R("qr.py.pycryptodome-rsa", "RSA", "pke", "broken", PY, r"\bRSA\.generate\(\s*(?P<bits>\d+)?", FIX_RSA_KEYGEN),
    R("qr.py.rsa-pkcs1v15", "RSA", "pke", "broken", PY, r"\bpadding\.PKCS1v15\(\)", FIX_RSA_ENC),
    R("qr.py.rsa-oaep", "RSA", "pke", "broken", PY, r"\bpadding\.OAEP\(", FIX_RSA_ENC),
    R("qr.py.rsa-pss", "RSA", "signature", "broken", PY, r"\bpadding\.PSS\(", FIX_SIGN),
    R("qr.py.ec-keygen", "ECC", "signature", "broken", PY,
      r"\bec\.generate_private_key\(\s*(?:curve\s*=\s*)?(?:\bec\.)?(?P<params>SECP\w+|BrainpoolP\w+)", FIX_EC_KEYGEN),
    # Keys built from their numbers (JWK and other key formats) or derived from a secret
    R("qr.py.rsa-numbers", "RSA", "pke", "broken", PY, r"\brsa\.RSAPrivateNumbers\(|\brsa\.RSAPublicNumbers\(", FIX_RSA_KEYGEN),
    R("qr.py.ec-numbers", "ECC", "signature", "broken", PY, r"\bec\.EllipticCurvePrivateNumbers\(|\bec\.EllipticCurvePublicNumbers\(",
      FIX_EC_KEYGEN),
    R("qr.py.ec-derive", "ECC", "signature", "broken", PY, r"\bec\.derive_private_key\(", FIX_EC_KEYGEN),
    # A curve object on its own (loading, deriving or checking keys) still means elliptic-curve keys.
    R("qr.py.ec-curve", "ECC", "signature", "broken", PY,
      r"\bec\.(?P<params>SECP\d+[RK]1|BrainpoolP\d+R1)\(\)", FIX_EC_KEYGEN, "medium"),
    R("qr.py.ecdsa", "ECDSA", "signature", "broken", PY, r"\bec\.ECDSA\(", FIX_SIGN),
    R("qr.py.ecdh", "ECDH", "key-agree", "broken", PY, r"\bec\.ECDH\(\)", FIX_KEX),
    R("qr.py.ed25519", "Ed25519", "signature", "broken", PY, r"\bEd25519PrivateKey\b", FIX_SIGN),
    R("qr.py.ed448", "Ed448", "signature", "broken", PY, r"\bEd448PrivateKey\b", FIX_SIGN),
    R("qr.py.x25519", "X25519", "key-agree", "broken", PY, r"\bX25519PrivateKey\b", FIX_KEX),
    R("qr.py.dh", "DH", "key-agree", "broken", PY, r"\bdh\.generate_parameters\(", FIX_KEX),
    R("qr.py.dsa", "DSA", "signature", "broken", PY, r"\bdsa\.generate_private_key\(", FIX_SIGN),
    R("qr.py.md5", "MD5", "hash", "broken", PY, r"\bhashlib\.md5\b|\bhashes\.MD5\(|\bMD5\.new\(", FIX_WEAK_HASH),
    R("qr.py.sha1", "SHA-1", "hash", "broken", PY, r"\bhashlib\.sha1\b|\bhashes\.SHA1\(|\bSHA1\.new\(", FIX_WEAK_HASH),
    R("qr.py.sha256", "SHA-256", "hash", "weakened", PY,
      r"\bhashlib\.sha256\b|\bhashes\.SHA256\(|\bSHA256\.new\(", FIX_SHA256, "medium"),
    R("qr.py.rc4", "RC4", "stream-cipher", "broken", PY, r"\balgorithms\.ARC4\(|\bARC4\.(?:new|ARC4Cipher)\(", FIX_RC4),
    R("qr.py.des", "DES", "block-cipher", "broken", PY, r"\bDES\.new\(", FIX_DES),
    R("qr.py.3des", "Triple DES", "block-cipher", "broken", PY, r"\balgorithms\.TripleDES\(|\bDES3\.new\(", FIX_3DES),
    # PyCryptodome (Crypto.* and Cryptodome.*)
    R("qr.py.pycryptodome-ecc", "ECC", "signature", "broken", PY, r"\bECC\.generate\(", FIX_EC_KEYGEN),
    R("qr.py.pycryptodome-dsa", "DSA", "signature", "broken", PY, r"\bDSA\.generate\(\s*(?P<bits>\d+)?", FIX_SIGN),
    R("qr.py.pycryptodome-rsa-cipher", "RSA", "pke", "broken", PY, r"\bPKCS1_OAEP\.new\(|\bPKCS1_v1_5\.new\(", FIX_RSA_KEYGEN),
    R("qr.py.pycryptodome-rsa-sig", "RSA", "signature", "broken", PY, r"\bpkcs1_15\.new\(|\bpss\.new\(", FIX_SIGN),
    R("qr.py.pycryptodome-dss", "ECDSA or DSA", "signature", "broken", PY, r"\bDSS\.new\(", FIX_DSS),
    R("qr.py.aes", "AES", "block-cipher", "weakened", PY, r"\balgorithms\.AES\(|\bAES\.new\(|\bAESGCM\(", FIX_AES_UNKNOWN, "medium"),
    R("qr.py.mlkem", "ML-KEM", "kem", "resistant", PY, r"\bMLKEM(?P<params>512|768|1024)(?:PrivateKey|PublicKey)\b", "No action: post-quantum key establishment."),
    R("qr.py.mldsa", "ML-DSA", "signature", "resistant", PY, r"\bMLDSA(?P<params>44|65|87)(?:PrivateKey|PublicKey)\b", "No action: post-quantum signature."),
    R("qr.py.legacy-tls", "TLS < 1.2", "other", "broken", PY,
      r"\bssl\.PROTOCOL_TLSv1\b|\bssl\.PROTOCOL_TLSv1_1\b|\bssl\.PROTOCOL_SSLv3\b|\bssl\.PROTOCOL_SSLv2\b"
      r"|\bTLSVersion\.TLSv1\b|\bTLSVersion\.TLSv1_1\b|\bTLSVersion\.SSLv3\b", FIX_TLS),
    # PROTOCOL_SSLv23 is an alias of PROTOCOL_TLS: it negotiates the highest version both sides
    # support, so it is not a pin to an old version. What it allows depends on OpenSSL's settings.
    R("qr.py.tls-negotiated", "TLS (version negotiated)", "other", "unknown", PY,
      r"\bssl\.PROTOCOL_SSLv23\b|\bssl\.PROTOCOL_TLS\b", FIX_TLS_NEGOTIATED, "medium"),

    # ---- Java / JVM (JCA) ----
    R("qr.java.rsa-keygen", "RSA", "pke", "broken", JAVA, r'\bKeyPairGenerator\.getInstance\(\s*"RSA"', FIX_RSA_KEYGEN),
    R("qr.java.ec-keygen", "ECC", "signature", "broken", JAVA, r'\bKeyPairGenerator\.getInstance\(\s*"(?:EC|ECDSA)"', FIX_EC_KEYGEN),
    R("qr.java.dsa-keygen", "DSA", "signature", "broken", JAVA, r'\bKeyPairGenerator\.getInstance\(\s*"DSA"', FIX_SIGN),
    R("qr.java.dh-keygen", "DH", "key-agree", "broken", JAVA, r'\bKeyPairGenerator\.getInstance\(\s*"(?:DH|DiffieHellman)"', FIX_KEX),
    R("qr.java.ecdh", "ECDH", "key-agree", "broken", JAVA, r'\bKeyAgreement\.getInstance\(\s*"(?:ECDH|X25519|XDH)"', FIX_KEX),
    R("qr.java.dh", "DH", "key-agree", "broken", JAVA, r'\bKeyAgreement\.getInstance\(\s*"(?:DH|DiffieHellman)"', FIX_KEX),
    R("qr.java.rsa-sig", "RSA", "signature", "broken", JAVA,
      r'\bSignature\.getInstance\(\s*"(?:[\w-]*with(?:RSA|RSA/PSS)|RSASSA-PSS)"', FIX_SIGN),
    R("qr.java.ecdsa-sig", "ECDSA", "signature", "broken", JAVA, r'\bSignature\.getInstance\(\s*"\w*withECDSA', FIX_SIGN),
    R("qr.java.dsa-sig", "DSA", "signature", "broken", JAVA, r'\bSignature\.getInstance\(\s*"\w*withDSA', FIX_SIGN),
    R("qr.java.eddsa-sig", "EdDSA", "signature", "broken", JAVA,
      r'\bSignature\.getInstance\(\s*"(?P<params>EdDSA|Ed25519|Ed448)"', FIX_SIGN),
    R("qr.java.eddsa-keygen", "EdDSA", "signature", "broken", JAVA,
      r'\bKeyPairGenerator\.getInstance\(\s*"(?P<params>EdDSA|Ed25519|Ed448)"', FIX_SIGN),
    R("qr.java.xdh-keygen", "X25519", "key-agree", "broken", JAVA,
      r'\bKeyPairGenerator\.getInstance\(\s*"(?P<params>XDH|X25519|X448)"', FIX_KEX),
    # Loading an existing key of a named type: the code holds and uses keys of that type.
    R("qr.java.rsa-keyfactory", "RSA", "pke", "broken", JAVA, r'\bKeyFactory\.getInstance\(\s*"RSA"', FIX_RSA_KEYGEN),
    R("qr.java.ec-keyfactory", "ECC", "signature", "broken", JAVA, r'\bKeyFactory\.getInstance\(\s*"EC"', FIX_EC_KEYGEN),
    R("qr.java.rc4", "RC4", "stream-cipher", "broken", JAVA, r'\bCipher\.getInstance\(\s*"(?:RC4|ARCFOUR)\b', FIX_RC4),
    R("qr.java.3des", "Triple DES", "block-cipher", "broken", JAVA,
      r'\b(?:Cipher|SecretKeyFactory|KeyGenerator)\.getInstance\(\s*"(?:DESede|TripleDES)\b', FIX_3DES),
    R("qr.java.des", "DES", "block-cipher", "broken", JAVA,
      r'\b(?:Cipher|SecretKeyFactory|KeyGenerator)\.getInstance\(\s*"DES(?:/|")', FIX_DES),
    R("qr.java.rsa-cipher", "RSA", "pke", "broken", JAVA, r'\bCipher\.getInstance\(\s*"RSA', FIX_RSA_ENC),
    R("qr.java.aes", "AES", "block-cipher", "weakened", JAVA, r'\bCipher\.getInstance\(\s*"AES', FIX_AES_UNKNOWN, "medium"),
    R("qr.java.md5", "MD5", "hash", "broken", JAVA, r'\bMessageDigest\.getInstance\(\s*"MD5"', FIX_WEAK_HASH),
    R("qr.java.sha1", "SHA-1", "hash", "broken", JAVA, r'\bMessageDigest\.getInstance\(\s*"SHA-?1"', FIX_WEAK_HASH),
    # A JCA signature name written anywhere else (a constant, a table, a name built from parts) is
    # passed to Signature.getInstance through code this scan cannot follow: medium confidence.
    R("qr.java.rsa-sig-name", "RSA", "signature", "broken", JAVA, r'"[\w-]*with(?:RSA(?:/PSS|andMGF1)?)"|"RSASSA-PSS"',
      FIX_SIGN, "medium"),
    R("qr.java.ecdsa-sig-name", "ECDSA", "signature", "broken", JAVA, r'"[\w-]*withECDSA(?:inP1363Format)?"', FIX_SIGN,
      "medium"),
    R("qr.java.dsa-sig-name", "DSA", "signature", "broken", JAVA, r'"[\w-]*withDSA"', FIX_SIGN, "medium"),

    # ---- Go ----
    R("qr.go.rsa-keygen", "RSA", "pke", "broken", GO, r"\brsa\.GenerateKey\([^,]+,\s*(?:(?P<bits>\d+)|(?P<bitsvar>[A-Za-z_]\w*))?", FIX_RSA_KEYGEN),
    R("qr.go.rsa-sign", "RSA", "signature", "broken", GO, r"\brsa\.(?:Sign|Verify)(?:PKCS1v15|PSS)\(", FIX_SIGN),
    R("qr.go.rsa-enc", "RSA", "pke", "broken", GO,
      r"\brsa\.(?:Encrypt(?:OAEP|PKCS1v15)|Decrypt(?:OAEP|PKCS1v15|PKCS1v15SessionKey))\(", FIX_RSA_ENC),
    R("qr.go.ecdsa", "ECDSA", "signature", "broken", GO,
      r"\becdsa\.(?:GenerateKey|Sign|SignASN1|Verify|VerifyASN1)\(", FIX_SIGN),
    R("qr.go.ed25519", "Ed25519", "signature", "broken", GO, r"\bed25519\.(?:GenerateKey|Sign|Verify|VerifyWithOptions)\(", FIX_SIGN),
    R("qr.go.x25519", "X25519", "key-agree", "broken", GO, r"\bcurve25519\.(?:X25519|ScalarBaseMult|ScalarMult)\(", FIX_KEX),
    R("qr.go.dsa", "DSA", "signature", "broken", GO, r"\bdsa\.(?:GenerateKey|GenerateParameters|Sign|Verify)\(", FIX_SIGN),
    R("qr.go.ecdh", "ECDH", "key-agree", "broken", GO, r"\becdh\.(?P<params>P256|P384|P521|X25519)\(\)", FIX_KEX),
    R("qr.go.md5", "MD5", "hash", "broken", GO, r'"crypto/md5"', FIX_WEAK_HASH),
    R("qr.go.sha1", "SHA-1", "hash", "broken", GO, r'"crypto/sha1"', FIX_WEAK_HASH),
    R("qr.go.mlkem", "ML-KEM", "kem", "resistant", GO, r"\bmlkem\.GenerateKey(?P<params>768|1024)\b", "No action: post-quantum key establishment."),
    R("qr.go.hybrid-tls", "X25519MLKEM768", "key-agree", "resistant", GO, r"\bX25519MLKEM768\b", "No action: hybrid post-quantum TLS key exchange."),
    R("qr.go.legacy-tls", "TLS < 1.2", "other", "broken", GO, r"\btls\.VersionTLS1[01]\b", FIX_TLS),

    # ---- C / C++ (OpenSSL) ----
    R("qr.c.rsa-keygen", "RSA", "pke", "broken", C, r"\bRSA_generate_key(?:_ex)?\s*\(", FIX_RSA_KEYGEN),
    R("qr.c.evp-rsa", "RSA", "pke", "broken", C, r"\bEVP_PKEY_RSA\b", FIX_RSA_KEYGEN),
    R("qr.c.evp-ec", "ECC", "signature", "broken", C, r"\bEVP_PKEY_EC\b|\bEC_KEY_new_by_curve_name\s*\(", FIX_EC_KEYGEN),
    R("qr.c.ecdsa", "ECDSA", "signature", "broken", C, r"\bECDSA_(?:do_)?sign\s*\(", FIX_SIGN),
    R("qr.c.dh", "DH", "key-agree", "broken", C, r"\bDH_generate_key\s*\(|\bEVP_PKEY_DH\b", FIX_KEX),
    R("qr.c.x25519", "X25519", "key-agree", "broken", C, r"\bEVP_PKEY_X25519\b", FIX_KEX),
    R("qr.c.ed25519", "Ed25519", "signature", "broken", C, r"\bEVP_PKEY_ED25519\b", FIX_SIGN),
    R("qr.c.md5", "MD5", "hash", "broken", C, r"\bMD5\s*\(|\bEVP_md5\s*\(", FIX_WEAK_HASH),
    R("qr.c.sha1", "SHA-1", "hash", "broken", C, r"\bSHA1\s*\(|\bEVP_sha1\s*\(", FIX_WEAK_HASH),
    R("qr.c.aes128", "AES-128", "block-cipher", "weakened", C, r"\bEVP_aes_128_\w+\s*\(", FIX_AES128),
    R("qr.c.aes256", "AES-256", "block-cipher", "resistant", C, r"\bEVP_aes_256_\w+\s*\(", "No action: AES-256 keeps adequate strength."),
    R("qr.c.mlkem", "ML-KEM", "kem", "resistant", C, r'"ML-KEM-(?P<params>512|768|1024)"', "No action: post-quantum key establishment."),
    R("qr.c.mldsa", "ML-DSA", "signature", "resistant", C, r'"ML-DSA-(?P<params>44|65|87)"', "No action: post-quantum signature."),

    # ---- JavaScript / TypeScript (Node crypto, WebCrypto) ----
    R("qr.js.keypair", "RSA", "pke", "broken", JS, r"generateKeyPair(?:Sync)?\(\s*['\"]rsa(?:-pss)?['\"]", FIX_RSA_KEYGEN),
    R("qr.js.ec-keypair", "ECC", "signature", "broken", JS, r"generateKeyPair(?:Sync)?\(\s*['\"]ec['\"]", FIX_EC_KEYGEN),
    R("qr.js.eddsa-keypair", "EdDSA", "signature", "broken", JS,
      r"generateKeyPair(?:Sync)?\(\s*['\"](?P<params>ed25519|ed448)['\"]", FIX_SIGN),
    R("qr.js.x25519", "X25519", "key-agree", "broken", JS, r"generateKeyPair(?:Sync)?\(\s*['\"](?:x25519|x448)['\"]", FIX_KEX),
    R("qr.js.ecdh", "ECDH", "key-agree", "broken", JS, r"\bcreateECDH\(|\bname:\s*[^,}\n]*?['\"]ECDH['\"]", FIX_KEX),
    R("qr.js.dh", "DH", "key-agree", "broken", JS, r"\bcreateDiffieHellman(?:Group)?\(", FIX_KEX),
    # WebCrypto algorithm objects: { name: "ECDSA", ... }, also when the name is chosen by a condition
    R("qr.js.webcrypto-rsa", "RSA", "pke", "broken", JS,
      r"\bname:\s*[^,}\n]*?['\"](?:RSA-OAEP|RSASSA-PKCS1-v1_5|RSA-PSS)['\"]", FIX_RSA_KEYGEN),
    R("qr.js.webcrypto-ecdsa", "ECDSA", "signature", "broken", JS, r"\bname:\s*[^,}\n]*?['\"]ECDSA['\"]", FIX_SIGN),
    R("qr.js.webcrypto-eddsa", "EdDSA", "signature", "broken", JS,
      r"\bname:\s*[^,}\n]*?['\"](?P<params>Ed25519|Ed448)['\"]", FIX_SIGN),
    R("qr.js.webcrypto-x25519", "X25519", "key-agree", "broken", JS,
      r"\bname:\s*[^,}\n]*?['\"](?P<params>X25519|X448)['\"]", FIX_KEX),
    R("qr.js.rsa-sign", "RSA", "signature", "broken", JS, r"\b(?:createSign|createVerify)\(\s*['\"]RSA-", FIX_SIGN),
    # Node's publicEncrypt family takes RSA keys only.
    R("qr.js.rsa-enc", "RSA", "pke", "broken", JS, r"\b(?:publicEncrypt|privateDecrypt|privateEncrypt|publicDecrypt)\(",
      FIX_RSA_ENC),
    R("qr.js.md5", "MD5", "hash", "broken", JS, r"\bcreateHash\(\s*['\"]md5['\"]", FIX_WEAK_HASH),
    R("qr.js.sha1", "SHA-1", "hash", "broken", JS, r"\bcreateHash\(\s*['\"]sha1['\"]", FIX_WEAK_HASH),

    # ---- C# / .NET ----
    R("qr.cs.rsa", "RSA", "pke", "broken", CS,
      r"\bRSA\.Create\(\s*(?P<bits>\d{3,5})?|\bnew\s+(?:RSACryptoServiceProvider|RSACng|RSAOpenSsl)\(\s*(?P<bits2>\d{3,5})?",
      FIX_RSA_KEYGEN),
    R("qr.cs.ecdsa", "ECDSA", "signature", "broken", CS, r"\bECDsa\.Create\(|\bnew\s+(?:ECDsaCng|ECDsaOpenSsl)\(", FIX_SIGN),
    R("qr.cs.ecdh", "ECDH", "key-agree", "broken", CS,
      r"\bECDiffieHellman\.Create\(|\bnew\s+(?:ECDiffieHellmanCng|ECDiffieHellmanOpenSsl)\(", FIX_KEX),
    R("qr.cs.dsa", "DSA", "signature", "broken", CS,
      r"\bDSA\.Create\(|\bnew\s+(?:DSACryptoServiceProvider|DSACng|DSAOpenSsl)\(|\.GetDSA(?:Private|Public)Key\(", FIX_SIGN),
    # The key of a certificate, and the RSA paddings, which only an RSA key takes.
    R("qr.cs.rsa-cert", "RSA", "pke", "broken", CS, r"\.GetRSA(?:Private|Public)Key\(", FIX_RSA_KEYGEN),
    R("qr.cs.ecdsa-cert", "ECDSA", "signature", "broken", CS, r"\.GetECDsa(?:Private|Public)Key\(", FIX_SIGN),
    R("qr.cs.rsa-sig", "RSA", "signature", "broken", CS, r"\bRSASignaturePadding\.(?:Pkcs1|Pss)\b", FIX_SIGN),
    R("qr.cs.rsa-enc", "RSA", "pke", "broken", CS, r"\bRSAEncryptionPadding\.(?:Pkcs1|Oaep\w*)\b", FIX_RSA_ENC),
    R("qr.cs.md5", "MD5", "hash", "broken", CS,
      r"\bMD5\.(?:Create|HashData)\(|\bnew\s+MD5CryptoServiceProvider\(", FIX_WEAK_HASH),
    R("qr.cs.sha1", "SHA-1", "hash", "broken", CS,
      r"\bSHA1\.(?:Create|HashData)\(|\bnew\s+(?:SHA1Managed|SHA1CryptoServiceProvider|SHA1Cng)\(", FIX_WEAK_HASH),

    # ---- Any text file: private keys committed to source ----
    R("qr.any.rsa-private-key", "RSA", "pke", "broken", ANY, _pem("RSA "), FIX_KEY_IN_CODE),
    R("qr.any.ec-private-key", "ECC", "signature", "broken", ANY, _pem("EC "), FIX_KEY_IN_CODE),
    R("qr.any.dsa-private-key", "DSA", "signature", "broken", ANY, _pem("DSA "), FIX_KEY_IN_CODE),
    R("qr.any.openssh-private-key", "SSH key (type unknown)", "signature", "unknown", ANY,
      _pem("OPENSSH "), FIX_KEY_IN_CODE, "medium"),
)


def by_id() -> dict[str, Rule]:
    return {r.id: r for r in RULES}
