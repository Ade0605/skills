"""Python import styles, multi-line type checks, legacy ciphers and declared non-security hashes.

Each case comes from a pattern seen in real open-source code (PyJWT, pypdf, reportlab, requests)
during an accuracy review. Negative cases check that the wider matching does not over-reach.
"""

from __future__ import annotations

from pathlib import Path

from qready.scanners import code


def scan(tmp_path: Path, src: str, name: str = "m.py"):
    d = tmp_path / name.replace(".", "_")
    d.mkdir()
    (d / name).write_text(src)
    return sorted(((f.line, f.rule_id, f.confidence, f.params) for f in code.scan(d)))


def test_names_imported_from_crypto_modules_are_found(tmp_path):
    src = '''from cryptography.hazmat.primitives.asymmetric.ec import ECDSA, SECP256R1, generate_private_key
from cryptography.hazmat.primitives.asymmetric.padding import PSS, PKCS1v15 as V15
from cryptography.hazmat.primitives.hashes import SHA1
from hashlib import md5

def sign(key, msg, h):
    a = key.sign(msg, ECDSA(h))
    b = SECP256R1()
    c = key.sign(msg, PSS(mgf=None, salt_length=32), h)
    d = key.sign(msg, V15(), h)
    e = SHA1()
    f = md5(msg).hexdigest()
    g = generate_private_key(SECP256R1())
'''
    got = scan(tmp_path, src)
    assert (7, "qr.py.ecdsa", "high", None) in got
    assert (8, "qr.py.ec-curve", "medium", "SECP256R1") in got
    assert (9, "qr.py.rsa-pss", "high", None) in got
    assert (10, "qr.py.rsa-pkcs1v15", "high", None) in got
    assert (11, "qr.py.sha1", "high", None) in got
    assert (12, "qr.py.md5", "high", None) in got
    # generate_private_key was imported from the ec module, so it is EC key generation; the curve on
    # the same line is not reported a second time
    assert (13, "qr.py.ec-keygen", "high", "SECP256R1") in got
    assert len(got) == 7


def test_module_aliases_are_found(tmp_path):
    src = '''import hashlib as hl
from cryptography.hazmat.primitives.asymmetric import ec as curves, rsa as R

def f(x):
    hl.sha1(x)
    curves.generate_private_key(curves.SECP384R1())
    R.generate_private_key(public_exponent=65537, key_size=2048)
    curves.ECDH()
'''
    got = scan(tmp_path, src)
    assert [g[1] for g in got] == ["qr.py.sha1", "qr.py.ec-keygen", "qr.py.rsa-keygen", "qr.py.ecdh"]
    assert got[1][3] == "SECP384R1" and got[2][3] == "2048"


def test_look_alike_imports_and_names_are_not_found(tmp_path):
    src = '''from mylib.ec import ECDSA          # not the cryptography package
from mytools import md5                # not hashlib
import mylib.hashes as hashes2

class ECDSA2: pass

def md5sum(x): return x

def f(x, ECDSA_mode=None):
    ECDSA(x)
    md5(x)
    hashes2.SHA1()
    obj.ECDSA(x)
    my_md5(x)
'''
    assert scan(tmp_path, src) == []


def test_a_local_variable_named_like_a_hash_is_not_a_call(tmp_path):
    src = '''from hashlib import md5

def f(x):
    h = md5(x)
    h2 = md5
    return h.hexdigest(), md5_total
'''
    assert scan(tmp_path, src) == [(4, "qr.py.md5", "high", None)]


def test_multi_line_type_checks_are_low_confidence(tmp_path):
    src = '''from typing import Union
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

Keys = Union[
    Ed25519PrivateKey, X25519PrivateKey
]

def f(key):
    if isinstance(key, (Ed25519PrivateKey, X25519PrivateKey)):
        return 1
    if isinstance(
        key,
        (
            Ed25519PrivateKey,
        ),
    ):
        return 2
    k = Ed25519PrivateKey.generate()
    keys = [X25519PrivateKey.generate(), make(X25519PrivateKey)]
'''
    got = scan(tmp_path, src)
    low = {(line, rule) for line, rule, conf, _ in got if conf == "low"}
    high = {(line, rule) for line, rule, conf, _ in got if conf == "high"}
    assert low == {(6, "qr.py.ed25519"), (6, "qr.py.x25519"), (10, "qr.py.ed25519"), (10, "qr.py.x25519"),
                   (15, "qr.py.ed25519")}
    assert high == {(19, "qr.py.ed25519"), (20, "qr.py.x25519")}  # a factory argument is a real use


