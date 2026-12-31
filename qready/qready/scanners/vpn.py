"""VPN configuration: strongSwan (swanctl.conf and the legacy ipsec.conf) and WireGuard.

IPsec. An IKE connection's key exchange is what someone recording the traffic today needs to break later, so each
connection's IKE proposals are read as strongSwan reads them (strongSwan master, 2026-12-11):
- proposals are separated by commas and their algorithm keywords by dashes (proposal.c,
  proposal_create_from_string_unchecked); keywords are matched exactly, as in proposal_keywords_static.txt, the
  list below; "default", in any case, stands for strongSwan's default proposals (vici_config.c);
- "ke1_" to "ke7_" before a key exchange keyword makes it an additional key exchange (RFC 9370), as
  key_exchange.c's additional_key_exchange_parser reads it, and "keX_none" makes that one optional;
- the default proposals offer only classical key exchanges (proposal.c, add_supported_ke_methods), so a
  connection with no proposals, or with "default", has a classical key exchange;
- in ipsec.conf, ike= and esp= without a final "!" also accept the default proposals (stroke_config.c,
  add_proposals);
- in swanctl.conf, a section takes what it does not set from the sections it references by full path
  ("b : connections.a {", settings_parser.y), as swanctl showed for the cases in tests/fixtures/vpn.
A connection counts as quantum-resistant when every proposal it accepts requires ML-KEM in one of its key exchanges
(a key exchange slot whose every choice is ML-KEM): RFC 9370 section 1.2 says "if any part of the component key
exchange method is a post-quantum algorithm, the final shared secret is post-quantum secure", and that peers that do
not both agree to the additional key exchanges get the classical shared secret, hence the fallback finding. Key
exchange numbers are the "Transform Type 4 - Key Exchange Method Transform IDs" in IANA's "Internet Key Exchange
Version 2 (IKEv2) Parameters" registry (last updated 2026-11-13), which strongSwan's key_exchange.h matches.
Algorithms the IPsec RFCs rule out are also reported: RFC 8247 for IKEv2 (DES, NULL encryption, MD5, and MODP groups
1, 2, 5, 22, 23 and 24) and RFC 8221 for ESP and AH (DES, Blowfish, MD5; 3DES SHOULD NOT).

WireGuard. A wg or wg-quick config's [Interface] and [Peer] sections are read as wireguard-tools' config.c reads them
(section names and keys in any case). Its key exchange is X25519; wg(8) says a PresharedKey "adds an additional
layer of symmetric-key cryptography to be mixed into the already existing public-key cryptography, for post-quantum
resistance". So a peer with no PresharedKey is quantum-vulnerable, and one with it is not; one given a preshared
key by "wg set" in a PreUp or PostUp hook is not either, with medium confidence, as the key file is not read. A
PrivateKey in the file is a stored private key; its public key is derived for the key inventory, and no key line is
ever shown.
"""

from __future__ import annotations

import base64
import binascii
import re
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import x25519

from ..models import Finding
from ..rules import FIX_3DES, FIX_DES
from . import keyid, looks_like_test, rel_path, sha384_hex

