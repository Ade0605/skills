"""JSON Web Keys: sizes from the key material, RFC 7638 thumbprints, private material never copied."""

from __future__ import annotations

import base64
import json

from cryptography.hazmat.primitives.asymmetric import ec, ed25519, mldsa, rsa, x25519

from qready import plan
from qready.scanners import jwk, pki


def b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def num(i: int) -> str:
    return b64(i.to_bytes((i.bit_length() + 7) // 8, "big"))


def rsa_jwk(bits, private=False, **extra):
    k = rsa.generate_private_key(public_exponent=65537, key_size=bits)
    pn = k.private_numbers()
    d = {"kty": "RSA", "n": num(pn.public_numbers.n), "e": num(pn.public_numbers.e), **extra}
    if private:
        d["d"] = num(pn.d)
    return d


def ec_jwk(curve, crv, size, **extra):
    p = ec.generate_private_key(curve).public_key().public_numbers()
    return {"kty": "EC", "crv": crv, "x": b64(p.x.to_bytes(size, "big")), "y": b64(p.y.to_bytes(size, "big")), **extra}


# RFC 7638 section 3.1's example key and its thumbprint (also what jwcrypto computes for it)
RFC7638_N = ("0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRX"
             "jBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8"
             "KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_x"
             "BniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw")


def test_rfc7638_example_thumbprint():
    k = {"kty": "RSA", "n": RFC7638_N, "e": "AQAB", "alg": "RS256", "kid": "2011-04-29"}
    assert jwk.thumbprint(k) == "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs"
    assert jwk.describe(k)["params"] == "2048"


def test_a_jwks_file_is_read_key_by_key(tmp_path):
    ml = mldsa.MLDSA65PrivateKey.generate().public_key().public_bytes_raw()
    keys = [rsa_jwk(3072, alg="RS256", use="sig", kid="albion-2026"),
            rsa_jwk(2048, alg="RSA-OAEP-256", use="enc"),
            ec_jwk(ec.SECP384R1(), "P-384", 48, alg="ES384"),
            ec_jwk(ec.SECP256R1(), "P-256", 32, alg="ECDH-ES"),
            {"kty": "OKP", "crv": "Ed25519", "x": b64(ed25519.Ed25519PrivateKey.generate().public_key().public_bytes_raw())},
            {"kty": "OKP", "crv": "X25519", "x": b64(x25519.X25519PrivateKey.generate().public_key().public_bytes_raw())},
            {"kty": "AKP", "alg": "ML-DSA-65", "pub": b64(ml)}]
    wk = tmp_path / ".well-known"
    wk.mkdir()
    (wk / "jwks.json").write_text(json.dumps({"keys": keys}, indent=2))
    got = pki.scan(tmp_path)
    assert [(f.label, f.primitive, f.quantum_status, f.rule_id) for f in got] == [
        ("RSA-3072", "signature", "broken", "qr.jwk.public-key"), ("RSA-2048", "pke", "broken", "qr.jwk.public-key"),
        ("ECDSA-secp384r1", "signature", "broken", "qr.jwk.public-key"),
        ("ECDH-secp256r1", "key-agree", "broken", "qr.jwk.public-key"),
        ("Ed25519", "signature", "broken", "qr.jwk.public-key"), ("X25519", "key-agree", "broken", "qr.jwk.public-key"),
        ("ML-DSA-65", "signature", "resistant", "qr.jwk.public-key")]
    assert all(f.path == ".well-known/jwks.json" and f.line for f in got)
    assert "kid albion-2026" in got[0].snippet and f"thumbprint {jwk.thumbprint(keys[0])}" in got[0].snippet


def test_private_material_is_flagged_and_never_copied(tmp_path):
    priv = rsa_jwk(2048, private=True, kid="leaked")
    secret = {"kty": "oct", "k": b64(b"\x01" * 32), "alg": "HS256"}
    (tmp_path / "signing.jwk").write_text(json.dumps(priv))
    (tmp_path / "config.json").write_text(json.dumps({"auth": {"jwt": {"secret_key": secret}}}))
    got = {f.path: f for f in pki.scan(tmp_path)}
    assert {p: (f.rule_id, f.label) for p, f in got.items()} == {
        "signing.jwk": ("qr.jwk.private-key", "RSA-2048"), "config.json": ("qr.jwk.private-key", "symmetric key (256 bits)")}
    assert priv["d"] not in got["signing.jwk"].snippet and secret["k"] not in got["config.json"].snippet
    assert "thumbprint" not in got["config.json"].snippet  # an oct thumbprint would hash the secret
    assert plan.workstream(got["signing.jwk"]) == "rotate-key"


def test_malformed_keys_and_other_json_are_ignored(tmp_path):
    good = ec_jwk(ec.SECP256R1(), "P-256", 32)
    bad = [dict(good, x=good["x"][:-4]),            # wrong coordinate length for the curve
           dict(good, crv="P-999"),                  # unknown curve
           {"kty": "RSA", "n": "AQAB"},              # no exponent
           {"kty": "RSA", "n": "not base64!", "e": "AQAB"},
           {"kty": "AKP", "alg": "ML-DSA-65", "pub": b64(b"\x00" * 100)},  # wrong size for ML-DSA-65
           {"kty": "XYZ", "x": "AAAA"}]
    (tmp_path / "keys.json").write_text(json.dumps({"keys": bad}))
    (tmp_path / "package.json").write_text(json.dumps({"name": "x", "version": "1.0.0"}))
    (tmp_path / "broken.json").write_text('{"kty": "RSA", ')
    assert pki.scan(tmp_path) == []


def test_jwk_findings_make_a_valid_cbom(tmp_path):
    import pytest
    jsonschema = pytest.importorskip("jsonschema")
    referencing = pytest.importorskip("referencing")
    from pathlib import Path
    from qready import cbom
    schemas = Path(__file__).parent / "fixtures" / "cyclonedx-1.6"
    reg = referencing.Registry()
    for name in ("spdx.schema.json", "jsf-0.82.schema.json"):
        reg = reg.with_resource(name, referencing.Resource.from_contents(json.loads((schemas / name).read_text())))
    v = jsonschema.Draft7Validator(json.loads((schemas / "bom-1.6.schema.json").read_text()), registry=reg)
    ml = mldsa.MLDSA65PrivateKey.generate().public_key().public_bytes_raw()
    keys = [rsa_jwk(2048), ec_jwk(ec.SECP256R1(), "P-256", 32, alg="ECDH-ES"),
            {"kty": "AKP", "alg": "ML-DSA-65", "pub": b64(ml)}, {"kty": "oct", "k": b64(b"\x02" * 32)}]
    (tmp_path / "jwks.json").write_text(json.dumps({"keys": keys}))
    found = pki.scan(tmp_path)
    assert len(found) == 4 and "ML-DSA-65" in found[2].snippet
    bom = cbom.build(found, "Asset")
    assert [f"{list(e.path)}: {e.message}" for e in v.iter_errors(bom)] == []


def test_jwe_ephemeral_keys_duplicates_and_email_kids(tmp_path):
    """RFC 7520-style JWE: the epk is an ECDH key; a key repeated in a file is one key, private if any copy
    is; a kid that is an email address is personal data and is left out."""
    k = ec.generate_private_key(ec.SECP384R1())
    pub = ec_jwk(ec.SECP384R1(), "P-384", 48)
    pn = k.private_numbers()
    epk_pub = {"kty": "EC", "crv": "P-384", "x": b64(pn.public_numbers.x.to_bytes(48, "big")),
               "y": b64(pn.public_numbers.y.to_bytes(48, "big"))}
    epk_priv = dict(epk_pub, d=b64(pn.private_value.to_bytes(48, "big")))
    doc = {"input": {"key": dict(pub, kid="peregrin.took@tuckborough.example", use="sig")},
           "encrypting_key": {"epk": epk_priv},
           "encrypting_content": {"protected": {"alg": "ECDH-ES+A128KW", "epk": epk_pub}},
           "again": {"key": dict(pub, alg="ES384")}}
    (tmp_path / "5_4.json").write_text(json.dumps(doc, indent=2))
    got = pki.scan(tmp_path)
    assert [(f.rule_id, f.label, f.primitive) for f in got] == [
        ("qr.jwk.public-key", "ECDSA-secp384r1", "signature"), ("qr.jwk.private-key", "ECDH-secp384r1", "key-agree")]
    assert all("@" not in f.snippet and "peregrin" not in f.snippet and epk_priv["d"] not in f.snippet for f in got)


def test_key_ids_are_the_spki_of_the_same_key():
    from cryptography.hazmat.primitives.asymmetric import ed448, x448
    from qready.scanners import keyid
    cases = []
    for curve, crv, size in ((ec.SECP256R1(), "P-256", 32), (ec.SECP384R1(), "P-384", 48),
                             (ec.SECP521R1(), "P-521", 66), (ec.SECP256K1(), "secp256k1", 32)):
        k = ec.generate_private_key(curve).public_key()
        p = k.public_numbers()
        cases.append((k, {"kty": "EC", "crv": crv, "x": b64(p.x.to_bytes(size, "big")), "y": b64(p.y.to_bytes(size, "big"))}))
    r = rsa.generate_private_key(public_exponent=65537, key_size=2048).public_key()
    cases.append((r, {"kty": "RSA", "n": num(r.public_numbers().n), "e": num(r.public_numbers().e)}))
    for gen, crv in ((ed25519.Ed25519PrivateKey, "Ed25519"), (ed448.Ed448PrivateKey, "Ed448"),
                     (x25519.X25519PrivateKey, "X25519"), (x448.X448PrivateKey, "X448")):
        k = gen.generate().public_key()
        cases.append((k, {"kty": "OKP", "crv": crv, "x": b64(k.public_bytes_raw())}))
    m = mldsa.MLDSA65PrivateKey.generate().public_key()
    cases.append((m, {"kty": "AKP", "alg": "ML-DSA-65", "pub": b64(m.public_bytes_raw())}))
    for key, j in cases:
        assert jwk.key_id(j) == keyid.of(key) is not None, j["kty"] + j.get("crv", "")
    assert jwk.key_id({"kty": "oct", "k": b64(b"\x01" * 32)}) is None
