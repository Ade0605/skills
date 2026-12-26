"""Java and Go patterns from real projects (jsch, nimbus-jose-jwt, jjwt, go-jose, pion/dtls) found in an
accuracy review, with near misses that must stay quiet."""

from __future__ import annotations

from pathlib import Path

from qready.scanners import code


def rules(tmp_path: Path, name: str, src: str):
    (tmp_path / name).write_text(src)
    return [(f.line, f.rule_id, f.confidence) for f in sorted(code.scan(tmp_path), key=lambda f: (f.line, f.rule_id))]


def test_java_jca_names(tmp_path):
    src = '''class K {
  void a() throws Exception {
    Signature.getInstance("EdDSA");
    KeyPairGenerator.getInstance("Ed25519");
    KeyPairGenerator.getInstance("XDH");
    KeyFactory.getInstance("RSA");
    KeyFactory.getInstance("EC", provider);
    Cipher.getInstance("RC4");
    SecretKeyFactory.getInstance("DESede");
    Cipher.getInstance("DES/CBC/PKCS5Padding");
    Signature.getInstance("RSASSA-PSS");
    Signature.getInstance("SHA256withECDSA");
    KeyFactory.getInstance("XDH");
    Cipher.getInstance("DESX");
    MessageDigest.getInstance("SHA-256");
  }
}
'''
    assert rules(tmp_path, "K.java", src) == [
        (3, "qr.java.eddsa-sig", "high"), (4, "qr.java.eddsa-keygen", "high"), (5, "qr.java.xdh-keygen", "high"),
        (6, "qr.java.rsa-keyfactory", "high"), (7, "qr.java.ec-keyfactory", "high"), (8, "qr.java.rc4", "high"),
        (9, "qr.java.3des", "high"), (10, "qr.java.des", "high"), (11, "qr.java.rsa-sig", "high"),
        (12, "qr.java.ecdsa-sig", "high")]


def test_java_signature_names_held_in_constants(tmp_path):
    src = '''class A {
  static final String PSS_JCA_NAME = "RSASSA-PSS";
  A(int n) { this("RS" + n, "SHA" + n + "withRSA"); }
  static final String ES = "SHA384withECDSA";
  static final String DS = "SHA256withDSA";
  String label = "Signed with RSA keys";
  String other = "withRSAKey";
}
'''
    assert rules(tmp_path, "A.java", src) == [(2, "qr.java.rsa-sig-name", "medium"),
                                               (3, "qr.java.rsa-sig-name", "medium"),
                                               (4, "qr.java.ecdsa-sig-name", "medium"),
                                               (5, "qr.java.dsa-sig-name", "medium")]


def test_go_verify_decrypt_and_x_crypto(tmp_path):
    src = '''package p
func f() {
	rsa.VerifyPKCS1v15(pub, crypto.SHA256, h, sig)
	rsa.DecryptOAEP(sha256.New(), nil, priv, ct, nil)
	ecdsa.VerifyASN1(pub, h, sig)
	ed25519.Verify(pub, msg, sig)
	curve25519.X25519(priv, pub)
	dsa.GenerateKey(&k, rand.Reader)
	rsa.PublicKey{}
	elliptic.P256()
}
'''
    assert [r[1] for r in rules(tmp_path, "p.go", src)] == [
        "qr.go.rsa-sign", "qr.go.rsa-enc", "qr.go.ecdsa", "qr.go.ed25519", "qr.go.x25519", "qr.go.dsa"]


def test_test_folders_by_convention():
    from qready.scanners import looks_like_test
    for rel in ("regress/misc/sk-dummy/sk-dummy.c", "regress/unittests/sshkey/testdata/rsa_1", "pkg/testdata/key.pem", "src/__tests__/a.js",
                "jose-util/jose-util.t", "t/basic.t", "spec/fixtures/k.pem", "tests/x.py", "a_test.go"):
        assert looks_like_test(rel), rel
    for rel in ("src/main.c", "notes.txt", "contest/run.c", "attestation.go", "latest/app.js", "dist/x.js"):
        assert not looks_like_test(rel), rel


def test_hash_inside_hmac_is_not_a_collision_risk(tmp_path):
    (tmp_path / "h.c").write_text('''int f(void) {
    HMAC_Init_ex(ctx, key, (int)keylen, EVP_md5(), NULL);
    PKCS5_PBKDF2_HMAC(pw, n, salt, sl, 10000, EVP_sha1(), 32, out);
    md = EVP_sha1();
    id = OCSP_cert_to_id(EVP_sha1(), cert, issuer);
}
''')
    (tmp_path / "h.py").write_text('''import hashlib, hmac
mac = hmac.new(key, msg, hashlib.sha1).digest()
digest = hashlib.sha1(data).hexdigest()
k = hmac.new(hashlib.sha1(pw).digest(), msg, "sha256")
''')
    (tmp_path / "h.js").write_text("const mac = createHmac('sha1', createHash('sha1').update(pw).digest());\n")
    got = sorted((f.path, f.line, f.rule_id, f.algorithm, f.primitive, f.quantum_status) for f in code.scan(tmp_path))
    assert got == [
        ("h.c", 2, "qr.c.md5+hmac", "HMAC-MD5", "mac", "weakened"),
        ("h.c", 3, "qr.c.sha1+hmac", "HMAC-SHA-1", "mac", "weakened"),
        ("h.c", 4, "qr.c.sha1", "SHA-1", "hash", "broken"),
        ("h.c", 5, "qr.c.sha1", "SHA-1", "hash", "broken"),
        ("h.js", 1, "qr.js.sha1", "SHA-1", "hash", "broken"),
        ("h.py", 2, "qr.py.sha1+hmac", "HMAC-SHA-1", "mac", "weakened"),
        ("h.py", 3, "qr.py.sha1", "SHA-1", "hash", "broken"),
        ("h.py", 4, "qr.py.sha1", "SHA-1", "hash", "broken")]


def test_csharp_keys_from_certificates_and_paddings(tmp_path):
    src = """class S {
    byte[] Sign(X509Certificate2 cert, byte[] data) {
        using var rsa = cert.GetRSAPrivateKey();
        return rsa.SignData(data, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    }
    bool V(X509Certificate2 cert) => cert.GetECDsaPublicKey() != null;
    byte[] E(RSA r, byte[] d) => r.Encrypt(d, RSAEncryptionPadding.OaepSHA256);
    void D() { var d = DSA.Create(); var c = new RSACng(3072); var h = new SHA1Managed(); var m = MD5.HashData(x); }
    void N() { var s = SHA256.Create(); var p = RSASignaturePaddingMode.Pss; }
}
"""
    got = rules(tmp_path, "S.cs", src)
    assert [(line, rule) for line, rule, _ in got] == [
        (3, "qr.cs.rsa-cert"), (4, "qr.cs.rsa-sig"), (6, "qr.cs.ecdsa-cert"), (7, "qr.cs.rsa-enc"),
        (8, "qr.cs.dsa"), (8, "qr.cs.md5"), (8, "qr.cs.rsa"), (8, "qr.cs.sha1")]