# strongSwan's proposal keywords and the transform each names, as type:name (E encryption, I integrity, P PRF,
# K key exchange, S sequence numbers), from src/libstrongswan/crypto/proposal/proposal_keywords_static.txt
# (master, 2026-12-11).
TRANSFORMS = {"null": "E:ENCR_NULL", "des": "E:ENCR_DES", "3des": "E:ENCR_3DES", "aes": "E:ENCR_AES_CBC",
              "aes128": "E:ENCR_AES_CBC", "aes192": "E:ENCR_AES_CBC", "aes256": "E:ENCR_AES_CBC",
              "aes128ctr": "E:ENCR_AES_CTR", "aes192ctr": "E:ENCR_AES_CTR", "aes256ctr": "E:ENCR_AES_CTR",
              "aes128ccm8": "E:ENCR_AES_CCM_ICV8", "aes128ccm64": "E:ENCR_AES_CCM_ICV8",
              "aes128ccm12": "E:ENCR_AES_CCM_ICV12", "aes128ccm96": "E:ENCR_AES_CCM_ICV12",
              "aes128ccm16": "E:ENCR_AES_CCM_ICV16", "aes128ccm128": "E:ENCR_AES_CCM_ICV16",
              "aes128ccm": "E:ENCR_AES_CCM_ICV16", "aes192ccm8": "E:ENCR_AES_CCM_ICV8",
              "aes192ccm64": "E:ENCR_AES_CCM_ICV8", "aes192ccm12": "E:ENCR_AES_CCM_ICV12",
              "aes192ccm96": "E:ENCR_AES_CCM_ICV12", "aes192ccm16": "E:ENCR_AES_CCM_ICV16",
              "aes192ccm128": "E:ENCR_AES_CCM_ICV16", "aes192ccm": "E:ENCR_AES_CCM_ICV16",
              "aes256ccm8": "E:ENCR_AES_CCM_ICV8", "aes256ccm64": "E:ENCR_AES_CCM_ICV8",
              "aes256ccm12": "E:ENCR_AES_CCM_ICV12", "aes256ccm96": "E:ENCR_AES_CCM_ICV12",
              "aes256ccm16": "E:ENCR_AES_CCM_ICV16", "aes256ccm128": "E:ENCR_AES_CCM_ICV16",
              "aes256ccm": "E:ENCR_AES_CCM_ICV16", "aes128gcm8": "E:ENCR_AES_GCM_ICV8",
              "aes128gcm64": "E:ENCR_AES_GCM_ICV8", "aes128gcm12": "E:ENCR_AES_GCM_ICV12",
              "aes128gcm96": "E:ENCR_AES_GCM_ICV12", "aes128gcm16": "E:ENCR_AES_GCM_ICV16",
              "aes128gcm128": "E:ENCR_AES_GCM_ICV16", "aes128gcm": "E:ENCR_AES_GCM_ICV16",
              "aes192gcm8": "E:ENCR_AES_GCM_ICV8", "aes192gcm64": "E:ENCR_AES_GCM_ICV8",
              "aes192gcm12": "E:ENCR_AES_GCM_ICV12", "aes192gcm96": "E:ENCR_AES_GCM_ICV12",
              "aes192gcm16": "E:ENCR_AES_GCM_ICV16", "aes192gcm128": "E:ENCR_AES_GCM_ICV16",
              "aes192gcm": "E:ENCR_AES_GCM_ICV16", "aes256gcm8": "E:ENCR_AES_GCM_ICV8",
              "aes256gcm64": "E:ENCR_AES_GCM_ICV8", "aes256gcm12": "E:ENCR_AES_GCM_ICV12",
              "aes256gcm96": "E:ENCR_AES_GCM_ICV12", "aes256gcm16": "E:ENCR_AES_GCM_ICV16",
              "aes256gcm128": "E:ENCR_AES_GCM_ICV16", "aes256gcm": "E:ENCR_AES_GCM_ICV16",
              "aes128gmac": "E:ENCR_NULL_AUTH_AES_GMAC", "aes192gmac": "E:ENCR_NULL_AUTH_AES_GMAC",
              "aes256gmac": "E:ENCR_NULL_AUTH_AES_GMAC", "chacha20poly1305": "E:ENCR_CHACHA20_POLY1305",
              "chacha20poly1305compat": "E:ENCR_CHACHA20_POLY1305", "blowfish": "E:ENCR_BLOWFISH",
              "blowfish128": "E:ENCR_BLOWFISH", "blowfish192": "E:ENCR_BLOWFISH", "blowfish256": "E:ENCR_BLOWFISH",
              "camellia": "E:ENCR_CAMELLIA_CBC", "camellia128": "E:ENCR_CAMELLIA_CBC",
              "camellia192": "E:ENCR_CAMELLIA_CBC", "camellia256": "E:ENCR_CAMELLIA_CBC",
              "camellia128ctr": "E:ENCR_CAMELLIA_CTR", "camellia192ctr": "E:ENCR_CAMELLIA_CTR",
              "camellia256ctr": "E:ENCR_CAMELLIA_CTR", "camellia128ccm8": "E:ENCR_CAMELLIA_CCM_ICV8",
              "camellia128ccm64": "E:ENCR_CAMELLIA_CCM_ICV8", "camellia128ccm12": "E:ENCR_CAMELLIA_CCM_ICV12",
              "camellia128ccm96": "E:ENCR_CAMELLIA_CCM_ICV12", "camellia128ccm16": "E:ENCR_CAMELLIA_CCM_ICV16",
              "camellia128ccm128": "E:ENCR_CAMELLIA_CCM_ICV16", "camellia192ccm8": "E:ENCR_CAMELLIA_CCM_ICV8",
              "camellia192ccm64": "E:ENCR_CAMELLIA_CCM_ICV8", "camellia192ccm12": "E:ENCR_CAMELLIA_CCM_ICV12",
              "camellia192ccm96": "E:ENCR_CAMELLIA_CCM_ICV12", "camellia192ccm16": "E:ENCR_CAMELLIA_CCM_ICV16",
              "camellia192ccm128": "E:ENCR_CAMELLIA_CCM_ICV16", "camellia256ccm8": "E:ENCR_CAMELLIA_CCM_ICV8",
              "camellia256ccm64": "E:ENCR_CAMELLIA_CCM_ICV8", "camellia256ccm12": "E:ENCR_CAMELLIA_CCM_ICV12",
              "camellia256ccm96": "E:ENCR_CAMELLIA_CCM_ICV12", "camellia256ccm16": "E:ENCR_CAMELLIA_CCM_ICV16",
              "camellia256ccm128": "E:ENCR_CAMELLIA_CCM_ICV16", "cast128": "E:ENCR_CAST",
              "serpent": "E:ENCR_SERPENT_CBC", "serpent128": "E:ENCR_SERPENT_CBC",
              "serpent192": "E:ENCR_SERPENT_CBC", "serpent256": "E:ENCR_SERPENT_CBC",
              "twofish": "E:ENCR_TWOFISH_CBC", "twofish128": "E:ENCR_TWOFISH_CBC",
              "twofish192": "E:ENCR_TWOFISH_CBC", "twofish256": "E:ENCR_TWOFISH_CBC", "sha": "I:AUTH_HMAC_SHA1_96",
              "sha1": "I:AUTH_HMAC_SHA1_96", "sha1_160": "I:AUTH_HMAC_SHA1_160",
              "sha256": "I:AUTH_HMAC_SHA2_256_128", "sha2_256": "I:AUTH_HMAC_SHA2_256_128",
              "sha256_96": "I:AUTH_HMAC_SHA2_256_96", "sha2_256_96": "I:AUTH_HMAC_SHA2_256_96",
              "sha384": "I:AUTH_HMAC_SHA2_384_192", "sha2_384": "I:AUTH_HMAC_SHA2_384_192",
              "sha512": "I:AUTH_HMAC_SHA2_512_256", "sha2_512": "I:AUTH_HMAC_SHA2_512_256",
              "md5": "I:AUTH_HMAC_MD5_96", "md5_128": "I:AUTH_HMAC_MD5_128", "aesxcbc": "I:AUTH_AES_XCBC_96",
              "camelliaxcbc": "I:AUTH_CAMELLIA_XCBC_96", "aescmac": "I:AUTH_AES_CMAC_96",
              "prfsha1": "P:PRF_HMAC_SHA1", "prfsha256": "P:PRF_HMAC_SHA2_256", "prfsha384": "P:PRF_HMAC_SHA2_384",
              "prfsha512": "P:PRF_HMAC_SHA2_512", "prfmd5": "P:PRF_HMAC_MD5", "prfaesxcbc": "P:PRF_AES128_XCBC",
              "prfcamelliaxcbc": "P:PRF_CAMELLIA128_XCBC", "prfaescmac": "P:PRF_AES128_CMAC", "none": "K:KE_NONE",
              "modpnone": "K:KE_NONE", "modpnull": "K:MODP_NULL", "modp768": "K:MODP_768_BIT",
              "modp1024": "K:MODP_1024_BIT", "modp1536": "K:MODP_1536_BIT", "modp2048": "K:MODP_2048_BIT",
              "modp3072": "K:MODP_3072_BIT", "modp4096": "K:MODP_4096_BIT", "modp6144": "K:MODP_6144_BIT",
              "modp8192": "K:MODP_8192_BIT", "ecp192": "K:ECP_192_BIT", "ecp224": "K:ECP_224_BIT",
              "ecp256": "K:ECP_256_BIT", "ecp384": "K:ECP_384_BIT", "ecp521": "K:ECP_521_BIT",
              "modp1024s160": "K:MODP_1024_160", "modp2048s224": "K:MODP_2048_224",
              "modp2048s256": "K:MODP_2048_256", "ecp224bp": "K:ECP_224_BP", "ecp256bp": "K:ECP_256_BP",
              "ecp384bp": "K:ECP_384_BP", "ecp512bp": "K:ECP_512_BP", "curve25519": "K:CURVE_25519",
              "x25519": "K:CURVE_25519", "curve448": "K:CURVE_448", "x448": "K:CURVE_448",
              "gost256": "K:GOST3410_256", "gost512": "K:GOST3410_512", "mlkem512": "K:ML_KEM_512",
              "mlkem768": "K:ML_KEM_768", "mlkem1024": "K:ML_KEM_1024", "noesn": "S:NO_EXT_SEQ_NUMBERS",
              "esn": "S:EXT_SEQ_NUMBERS"}
