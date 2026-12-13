"""Dependency scanner: crypto libraries declared in package manifests.

A dependency is not a use, so these findings are low confidence and point the reader to the
code that calls the library. Two kinds of finding:

- upgrade: a library that gained post-quantum support in a known version, pinned below it;
- classical-only: a library that implements only classical public-key cryptography (named after
  RSA or an elliptic curve, or a JOSE/JWT library: JOSE has no standard post-quantum algorithm
  yet). Replacing or wrapping it is part of the migration.

Every "from version" below was checked against the project's own changelog or release tags
(December 2026); see PQ_SINCE.
"""

from __future__ import annotations

import json
import re
import tomllib
from pathlib import Path

from ..models import Finding
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex

# (ecosystem, package) -> (first version with ML-KEM/ML-DSA, what it adds, source checked)
PQ_SINCE = {
    ("pypi", "cryptography"): ("48.0.0", "ML-KEM and ML-DSA in the published wheels (OpenSSL 3.5+)", "CHANGELOG.rst"),
    ("pypi", "paramiko"): ("5.1.0", "the mlkem768x25519-sha256 SSH key exchange", "release tag 5.1.0"),
    ("go", "go"): ("1.24", "crypto/mlkem and the X25519MLKEM768 TLS key exchange", "api/go1.24.txt"),
}

_JWT = "Signs tokens with classical algorithms (RS*, PS*, ES*, EdDSA): JOSE has no standard post-quantum algorithm yet. Track ML-DSA for JOSE and keep token lifetimes short."
_CLASSICAL = "Implements only classical public-key cryptography. Find the code that calls it and plan the move to ML-KEM / ML-DSA."
CLASSICAL_ONLY = {
    ("pypi", "rsa"): ("RSA", _CLASSICAL),
    ("pypi", "ecdsa"): ("ECDSA", _CLASSICAL),
    ("pypi", "pyjwt"): ("JWT", _JWT),
    ("pypi", "python-jose"): ("JWT", _JWT),
    ("npm", "node-rsa"): ("RSA", _CLASSICAL),
    ("npm", "elliptic"): ("ECC", _CLASSICAL),
    ("npm", "jsonwebtoken"): ("JWT", _JWT),
    ("npm", "jose"): ("JWT", _JWT),
    ("maven", "io.jsonwebtoken:jjwt-api"): ("JWT", _JWT),
    ("maven", "io.jsonwebtoken:jjwt"): ("JWT", _JWT),
    ("maven", "com.auth0:java-jwt"): ("JWT", _JWT),
    ("maven", "com.nimbusds:nimbus-jose-jwt"): ("JWT", _JWT),
    ("go", "github.com/golang-jwt/jwt/v5"): ("JWT", _JWT),
    ("go", "github.com/golang-jwt/jwt/v4"): ("JWT", _JWT),
    ("cargo", "rsa"): ("RSA", _CLASSICAL),
    ("cargo", "p256"): ("ECC", _CLASSICAL),
    ("cargo", "p384"): ("ECC", _CLASSICAL),
    ("cargo", "ed25519-dalek"): ("Ed25519", _CLASSICAL),
    ("cargo", "x25519-dalek"): ("X25519", _CLASSICAL),
    ("cargo", "jsonwebtoken"): ("JWT", _JWT),
}


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name.strip().lower())


def _vtuple(v: str) -> tuple[int, ...] | None:
    m = re.match(r"\s*v?(\d+(?:\.\d+)*)", v or "")
    return tuple(int(p) for p in m.group(1).split(".")) if m else None


def _below(version: str | None, floor: str) -> bool | None:
    """True if version is below floor, None if unknown."""
    v = _vtuple(version) if version else None
    if v is None:
        return None
    f = _vtuple(floor)
    n = max(len(v), len(f))
    return v + (0,) * (n - len(v)) < f + (0,) * (n - len(f))


# ---- manifest readers: yield (ecosystem, package, version or None, line or None) ----

_REQ = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(?:(==|>=|~=|===)\s*([\w.]+))?")


def _requirements(text: str):
    for no, line in enumerate(text.split("\n"), 1):
        line = line.split("#", 1)[0]
        m = _REQ.match(line)
        if m and not line.lstrip().startswith("-"):
            yield "pypi", _norm(m.group(1)), m.group(3), no


def _line_of(text: str, needle: str) -> int | None:
    i = text.find(needle)
    return text.count("\n", 0, i) + 1 if i >= 0 else None


def _key_line(text: str, key: str) -> int | None:
    m = re.search(rf"^[ \t]*[\"']?{re.escape(key)}[\"']?[ \t]*=", text, re.M | re.I)
    return text.count("\n", 0, m.start()) + 1 if m else None


