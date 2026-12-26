"""JavaScript patterns from real packages (jose, ssh2, sshpk, web-push) found in an accuracy review."""

from __future__ import annotations

from pathlib import Path

from qready.scanners import code, skipped_folders


def scan(tmp_path: Path, src: str, name: str = "m.js"):
    (tmp_path / name).write_text(src)
    return sorted((f.line, f.rule_id, f.algorithm, f.params) for f in code.scan(tmp_path))


def test_webcrypto_algorithm_objects(tmp_path):
    src = '''const a = { name: "ECDSA", namedCurve: crv };
const b = { name: saltLength ? "RSA-PSS" : "RSASSA-PKCS1-v1_5", hash };
const c = { name: "Ed25519" };
const d = { name: "X25519" };
const e = { name: "ECDH", namedCurve: "P-256" };
if (key.algorithm.name === "X25519") {}
const f = { name: "AES-GCM", length: 256 };
const g = { kind: "x", name: other, label: "ECDSA" };
'''
    got = [(g[0], g[1]) for g in scan(tmp_path, src)]
    assert got == [(1, "qr.js.webcrypto-ecdsa"), (2, "qr.js.webcrypto-rsa"), (3, "qr.js.webcrypto-eddsa"),
                   (4, "qr.js.webcrypto-x25519"), (5, "qr.js.ecdh")]


def test_node_key_pairs_are_named_by_algorithm(tmp_path):
    src = '''crypto.generateKeyPairSync("ed25519");
crypto.generateKeyPair("ec", { namedCurve: "P-256" }, cb);
crypto.generateKeyPairSync("x25519");
'''
    assert scan(tmp_path, src) == [(1, "qr.js.eddsa-keypair", "EdDSA", "ed25519"),
                                   (2, "qr.js.ec-keypair", "ECC", None),
                                   (3, "qr.js.x25519", "X25519", None)]


def test_build_output_is_read_unless_its_source_is_beside_it(tmp_path):
    pkg = tmp_path / "pkg"
    (pkg / "dist").mkdir(parents=True)
    (pkg / "package.json").write_text("{}")
    (pkg / "dist" / "index.js").write_text('crypto.createHash("md5")\n')
    assert [f.path for f in code.scan(pkg)] == ["dist/index.js"]  # a shipped package: dist is the code
    assert skipped_folders(pkg) == []

    repo = tmp_path / "repo"
    for d in ("src", "dist", "node_modules/lib"):
        (repo / d).mkdir(parents=True)
    (repo / "src" / "a.js").write_text('crypto.createHash("md5")\n')
    (repo / "dist" / "a.js").write_text('crypto.createHash("md5")\n')
    (repo / "node_modules" / "lib" / "x.js").write_text('crypto.createHash("md5")\n')
    assert [f.path for f in code.scan(repo)] == ["src/a.js"]
    assert skipped_folders(repo) == [
        {"path": "dist", "reason": "build output, made from src beside it"},
        {"path": "node_modules", "reason": "third-party code, covered by the dependency findings"}]

    java = tmp_path / "java"
    (java / "target").mkdir(parents=True)
    (java / "pom.xml").write_text("<project/>")
    (java / "target" / "Gen.java").write_text('MessageDigest.getInstance("MD5");\n')
    assert code.scan(java) == [] and skipped_folders(java)[0]["path"] == "target"


def test_a_pem_header_alone_is_not_a_key(tmp_path):
    from qready.rules import _pem
    body = "MIIEowIBAAKCAQEA" + "Qready0fakeKeyBody" * 4
    cases = {
        "Parser.java": f'private static final byte[] begin = Util.str2byte("{_pem("RSA ")}");\n',
        "check.go": f'if strings.HasPrefix(s, "{_pem("EC ")}") {{\n',
        "Key.java": f'String k = "{_pem("RSA ")}\\n" +\n    "{body}\\n";\n',
        "enc.pem": f'{_pem("RSA ")}\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0011AABB\n\n{body}\n',
        "one.js": f'const k = `{_pem("OPENSSH ")}\\n{body}`;\n',
        "fixed.h": f'#define K \\\n  "{_pem("OPENSSH ")}\\n"\\\n  "{body}\\n"\\\n',
        "cli.t": f'  > {_pem("RSA ")}\n  > {body}\n',
        "doc.c": f' * {_pem("EC ")}\n * {body}\n',
        "example.c": f'"{_pem("RSA ")}\\n"\\\n"{"X" * 64}\\n"\\\n',
        "gen.js": "let privateB64 = '" + _pem("OPENSSH ") + "\\n';\nlet publicB64;\n",
    }
    for name, src in cases.items():
        (tmp_path / name).write_text(src)
    found = sorted(f.path for f in code.scan(tmp_path) if f.rule_id.startswith("qr.any."))
    assert found == ["Key.java", "cli.t", "doc.c", "enc.pem", "fixed.h", "one.js"]


def test_node_rsa_by_name_and_rsa_only_calls(tmp_path):
    src = """const s = crypto.createSign('RSA-SHA256');
const v = crypto.createVerify("RSA-SHA1");
const ct = crypto.publicEncrypt(pub, buf);
const pt = crypto.privateDecrypt({ key, oaepHash: 'sha256' }, ct);
const any = crypto.createSign('sha256');
const h = crypto.createHmac(alg, secret);
"""
    assert [(g[0], g[1]) for g in scan(tmp_path, src)] == [
        (1, "qr.js.rsa-sign"), (2, "qr.js.rsa-sign"), (3, "qr.js.rsa-enc"), (4, "qr.js.rsa-enc")]