KEYWORDS = frozenset(TRANSFORMS)
# check_proposal (proposal.c): the AEAD ciphers (crypter.c, encryption_algorithm_is_aead), and the integrity
# algorithms whose PRF is assumed when an IKE proposal names none (integ_prf_map).
AEAD = {"ENCR_AES_CCM_ICV8", "ENCR_AES_CCM_ICV12", "ENCR_AES_CCM_ICV16", "ENCR_AES_GCM_ICV8", "ENCR_AES_GCM_ICV12",
        "ENCR_AES_GCM_ICV16", "ENCR_NULL_AUTH_AES_GMAC", "ENCR_CAMELLIA_CCM_ICV8", "ENCR_CAMELLIA_CCM_ICV12",
        "ENCR_CAMELLIA_CCM_ICV16", "ENCR_CHACHA20_POLY1305"}
INTEG_WITH_PRF = {"AUTH_HMAC_SHA1_96", "AUTH_HMAC_SHA1_160", "AUTH_HMAC_SHA2_256_128", "AUTH_HMAC_SHA2_384_192",
                  "AUTH_HMAC_SHA2_512_256", "AUTH_HMAC_MD5_96", "AUTH_HMAC_MD5_128", "AUTH_AES_XCBC_96",
                  "AUTH_CAMELLIA_XCBC_96", "AUTH_AES_CMAC_96"}
# Key exchange keywords: the name strongSwan prints (swanctl --list-conns) and the IKEv2 transform number.
KE = {"none": ("KE_NONE", 0), "modpnone": ("KE_NONE", 0), "modpnull": ("MODP_NULL", None),
      "modp768": ("MODP_768", 1), "modp1024": ("MODP_1024", 2), "modp1536": ("MODP_1536", 5),
      "modp2048": ("MODP_2048", 14), "modp3072": ("MODP_3072", 15), "modp4096": ("MODP_4096", 16),
      "modp6144": ("MODP_6144", 17), "modp8192": ("MODP_8192", 18), "ecp192": ("ECP_192", 25),
      "ecp224": ("ECP_224", 26), "ecp256": ("ECP_256", 19), "ecp384": ("ECP_384", 20), "ecp521": ("ECP_521", 21),
      "modp1024s160": ("MODP_1024_160", 22), "modp2048s224": ("MODP_2048_224", 23),
      "modp2048s256": ("MODP_2048_256", 24), "ecp224bp": ("ECP_224_BP", 27), "ecp256bp": ("ECP_256_BP", 28),
      "ecp384bp": ("ECP_384_BP", 29), "ecp512bp": ("ECP_512_BP", 30), "curve25519": ("CURVE_25519", 31),
      "x25519": ("CURVE_25519", 31), "curve448": ("CURVE_448", 32), "x448": ("CURVE_448", 32),
      "gost256": ("GOST3410_256", 33), "gost512": ("GOST3410_512", 34), "mlkem512": ("ML_KEM_512", 35),
      "mlkem768": ("ML_KEM_768", 36), "mlkem1024": ("ML_KEM_1024", 37)}
