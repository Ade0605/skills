"""Certificates and keys inside configuration files (scanners/embedded.py).

The Kubernetes layouts are the ones kubectl itself writes (checked with kubectl v1.38.0: `create secret tls`,
`create secret generic --from-file`, `create configmap --from-file`, and `config set-cluster/set-credentials
--embed-certs`). Keys are made here at test time; no private key is committed.
"""

from __future__ import annotations

import base64
import datetime
import json

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa
from cryptography.x509.oid import NameOID

from qready import cbom
from qready.scanners import keyid, pki


def _cert(key, cn: str, signer=None, until=(2031, 1, 1)) -> x509.Certificate:
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])
    signer = signer or key
    algo = None if isinstance(signer, ed25519.Ed25519PrivateKey) else hashes.SHA256()
    return (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(datetime.datetime(2026, 1, 1))
            .not_valid_after(datetime.datetime(*until)).sign(signer, algo))


def _pem(cert) -> bytes:
    return cert.public_bytes(serialization.Encoding.PEM)


def _key_pem(key, fmt=serialization.PrivateFormat.PKCS8, enc=serialization.NoEncryption()) -> bytes:
    return key.private_bytes(serialization.Encoding.PEM, fmt, enc)


def _b64(data: bytes) -> str:
    return base64.b64encode(data).decode()


def _scan(tmp_path):
    return sorted(pki.scan(tmp_path), key=lambda f: (f.path, f.line or 0, f.rule_id))


def test_kubernetes_tls_secret_and_kubeconfig(tmp_path):
    tls = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    ca = ec.generate_private_key(ec.SECP384R1())
    client = ed25519.Ed25519PrivateKey.generate()
    (tmp_path / "secret.yaml").write_text(
        "apiVersion: v1\ndata:\n"
        f"  tls.crt: {_b64(_pem(_cert(tls, 'shop.example')))}\n"
        f"  tls.key: {_b64(_key_pem(tls, serialization.PrivateFormat.TraditionalOpenSSL))}\n"
        "kind: Secret\nmetadata:\n  name: shop-tls\ntype: kubernetes.io/tls\n")
    kube = (tmp_path / ".kube")
    kube.mkdir()
    (kube / "config").write_text(
        "apiVersion: v1\nclusters:\n- cluster:\n"
        f"    certificate-authority-data: {_b64(_pem(_cert(ca, 'Cluster CA', until=(2036, 1, 1))))}\n"
        "    server: https://k8s.example:6443\n  name: c\nkind: Config\nusers:\n- name: ops\n  user:\n"
        f"    client-certificate-data: {_b64(_pem(_cert(client, 'ops', signer=ca)))}\n"
        f"    client-key-data: {_b64(_key_pem(client))}\n")
    got = [(f.rule_id, f.path, f.line, f.label, f.key_id) for f in _scan(tmp_path)]
    assert got == [
        ("qr.pki.certificate", ".kube/config", 4, "ECDSA-secp384r1", keyid.of(ca.public_key())),
        ("qr.pki.certificate", ".kube/config", 11, "Ed25519", keyid.of(client.public_key())),
        ("qr.pki.private-key", ".kube/config", 12, "Ed25519", keyid.of(client.public_key())),
        ("qr.pki.certificate", "secret.yaml", 3, "RSA-3072", keyid.of(tls.public_key())),
        ("qr.pki.private-key", "secret.yaml", 4, "RSA-3072", keyid.of(tls.public_key())),
    ]
    findings = _scan(tmp_path)
    assert findings[0].snippet.startswith("certificate base64-encoded PEM in certificate-authority-data: CN=Cluster CA;")
    assert findings[0].not_after == "2036-01-01T00:00:00Z"
    key = findings[4]
    assert key.snippet == ("private key (RSA PRIVATE KEY) base64-encoded PEM in tls.key; only the header is kept")
    assert key.quantum_status == "broken" and "secrets manager" in key.fix_hint
    # nothing of any key is kept
    raw = json.dumps([f.__dict__ for f in findings], default=str)
    assert "MII" not in raw and "LS0t" not in raw


def test_inline_pem_in_values_json_and_saml(tmp_path):
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    p = ec.generate_private_key(ec.SECP256R1())
    pem = _pem(_cert(k, "app.example")).decode()
    (tmp_path / "values.yaml").write_text("ingress:\n  tls:\n    certificate: |\n" +
                                          "".join("      " + ln + "\n" for ln in pem.splitlines()))
    pub = p.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
    (tmp_path / "app.json").write_text(json.dumps({"signing": {"publicKey": pub.decode(), "cert": pem}}))
    der = _cert(p, "idp.example").public_bytes(serialization.Encoding.DER)
    wrapped = "\n".join(_b64(der)[i:i + 64] for i in range(0, len(_b64(der)), 64))
    (tmp_path / "idp-metadata.xml").write_text(
        '<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" '
        'xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><md:IDPSSODescriptor><md:KeyDescriptor use="signing">'
        f"<ds:KeyInfo><ds:X509Data><ds:X509Certificate>\n{wrapped}\n</ds:X509Certificate></ds:X509Data>"
        "</ds:KeyInfo></md:KeyDescriptor></md:IDPSSODescriptor></md:EntityDescriptor>\n")
    got = [(f.rule_id, f.path, f.label, f.key_id, f.snippet.split(":")[0]) for f in _scan(tmp_path)]
    assert got == [
        ("qr.pki.certificate", "app.json", "RSA-2048", keyid.of(k.public_key()), "certificate inline in cert"),
        ("qr.pki.public-key", "app.json", "ECDSA-secp256r1", keyid.of(p.public_key()), "public key inline in publicKey"),
        ("qr.pki.certificate", "idp-metadata.xml", "ECDSA-secp256r1", keyid.of(p.public_key()),
         "certificate base64 DER in X509Certificate"),
        ("qr.pki.certificate", "values.yaml", "RSA-2048", keyid.of(k.public_key()), "certificate inline in certificate"),
    ]