def _pyproject(text: str):
    data = tomllib.loads(text)
    specs = list(data.get("project", {}).get("dependencies", []))
    for group in data.get("project", {}).get("optional-dependencies", {}).values():
        specs += group
    for spec in specs:
        for eco, name, ver, _ in _requirements(spec):
            yield eco, name, ver, _line_of(text, spec)
    poetry = data.get("tool", {}).get("poetry", {}).get("dependencies", {})
    for name, spec in poetry.items():
        ver = spec if isinstance(spec, str) else spec.get("version") if isinstance(spec, dict) else None
        yield "pypi", _norm(name), (ver or "").lstrip("^~=>< ") or None, _key_line(text, name)


def _package_json(text: str):
    data = json.loads(text)
    for section in ("dependencies", "devDependencies", "peerDependencies"):
        for name, ver in (data.get(section) or {}).items():
            yield "npm", name.lower(), str(ver).lstrip("^~=>< ") or None, _line_of(text, f'"{name}"')


def _go_mod(text: str):
    for no, line in enumerate(text.split("\n"), 1):
        line = line.split("//", 1)[0].strip()
        if m := re.match(r"^go\s+(\d+\.\d+(?:\.\d+)?)$", line):
            yield "go", "go", m.group(1), no
        elif m := re.match(r"^(?:require\s+)?([\w.\-]+\.[\w.\-/]+)\s+(v[\w.\-+]+)$", line):
            yield "go", m.group(1), m.group(2), no


def _pom(text: str):
    for m in re.finditer(r"<dependency>(.*?)</dependency>", text, re.S):
        block = m.group(1)
        g = re.search(r"<groupId>\s*([^<\s]+)", block)
        a = re.search(r"<artifactId>\s*([^<\s]+)", block)
        v = re.search(r"<version>\s*([^<\s]+)", block)
        if g and a:
            yield ("maven", f"{g.group(1)}:{a.group(1)}", v.group(1) if v else None,
                   text.count("\n", 0, m.start(1) + a.start()) + 1)


def _gradle(text: str):
    for m in re.finditer(r"""['"]([\w.\-]+):([\w.\-]+)(?::([\w.\-]+))?['"]""", text):
        yield "maven", f"{m.group(1)}:{m.group(2)}", m.group(3), text.count("\n", 0, m.start()) + 1


def _cargo(text: str):
    data = tomllib.loads(text)
    for section in ("dependencies", "dev-dependencies"):
        for name, spec in (data.get(section) or {}).items():
            ver = spec if isinstance(spec, str) else spec.get("version") if isinstance(spec, dict) else None
            yield "cargo", name.lower(), ver, _key_line(text, name)


def _reader(path: Path):
    name = path.name.lower()
    if re.fullmatch(r"requirements[\w.\-]*\.(txt|in)", name):
        return _requirements
    return {"pyproject.toml": _pyproject, "package.json": _package_json, "go.mod": _go_mod,
            "pom.xml": _pom, "build.gradle": _gradle, "build.gradle.kts": _gradle, "cargo.toml": _cargo}.get(name)


def scan_file(root: Path, path: Path, snippets: bool = True) -> list[Finding]:
    reader = _reader(path)
    if reader is None:
        return []
    raw = path.read_bytes()
    if len(raw) > MAX_FILE_BYTES:
        return []
    text = raw.decode("utf-8", errors="replace")
    rel, digest = rel_path(root, path), sha384_hex(raw)
    lines = text.split("\n")
    out: list[Finding] = []

    def add(rule_id, algorithm, status, params, line, fix):
        out.append(Finding(
            rule_id=rule_id, module="deps", algorithm=algorithm, primitive="library", quantum_status=status,
            params=params, path=rel, line=line, confidence="low", fix_hint=fix, file_sha384=digest,
            snippet=lines[line - 1].strip() if line and snippets else None, in_tests=looks_like_test(rel),
        ))

    try:
        entries = list(reader(text))
    except (ValueError, tomllib.TOMLDecodeError):
        return []
    for eco, name, version, line in entries:
        if (eco, name) in PQ_SINCE:
            floor, adds, _ = PQ_SINCE[(eco, name)]
            below = _below(version, floor)
            label = "Go toolchain" if name == "go" else name
            if below:
                add("qr.dep.pq-upgrade", label, "unknown", version, line,
                    f"Allows {version}, which predates {adds}: require {floor} or later.")
            elif below is None:
                add("qr.dep.pq-upgrade", label, "unknown", None, line,
                    f"Version not pinned: {adds} needs {floor} or later; pin a minimum version.")
        elif (eco, name) in CLASSICAL_ONLY:
            algorithm, fix = CLASSICAL_ONLY[(eco, name)]
            add("qr.dep.classical-only", f"{name} ({algorithm})", "unknown", None, line, fix)
    return out


def scan(root: Path, snippets: bool = True) -> list[Finding]:
    findings: list[Finding] = []
    for path in iter_files(root):
        findings.extend(scan_file(root, path, snippets))
    return findings