ML_KEM = {"ML_KEM_512", "ML_KEM_768", "ML_KEM_1024"}
# strongSwan's name -> (algorithm, params) as the other scanners name them. MODP groups are finite-field DH (RFC 3526,
# 2409, 5114); RFC 5114's groups 22-24 have short subgroups, so their size is given with the subgroup.
ALG = {"MODP_768": ("DH", "768"), "MODP_1024": ("DH", "1024"), "MODP_1536": ("DH", "1536"), "MODP_2048": ("DH", "2048"),
       "MODP_3072": ("DH", "3072"), "MODP_4096": ("DH", "4096"), "MODP_6144": ("DH", "6144"), "MODP_8192": ("DH", "8192"),
       "MODP_1024_160": ("DH", "1024 (160-bit subgroup)"), "MODP_2048_224": ("DH", "2048 (224-bit subgroup)"),
       "MODP_2048_256": ("DH", "2048 (256-bit subgroup)"), "ECP_192": ("ECDH", "secp192r1"),
       "ECP_224": ("ECDH", "secp224r1"), "ECP_256": ("ECDH", "secp256r1"), "ECP_384": ("ECDH", "secp384r1"),
       "ECP_521": ("ECDH", "secp521r1"), "ECP_224_BP": ("ECDH", "brainpoolP224r1"),
       "ECP_256_BP": ("ECDH", "brainpoolP256r1"), "ECP_384_BP": ("ECDH", "brainpoolP384r1"),
       "ECP_512_BP": ("ECDH", "brainpoolP512r1"), "CURVE_25519": ("X25519", None), "CURVE_448": ("X448", None),
       "GOST3410_256": ("GOST R 34.10-2012", "256"), "GOST3410_512": ("GOST R 34.10-2012", "512"),
       "ML_KEM_512": ("ML-KEM", "512"), "ML_KEM_768": ("ML-KEM", "768"), "ML_KEM_1024": ("ML-KEM", "1024"),
       "MODP_NULL": ("no key exchange", None)}
# What strongSwan's default proposals offer for key exchange (add_supported_ke_methods; seen in swanctl output).
DEFAULT_KE = ["ECP_256", "ECP_384", "ECP_521", "ECP_256_BP", "ECP_384_BP", "ECP_512_BP", "CURVE_25519", "CURVE_448",
              "MODP_3072", "MODP_4096", "MODP_6144", "MODP_8192", "MODP_2048"]
# RFC 8247 section 2.4 (IKEv2 key exchange groups); the same groups serve ESP's optional key exchange.
WEAK_GROUPS = {"MODP_768": "MUST NOT", "MODP_1024_160": "MUST NOT", "MODP_1024": "SHOULD NOT",
               "MODP_1536": "SHOULD NOT", "MODP_2048_224": "SHOULD NOT", "MODP_2048_256": "SHOULD NOT"}
# keyword -> (algorithm, primitive, level, RFC) for IKE (RFC 8247) and ESP (RFC 8221).
WEAK_IKE = {"des": ("DES", "block-cipher", "MUST NOT"), "null": ("NULL encryption", "block-cipher", "MUST NOT"),
            "3des": ("Triple DES", "block-cipher", "MAY"), "md5": ("HMAC-MD5", "mac", "MUST NOT"),
            "md5_128": ("HMAC-MD5", "mac", "MUST NOT"), "prfmd5": ("HMAC-MD5 PRF", "mac", "MUST NOT")}
WEAK_ESP = {"des": ("DES", "block-cipher", "MUST NOT"), "3des": ("Triple DES", "block-cipher", "SHOULD NOT"),
            "blowfish": ("Blowfish", "block-cipher", "MUST NOT"), "blowfish128": ("Blowfish", "block-cipher", "MUST NOT"),
            "blowfish192": ("Blowfish", "block-cipher", "MUST NOT"), "blowfish256": ("Blowfish", "block-cipher", "MUST NOT"),
            "md5": ("HMAC-MD5", "mac", "MUST NOT"), "md5_128": ("HMAC-MD5", "mac", "MUST NOT")}

FIX_IKE = ("This IKE connection's key exchange is classical only, so traffic recorded today can be decrypted once a "
           "quantum computer breaks it. Add an ML-KEM additional key exchange (for example "
           "proposals = aes256gcm16-prfsha384-x25519-ke1_mlkem768; RFC 9370, strongSwan 6.0 or later), and require "
           "it once all peers support it.")
FIX_IKE_DEFAULT = ("No IKE proposals are set (or 'default' is), and strongSwan's default proposals offer only "
                   "classical key exchanges. " + FIX_IKE.split(". ", 1)[1])
FIX_IKE_FALLBACK = ("ML-KEM is offered, but a peer without it can still connect with a classical key exchange only "
                    "(keX_none, a classical-only proposal, or, in ipsec.conf, the default proposals added when the "
                    "list does not end with '!'). Remove the fallback once all peers support ML-KEM.")
FIX_IKE_OK = "No action: every proposal requires an ML-KEM key exchange."
FIX_IKE_UNKNOWN = ("strongSwan does not recognise a keyword in this proposal, so it would not load the connection. "
                   "Check the spelling; if this is a Libreswan ipsec.conf, its syntax is not read here.")
FIX_ESP_UNKNOWN = ("strongSwan does not recognise this ESP or AH proposal, so it would not load the connection. Check the "
                   "spelling, and put each setting on its own line (a value runs to the end of the line).")