def test_keys_left_to_other_rules_encrypted_keys_and_noise(tmp_path):
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    # a plain RSA PRIVATE KEY block is already reported by qr.any.rsa-private-key: not twice
    trad = _key_pem(k, serialization.PrivateFormat.TraditionalOpenSSL).decode()
    (tmp_path / "plain.yaml").write_text("key: |\n" + "".join("  " + ln + "\n" for ln in trad.splitlines()))
    enc = _key_pem(k, enc=serialization.BestAvailableEncryption(b"pw"))
    (tmp_path / "enc.json").write_text(json.dumps({"key": enc.decode()}))
    legacy = _key_pem(k, serialization.PrivateFormat.TraditionalOpenSSL, serialization.BestAvailableEncryption(b"pw"))
    (tmp_path / "legacy.yaml").write_text(f"data:\n  tls.key: {_b64(legacy)}\n")
    (tmp_path / "noise.yaml").write_text(f"blob: {_b64(bytes(range(256)) * 2)}\nhash: {'A' * 200}\n")
    (tmp_path / "code.py").write_text(f"C = '{_b64(_pem(_cert(k, 'x')))}'\n")  # not a configuration file
    got = [(f.path, f.rule_id, f.label, f.key_id, f.snippet) for f in _scan(tmp_path)]
    assert got == [
        ("enc.json", "qr.pki.private-key", "unknown", None,
         "private key (encrypted, ENCRYPTED PRIVATE KEY) inline in key; only the header is kept"),
        ("legacy.yaml", "qr.pki.private-key", "unknown", None,
         "private key (encrypted, RSA PRIVATE KEY) base64-encoded PEM in tls.key; only the header is kept"),
    ]


def test_cbom_and_inventory(tmp_path):
    from qready import key_inventory
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    (tmp_path / "secret.yaml").write_text(f"data:\n  tls.crt: {_b64(_pem(_cert(k, 'a.example')))}\n"
                                          f"  tls.key: {_b64(_key_pem(k))}\n")
    findings = pki.scan(tmp_path)
    bom = cbom.build(findings, "A")
    certs = [c for c in bom["components"] if c.get("cryptoProperties", {}).get("assetType") == "certificate"]
    assert len(certs) == 1 and "certificateExtension" not in certs[0]["cryptoProperties"]["certificateProperties"]
    keys = {c["cryptoProperties"]["relatedCryptoMaterialProperties"]["type"]: c for c in bom["components"]
            if c.get("cryptoProperties", {}).get("assetType") == "related-crypto-material"}
    assert set(keys) == {"public-key", "private-key"}
    assert keys["private-key"]["cryptoProperties"]["relatedCryptoMaterialProperties"]["format"] == "PEM or PKCS#8 private key"
    inv = key_inventory.build([({"id": "a", "asset": "A"}, findings)])
    assert inv["totals"]["keys"] == 1 and inv["totals"]["private_exposed"] == 1


def test_list_items_and_single_line_saml_counted_once(tmp_path):
    k = ec.generate_private_key(ec.SECP256R1())
    der = _b64(_cert(k, "idp.example").public_bytes(serialization.Encoding.DER))
    (tmp_path / "saml.json").write_text('{\n  "x509certMulti": {\n    "signing": [\n      "' + der + '",\n      "' + der +
                                        '"\n    ],\n    "encryption": [\n      "' + der + '"\n    ]\n  }\n}\n')
    (tmp_path / "trust.yaml").write_text(f"caBundle:\n  - {_b64(_pem(_cert(k, 'ca.example')))}\n")
    (tmp_path / "md.xml").write_text(f"<ds:X509Certificate>{der}</ds:X509Certificate>\n")
    got = [(f.path, f.line, f.snippet.split(":")[0]) for f in _scan(tmp_path)]
    assert got == [("md.xml", 1, "certificate base64 DER in X509Certificate"),
                   ("saml.json", 4, "certificate base64 DER in signing"),
                   ("saml.json", 5, "certificate base64 DER in signing"),
                   ("saml.json", 8, "certificate base64 DER in encryption"),
                   ("trust.yaml", 2, "certificate base64-encoded PEM in caBundle")]