def test_legacy_ciphers(tmp_path):
    src = '''from cryptography.hazmat.decrepit.ciphers.algorithms import ARC4, TripleDES
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms
from Crypto.Cipher import DES, DES3, ARC4 as RC4

def f(k):
    Cipher(ARC4(k), mode=None)
    Cipher(TripleDES(k), mode=None)
    Cipher(algorithms.TripleDES(k), mode=None)
    DES.new(k, DES.MODE_ECB)
    DES3.new(k, DES3.MODE_CBC)
    RC4.new(k)
'''
    got = scan(tmp_path, src)
    assert [(g[0], g[1]) for g in got] == [(6, "qr.py.rc4"), (7, "qr.py.3des"), (8, "qr.py.3des"),
                                          (9, "qr.py.des"), (10, "qr.py.3des"), (11, "qr.py.rc4")]
    f = {x.rule_id: x for x in code.scan(tmp_path / "m_py")}
    assert f["qr.py.rc4"].primitive == "stream-cipher" and f["qr.py.rc4"].quantum_status == "broken"
    assert "SP 800-131A Rev. 2" in f["qr.py.3des"].fix_hint


def test_pycryptodome_public_key_and_hash_apis(tmp_path):
    src = '''from Crypto.PublicKey import ECC, DSA
from Crypto.Cipher import PKCS1_OAEP
from Crypto.Signature import pss, pkcs1_15, DSS
from Cryptodome.Hash import MD5, SHA1

def f(key, h):
    ECC.generate(curve="P-256")
    DSA.generate(1024)
    PKCS1_OAEP.new(key)
    pss.new(key).sign(h)
    pkcs1_15.new(key).sign(h)
    DSS.new(key, "fips-186-3")
    MD5.new(b"x")
    SHA1.new(b"x")
'''
    got = scan(tmp_path, src)
    assert [(g[0], g[1]) for g in got] == [
        (7, "qr.py.pycryptodome-ecc"), (8, "qr.py.pycryptodome-dsa"), (9, "qr.py.pycryptodome-rsa-cipher"),
        (10, "qr.py.pycryptodome-rsa-sig"), (11, "qr.py.pycryptodome-rsa-sig"), (12, "qr.py.pycryptodome-dss"),
        (13, "qr.py.md5"), (14, "qr.py.sha1")]
    assert got[1][3] == "1024"


def test_hashes_declared_not_for_security_are_low_confidence(tmp_path):
    src = '''import hashlib
from hashlib import md5

def f(x):
    a = hashlib.md5(x, usedforsecurity=False).hexdigest()
    b = md5(
        x,
        usedforsecurity=False,
    )
    c = hashlib.new("sha1", x, usedforsecurity=False)
    d = hashlib.new('md5')
    e = hashlib.sha1(x)
    g = hashlib.new("sha3_256")
    h = hashlib.md5(x, usedforsecurity=True)
'''
    got = scan(tmp_path, src)
    assert got == [(5, "qr.py.md5", "low", None), (6, "qr.py.md5", "low", None), (10, "qr.py.sha1", "low", None),
                   (11, "qr.py.md5", "high", None), (12, "qr.py.sha1", "high", None), (14, "qr.py.md5", "high", None)]
    hint = next(f for f in code.scan(tmp_path / "m_py") if f.line == 5).fix_hint
    assert hint.startswith("Declared not for security") and "SHA-384" in hint


def test_keys_built_from_numbers_or_derived(tmp_path):
    src = '''from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicNumbers, RSAPrivateNumbers
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePublicNumbers, SECP256R1

def f(n, e, x, y, d):
    a = RSAPublicNumbers(e, n).public_key()
    b = EllipticCurvePublicNumbers(x, y, SECP256R1()).public_key()
    c = ec.derive_private_key(d, ec.SECP384R1())
    t = isinstance(a, RSAPublicNumbers)
'''
    got = scan(tmp_path, src)
    assert [(g[0], g[1]) for g in got] == [(6, "qr.py.rsa-numbers"), (7, "qr.py.ec-numbers"), (8, "qr.py.ec-derive")]