FIX_WEAK_GROUP = ("RFC 8247 says this key exchange group {level} be used for IKEv2. Remove it; use ECP_256 or larger, "
                  "with an ML-KEM additional key exchange.")
FIX_MD5 = "RFC {rfc} says HMAC-MD5 MUST NOT be used. Use HMAC-SHA2-256 or an AEAD cipher such as AES-GCM."
FIX_BLOWFISH = "RFC 8221 says Blowfish MUST NOT be used for ESP. Use AES-GCM."
FIX_NULL = "RFC 8247 says NULL encryption MUST NOT be used for IKEv2: IKE messages would not be encrypted. Use AES-GCM."
FIX_WG = ("This WireGuard peer has no PresharedKey, so its key exchange is X25519 alone, which a quantum computer "
          "breaks: traffic recorded today could be decrypted later. wg(8) says a PresharedKey is mixed in for "
          "post-quantum resistance: add one per peer (wg genpsk), shared with that peer out of band.")
FIX_WG_OK = ("No action: a PresharedKey is mixed into this peer's X25519 key exchange, which wg(8) gives as its "
             "post-quantum resistance. Keep each preshared key secret, per peer, and rotate it like a password.")
FIX_WG_PRIVATE = ("A WireGuard private key is stored in this file. Keep it out of source control (wg-quick can read "
                  "it with PostUp = wg set %i private-key <file>); if this file was shared, generate a new key pair.")
FIX_WG_PSK_STORED = ("A WireGuard preshared key is stored in this file. Keep it out of source control; if this file "
                     "was shared, generate a new one with wg genpsk.")

_WG_SECTION = re.compile(r"^\s*\[(interface|peer)\]\s*$", re.I | re.M)
_WG_KEY = re.compile(r"^\s*(privatekey|publickey)\s*=", re.I | re.M)
_SWANCTL = re.compile(r"^\s*connections\s*\{", re.M)
_IPSEC_CONN = re.compile(r"^conn\s+\S+", re.M)
_IPSEC_SETTING = re.compile(r"^\s+(ike|esp|ah|keyexchange|left|right|auto|authby)\s*=", re.M)


def kind(path: Path, text: str) -> str | None:
    """'wireguard', 'swanctl' or 'ipsec' for a VPN configuration, else None."""
    if _WG_SECTION.search(text) and _WG_KEY.search(text):
        return "wireguard"
    if path.name == "swanctl.conf" or _SWANCTL.search(text):
        return "swanctl"
    if _IPSEC_CONN.search(text) and (path.name == "ipsec.conf" or _IPSEC_SETTING.search(text)):
        return "ipsec"
    return None


# --- strongSwan proposals ---------------------------------------------------------------------------------------

def parse_proposal(text: str, proto: str = "ike") -> dict | None:
    """{"slots": {0: [KE names], 1..7: [...]}, "tokens": [...]} for one IKE, ESP or AH proposal, or None when strongSwan
    would refuse it: a keyword it does not know, or a proposal check_proposal rejects (IKE: no PRF, named or implied
    by the integrity algorithm, or no key exchange once KE_NONE is dropped; IKE and ESP: no encryption, or AEAD and
    classic ciphers mixed; IKE: classic encryption without integrity; AH: no integrity)."""
    slots: dict[int, list[str]] = {}
    kinds: dict[str, list[str]] = {"E": [], "I": [], "P": []}
    tokens = [t for t in re.split(r"[-\s]+", text) if t]
    if not tokens:
        return None
    for t in tokens:
        m = re.fullmatch(r"([kK][eE])([1-7])_(.+)", t)
        if m:
            if m.group(3) not in KE:
                return None
            slots.setdefault(int(m.group(2)), []).append(KE[m.group(3)][0])  # repeats kept, as strongSwan keeps them
        elif t in KE:
            slots.setdefault(0, []).append(KE[t][0])
        elif t in TRANSFORMS:
            kind, name = TRANSFORMS[t].split(":")
            if kind in kinds:
                kinds[kind].append(name)
        else:
            return None
    if proto == "ike":
        if not kinds["P"] and not any(i in INTEG_WITH_PRF for i in kinds["I"]):
            return None
        if 0 in slots:
            slots[0] = [n for n in slots[0] if n != "KE_NONE"]
            if not slots[0]:
                del slots[0]
        if 0 not in slots:
            return None
    if proto == "ah":  # encryption is dropped, AES-GMAC becomes integrity; integrity is required
        return {"slots": slots, "tokens": tokens} if kinds["I"] or "ENCR_NULL_AUTH_AES_GMAC" in kinds["E"] else None
    if not kinds["E"]:
        return None
    aead = [e in AEAD for e in kinds["E"]]
    if any(aead) and not all(aead):
        return None
    if proto == "ike" and not any(aead) and not kinds["I"]:
        return None
    return {"slots": slots, "tokens": tokens}


def _required_pq(slots: dict[int, list[str]]) -> bool:
    return any(names and all(n in ML_KEM for n in names) for names in slots.values())


def _offers_pq(slots: dict[int, list[str]]) -> bool:
    return any(n in ML_KEM for names in slots.values() for n in names)


def judge_ike(value: str | None, strict: bool) -> dict:
    """What an IKE proposals setting means: the proposals strongSwan accepts, with defaults added where it adds them."""
    entries = [] if value is None else [p.strip() for p in value.split(",") if p.strip()]
    proposals, default, unknown = [], value is None or not entries, []
    for e in entries:
        if e.lower() == "default":
            default = True
            continue
        p = parse_proposal(e)
        if p is None:
            unknown.append(e)
        else:
            proposals.append(p)
    if not strict and value is not None:
        default = True
    all_slots = [p["slots"] for p in proposals] + ([{0: list(DEFAULT_KE)}] if default else [])
    if unknown:
        status = "unknown"
    elif all_slots and all(_required_pq(s) for s in all_slots):
        status = "required"
    elif any(_offers_pq(s) for s in all_slots):
        status = "optional"
    else:
        status = "classical"
    names = []
    for s in all_slots:
        for slot in sorted(s):
            for n in s[slot]:
                label = n if slot == 0 else f"KE{slot}_{n}"
                if label not in names:
                    names.append(label)
    return {"status": status, "default": default, "unknown": unknown, "proposals": proposals, "ke": names}


def _label(name: str) -> str:
    """strongSwan's name with the IKEv2 transform number, e.g. ECP_256 (19); KE1_ML_KEM_768 (36)."""
    base = name.split("_", 1)[1] if re.match(r"KE\d_", name) else name
    number = next((n for k, (nm, n) in KE.items() if nm == base), None)
    return f"{name} ({number})" if number is not None and base != "KE_NONE" else name


def _base(name: str) -> str:
    return name.split("_", 1)[1] if re.match(r"KE\d_", name) else name


def _weak(proposals: list[dict], table: dict, rfc: str):
    """(keyword or group name, algorithm, primitive, level, fix) for each weak algorithm the proposals name."""
    seen = set()
    for p in proposals:
        for t in p["tokens"]:
            base = t.split("_", 1)[1] if re.fullmatch(r"[kK][eE][1-7]_.+", t) else t
            if base in KE and KE[base][0] in WEAK_GROUPS and KE[base][0] not in seen:
                g = KE[base][0]
                seen.add(g)
                yield g, ALG[g], "key-agree", WEAK_GROUPS[g], FIX_WEAK_GROUP.format(level=WEAK_GROUPS[g])
            elif t in table and table[t][0] not in seen:
                alg, prim, level = table[t]
                seen.add(alg)
                fix = (FIX_DES if alg == "DES" else FIX_3DES if alg == "Triple DES" else FIX_BLOWFISH if alg == "Blowfish"
                       else FIX_NULL if alg == "NULL encryption" else FIX_MD5.format(rfc=rfc))
                yield t, (alg, None), prim, level, fix


# --- file formats -----------------------------------------------------------------------------------------------

def _swanctl_settings(text: str):
    """("section", line, path, references) and ("value", line, path, key, value) in strongSwan's settings syntax
    (settings_parser.y): "name {" or "name : a.b, c.d {" opens a section, "}" closes one, "key = value" sets."""
    stack: list[str] = []
    opener = re.compile(r"\s*([^\s{}=:#,]+)\s*(?::\s*([^{}=]*?))?\s*\{")
    for no, raw in enumerate(text.split("\n"), 1):
        line = _uncomment(raw)
        pos = 0
        while pos < len(line):
            m = opener.match(line, pos)
            if m:
                stack.append(m.group(1))
                refs = [tuple(r.strip().split(".")) for r in (m.group(2) or "").split(",") if r.strip()]
                yield "section", no, tuple(stack), refs
                pos = m.end()
                continue
            m = re.compile(r"\s*\}").match(line, pos)
            if m:
                if stack:
                    stack.pop()
                pos = m.end()
                continue
            m = re.compile(r"\s*([^\s{}=#]+)\s*=\s*(\"[^\"]*\"|[^}\n]*)").match(line, pos)
            if m:
                yield "value", no, tuple(stack), m.group(1), m.group(2).strip().strip('"').strip()
                pos = m.end()
                continue
            break


def _uncomment(line: str) -> str:
    out, quoted = [], False
    for c in line:
        if c == '"':
            quoted = not quoted
        elif c == "#" and not quoted:
            break
        out.append(c)
    return "".join(out)


def swanctl_connections(text: str) -> list[dict]:
    """Each connection: name, its IKE proposals (and line) and each child's ESP proposals (and line). A section
    inherits what it does not set from the sections it references by full path ("g : connections.a {"), as
    swanctl does; a reference by short name ("g : a") names no section, and swanctl ignores it."""
    values: dict[tuple, dict[str, tuple[str, int]]] = {}
    refs: dict[tuple, list[tuple]] = {}
    lines: dict[tuple, int] = {}
    for item in _swanctl_settings(text):
        if item[0] == "section":
            _, no, path, r = item
            lines.setdefault(path, no)
            refs.setdefault(path, []).extend(r)
        else:
            _, no, path, key, value = item
            values.setdefault(path, {})[key] = (value, no)

    def lookup(path: tuple, key: str, seen=frozenset()):
        if path in seen:
            return None
        if key in values.get(path, {}):
            return values[path][key]
        for i in range(len(path), 0, -1):  # a referenced section's subsections are inherited too
            for ref in refs.get(path[:i], []):
                found = lookup(ref + path[i:], key, seen | {path})
                if found:
                    return found
        return None

    def children(path: tuple, seen=frozenset()) -> list[str]:
        names = [p[3] for p in lines if len(p) == 4 and p[:3] == path + ("children",)]
        for ref in refs.get(path, []):
            if ref not in seen:
                names += [n for n in children(ref, seen | {path}) if n not in names]
        return names

    conns = []
    for path, no in lines.items():
        if len(path) != 2 or path[0] != "connections":
            continue
        ike = lookup(path, "proposals")
        esp = []
        for child in children(path):
            for key in ("esp_proposals", "ah_proposals"):
                found = lookup(path + ("children", child), key)
                if found:
                    esp.append({"child": child, "key": key, "value": found[0], "line": found[1]})
        conns.append({"name": path[1], "line": no, "ike": ike[0] if ike else None, "ike_line": ike[1] if ike else None,
                      "esp": esp})
    return conns