def test_tls_pins_and_negotiated_constants(tmp_path):
    src = '''import ssl
from ssl import PROTOCOL_TLSv1, TLSVersion

a = ssl.SSLContext(ssl.PROTOCOL_SSLv23)
b = ssl.SSLContext(ssl.PROTOCOL_TLS)
c = ssl.SSLContext(PROTOCOL_TLSv1)
d = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
d.minimum_version = TLSVersion.TLSv1_1
d.minimum_version = ssl.TLSVersion.TLSv1_2
'''
    got = scan(tmp_path, src)
    assert [(g[0], g[1], g[2]) for g in got] == [(4, "qr.py.tls-negotiated", "medium"), (5, "qr.py.tls-negotiated", "medium"),
                                                (6, "qr.py.legacy-tls", "high"), (8, "qr.py.legacy-tls", "high")]
    f = {x.line: x for x in code.scan(tmp_path / "m_py")}
    assert f[4].quantum_status == "unknown" and f[6].quantum_status == "broken"


def test_tls_constants_in_tables_comparisons_and_definitions(tmp_path):
    src = '''import ssl
try:
    from ssl import PROTOCOL_TLS
    PROTOCOL_SSLv23 = PROTOCOL_TLS
except ImportError:
    PROTOCOL_SSLv23 = PROTOCOL_TLS = 2

_versions = {
    ssl.PROTOCOL_TLSv1: "TLSv1_METHOD",
    ssl.TLSVersion.TLSv1_1: 3,
}
if version == ssl.PROTOCOL_TLSv1:
    pass
if v not in (None, PROTOCOL_TLS):
    pass
ctx = ssl.SSLContext(ssl.PROTOCOL_TLSv1)
ctx.minimum_version = ssl.TLSVersion.TLSv1
log(is_ok, index, ssl.SSLContext(ssl.PROTOCOL_TLSv1))
_versions[ssl.PROTOCOL_TLSv1_1] = "TLSv1_1_METHOD"
ctx = make(protocols[0], ssl.PROTOCOL_TLSv1)
'''
    got = [(g[0], g[1], g[2]) for g in scan(tmp_path, src)]
    assert got == [(4, "qr.py.tls-negotiated", "medium"),  # the value on the right of a definition
                   (9, "qr.py.legacy-tls", "low"), (10, "qr.py.legacy-tls", "low"), (12, "qr.py.legacy-tls", "low"),
                   (14, "qr.py.tls-negotiated", "low"),
                   (16, "qr.py.legacy-tls", "high"), (17, "qr.py.legacy-tls", "high"),
                   (18, "qr.py.legacy-tls", "high"),  # is_ok and index are names, not `is` or `in`
                   (19, "qr.py.legacy-tls", "low"), (20, "qr.py.legacy-tls", "high")]


def test_files_that_do_not_parse_still_use_qualified_rules(tmp_path):
    src = 'print "python 2"\nimport hashlib\nhashlib.md5("x")\n'
    assert scan(tmp_path, src) == [(3, "qr.py.md5", "high", None)]


def test_a_name_that_runs_into_a_group_is_not_widened_as_a_bare_name():
    from qready.scanners.code import _aliased
    names = ((("rsa", "RSA"), frozenset({"RSA"})),)
    widened = _aliased(r"\brsa\.RSA(?:Private|Public)Numbers\(", (), names)
    assert widened is None  # only a module alias could apply, and there is none
    mods = (("rsa", frozenset({"r"})),)
    widened = _aliased(r"\brsa\.RSA(?:Private|Public)Numbers\(", mods, names)
    assert widened.search("r.RSAPublicNumbers(e, n)") and not widened.search("RSA(e, n)")


def test_every_python_rule_names_whole_attributes():
    """Bare imported names are matched only for whole attribute names in a rule; a rule written as
    mod\\.Prefix(?:A|B) would silently miss `from mod import PrefixA`. Write the names out in full."""
    from qready.rules import RULES
    from qready.scanners.code import _NAME_ENDS, _QUALIFIED
    partial = [(r.id, m.group(0)) for r in RULES if r.id.startswith("qr.py.")
               for m in _QUALIFIED.finditer(r.pattern) if m.group(2) and not _NAME_ENDS.match(r.pattern, m.end())]
    assert partial == []