def ipsec_connections(text: str) -> list[dict]:
    """Each conn of a strongSwan ipsec.conf, with %default and also= applied."""
    blocks: dict[str, dict] = {}
    current = None
    for no, raw in enumerate(text.split("\n"), 1):
        line = _uncomment(raw).rstrip()
        m = re.match(r"^conn\s+(\S+)", line)
        if m:
            current = blocks.setdefault(m.group(1), {"name": m.group(1), "line": no, "set": {}})
            continue
        if re.match(r"^\S", line):
            current = None
            continue
        m = re.match(r"^\s+([A-Za-z_]+)\s*=\s*(.*)$", line)
        if m and current is not None:
            current["set"][m.group(1).lower()] = (m.group(2).strip().strip('"'), no)
    default = blocks.get("%default", {"set": {}})["set"]
    out = []
    for name, b in blocks.items():
        if name == "%default":
            continue
        merged, seen = {}, set()

        def apply(block_name):
            if block_name in seen or block_name not in blocks:
                return
            seen.add(block_name)
            settings = blocks[block_name]["set"]
            for also in settings.get("also", ("", 0))[0].split():
                apply(also)
            merged.update({k: v for k, v in settings.items() if k != "also"})

        merged.update(default)
        apply(name)
        ike, esp = merged.get("ike"), merged.get("esp")
        out.append({"name": name, "line": b["line"], "ike": ike[0] if ike else None, "ike_line": ike[1] if ike else None,
                    "esp": [{"child": name, "key": "esp", "value": esp[0], "line": esp[1]}] if esp else [],
                    "auto_ignore": merged.get("auto", ("", 0))[0] == "ignore"})
    return out


def _wg_set(command: str) -> dict[str, str]:
    """Peers given a preshared key by "wg set" in a wg-quick hook: {peer public key: key file}. wg(8): wg set
    <interface> [listen-port <port>] [fwmark <mark>] [private-key <file path>] [peer <base64 public key> [remove]
    [preshared-key <file path>] ...]..."""
    out: dict[str, str] = {}
    for m in re.finditer(r"\bwg\s+set\s+(.*?)(?:[;&|]|$)", command):
        tokens, peer = m.group(1).split(), None
        for i, t in enumerate(tokens[:-1]):
            if t == "peer":
                peer = tokens[i + 1]
            elif t == "preshared-key" and peer:
                out[peer] = tokens[i + 1]
    return out


def wireguard_peers(text: str) -> dict:
    """{"interface": {"private": (key bytes or None, line)}, "peers": [{"public", "public_line", "psk", "psk_line",
    "psk_hook"}]}. A peer given a preshared key by "wg set" in a PreUp or PostUp hook (wg-quick(8) shows
    "PreUp = wg set %i private-key <(...)") has psk_hook, the hook's line."""
    section, iface, peers, hooks = None, {"private": None, "line": None}, [], {}
    for no, raw in enumerate(text.split("\n"), 1):
        line = raw.split("#", 1)[0].strip()
        if re.fullmatch(r"\[interface\]", line, re.I):
            section = "interface"
            continue
        if re.fullmatch(r"\[peer\]", line, re.I):
            section = "peer"
            peers.append({"public": None, "public_line": no, "psk": False, "psk_line": None, "line": no})
            continue
        m = re.match(r"([A-Za-z]+)\s*=\s*(.*)$", line)
        if not m:
            continue
        key, value = m.group(1).lower(), m.group(2).strip()
        if section == "interface" and key == "privatekey":
            iface["private"], iface["line"] = _wg_key(value), no
        elif section == "interface" and key in ("preup", "postup"):
            hooks.update({peer: no for peer in _wg_set(value)})
        elif section == "peer" and key == "publickey":
            peers[-1]["public"], peers[-1]["public_line"] = _wg_key(value), no
        elif section == "peer" and key == "presharedkey":
            peers[-1]["psk"], peers[-1]["psk_line"] = _wg_key(value) is not None, no
    for p in peers:
        p["psk_hook"] = hooks.get(base64.b64encode(p["public"]).decode()) if p["public"] else None
    return {"interface": iface, "peers": peers}


def _wg_key(value: str) -> bytes | None:
    """A WireGuard key: 32 bytes in base64 (wireguard-tools encoding.c)."""
    try:
        raw = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        return None
    return raw if len(raw) == 32 else None


# --- findings ---------------------------------------------------------------------------------------------------

def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> list[Finding]:
    what = kind(path, text)
    if what is None:
        return []
    rel = rel_path(root, path)
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}

    def add(rule, algorithm, primitive, status, line, fix, snippet, confidence="high", key_id=None, params=None):
        out.append(Finding(rule_id=rule, algorithm=algorithm, primitive=primitive, quantum_status=status,
                           params=params, line=line, confidence=confidence, fix_hint=fix, key_id=key_id,
                           snippet=snippet if snippets else None, **base))

    out: list[Finding] = []
    if what == "wireguard":
        wg = wireguard_peers(text)
        private = wg["interface"]["private"]
        if private is not None:
            pub = x25519.X25519PrivateKey.from_private_bytes(private).public_key()
            add("qr.cfg.wireguard-private-key", "X25519", "key-agree", "broken", wg["interface"]["line"],
                FIX_WG_PRIVATE, "[Interface] PrivateKey = (not shown); public key " +
                base64.b64encode(pub.public_bytes_raw()).decode(), key_id=keyid.of(pub))
        for n, p in enumerate(wg["peers"], 1):
            pub = x25519.X25519PublicKey.from_public_bytes(p["public"]) if p["public"] else None
            kid = keyid.of(pub) if pub else None
            shown = f"peer {n}: PublicKey " + (base64.b64encode(p["public"]).decode() if p["public"] else "(none)")
            if p["psk"]:
                add("qr.cfg.wireguard-peer", "X25519 + preshared key", "key-agree", "resistant", p["public_line"],
                    FIX_WG_OK, shown + "; PresharedKey set (not shown)", key_id=kid)
                add("qr.cfg.wireguard-psk-stored", "WireGuard preshared key", "symmetric", "resistant", p["psk_line"],
                    FIX_WG_PSK_STORED, f"peer {n}: PresharedKey = (not shown)", confidence="medium")
            elif p["psk_hook"]:
                add("qr.cfg.wireguard-peer", "X25519 + preshared key", "key-agree", "resistant", p["public_line"],
                    FIX_WG_OK, shown + f"; PresharedKey set by wg set on line {p['psk_hook']} (the key file is not read)",
                    confidence="medium", key_id=kid)
            else:
                add("qr.cfg.wireguard-peer", "X25519", "key-agree", "broken", p["public_line"], FIX_WG,
                    shown + "; no PresharedKey", key_id=kid)
        return out
    conns = swanctl_connections(text) if what == "swanctl" else ipsec_connections(text)
    source = "swanctl.conf" if what == "swanctl" else "ipsec.conf"
    for c in conns:
        if c.get("auto_ignore"):
            continue
        strict = True
        value = c["ike"]
        if what == "ipsec" and value is not None:
            strict = value.endswith("!")
            value = value.rstrip("!")
        j = judge_ike(value, strict)
        where = f"connection {c['name']} ({source})"
        setting = ("no IKE proposals set: strongSwan's default proposals" if c["ike"] is None else
                   f"IKE proposals {c['ike']}" + ("; the defaults are also accepted (no '!')" if not strict else ""))
        line = c["ike_line"] or c["line"]
        ke = ", ".join(_label(n) for n in j["ke"][:8]) + (", ..." if len(j["ke"]) > 8 else "")
        if j["status"] == "unknown":
            add("qr.cfg.ike-kex", "unrecognised IKE proposal", "key-agree", "unknown", line, FIX_IKE_UNKNOWN,
                f"{where}: {setting}; strongSwan does not recognise {', '.join(j['unknown'])}", confidence="medium")
        elif j["status"] in ("required", "optional"):
            pq = next(_base(n) for n in j["ke"] if _base(n) in ML_KEM)
            alg, size = ALG[pq]
            hybrid = any(_base(n) not in ML_KEM and _base(n) != "KE_NONE" for n in j["ke"])
            if j["status"] == "required":
                add("qr.cfg.ike-kex", alg, "kem", "resistant", line, FIX_IKE_OK,
                    f"{where}: {setting}; key exchange {ke}", params=f"{size} hybrid" if hybrid else size)
            else:
                add("qr.cfg.ike-kex", alg, "kem", "resistant", line, FIX_IKE_FALLBACK,
                    f"{where}: {setting}; ML-KEM is optional; key exchange {ke}", confidence="medium",
                    params=f"{size} with classical fallback")
        else:
            first = next((_base(n) for n in j["ke"] if _base(n) != "KE_NONE"), None)
            alg, size = ALG.get(first, ("no key exchange", None))
            add("qr.cfg.ike-kex", alg, "key-agree", "broken", line,
                FIX_IKE_DEFAULT if j["default"] and not j["proposals"] else FIX_IKE,
                f"{where}: {setting}; classical key exchange only ({ke})", params=size)
        for _, (alg, size), prim, level, fix in _weak(j["proposals"], WEAK_IKE, "8247"):
            note = ("RFC 8247 still allows it (MAY), but NIST SP 800-131A Rev. 2 disallows Triple DES for encryption"
                    if level == "MAY" else f"RFC 8247: {level}")
            add("qr.cfg.ipsec-weak", alg, prim, "broken", line, fix,
                f"{where}: IKE proposals name {alg}{'-' + size if size else ''} ({note})", params=size)
        for e in c["esp"]:
            entries = [x.strip() for x in e["value"].rstrip("!").split(",") if x.strip().lower() != "default"]
            proto = "ah" if e["key"] == "ah_proposals" else "esp"
            parsed = [(x, parse_proposal(x, proto)) for x in entries]
            props = [p for _, p in parsed if p]
            bad = [x for x, p in parsed if p is None]
            if bad:
                add("qr.cfg.ipsec-proposal", f"unrecognised {proto.upper()} proposal", "other", "unknown", e["line"],
                    FIX_ESP_UNKNOWN, f"{where}, child {e['child']}: strongSwan does not recognise {', '.join(bad)}",
                    confidence="medium")
            for _, (alg, size), prim, level, fix in _weak(props, WEAK_ESP, "8221"):
                rfc = "RFC 8247" if prim == "key-agree" else "RFC 8221"
                add("qr.cfg.ipsec-weak", alg, prim, "broken", e["line"], fix,
                    f"{where}, child {e['child']}: {e['key']} name {alg}{'-' + size if size else ''} ({rfc}: {level})",
                    params=size)
    return out
