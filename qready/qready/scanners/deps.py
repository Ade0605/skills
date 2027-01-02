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
from . import MAX_FILE_BYTES, iter_files, looks_like_test, note_unreadable, rel_path, sha384_hex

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
        if "// indirect" in line:
            continue  # indirect requirements are transitive: reported from go.sum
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
            if isinstance(spec, dict) and "path" in spec and "version" not in spec:
                continue  # a crate in this repository, not a published dependency
            ver = spec if isinstance(spec, str) else spec.get("version") if isinstance(spec, dict) else None
            yield "cargo", name.lower(), ver, _key_line(text, name)


# ---- lockfile readers: same shape, but every package the build installs, direct or not ----

_LOCK_MAX_BYTES = 64 * 1024 * 1024  # lockfiles of large JavaScript projects run to tens of MB


def _json_key_lines(text: str) -> dict[str, int]:
    """Line of the first `"key": {` for every key, in one pass (lockfiles can hold 100k keys)."""
    lines: dict[str, int] = {}
    line, pos = 1, 0
    for m in re.finditer(r'"([^"\n]+)"\s*:\s*\{', text):
        line += text.count("\n", pos, m.start())
        pos = m.start()
        lines.setdefault(m.group(1), line)
    return lines


def _package_lock(text: str):
    data = json.loads(text)
    where = _json_key_lines(text)
    if isinstance(data.get("packages"), dict):  # lockfileVersion 2 and 3
        for key, info in data["packages"].items():
            if key and isinstance(info, dict) and info.get("version"):
                yield "npm", key.rsplit("node_modules/", 1)[-1].lower(), info["version"], where.get(key)
        return

    def walk(deps):  # lockfileVersion 1: nested "dependencies"
        for name, info in (deps or {}).items():
            if isinstance(info, dict):
                yield "npm", name.lower(), info.get("version"), where.get(name)
                yield from walk(info.get("dependencies"))
    yield from walk(data.get("dependencies"))


def _yarn_lock(text: str):
    """Yarn v1 (`version "1.2.3"`) and Berry (`version: 1.2.3`) lockfiles."""
    lines = text.split("\n")
    for no, line in enumerate(lines, 1):
        if not line or line[0] in " #" or not line.rstrip().endswith(":"):
            continue
        names = set()
        for entry in line.rstrip()[:-1].split(","):
            entry = entry.strip().strip('"')
            at = entry.rfind("@")
            if at > 0:
                names.add(entry[:at].lower())
        version = None
        for nxt in lines[no:no + 6]:
            if m := re.match(r"^\s+version:?\s+\"?([^\"\s]+)", nxt):
                version = m.group(1)
                break
        for name in sorted(names):
            yield "npm", name, version, no


_PNPM_KEY = re.compile(r"^  ['\"]?/?((?:@[^/@\s]+/)?[^@\s'\"(/]+)@([^(:'\"\s]+)")


def _pnpm_lock(text: str):
    in_packages = False
    for no, line in enumerate(text.split("\n"), 1):
        if line and not line[0].isspace():
            in_packages = line.rstrip() in ("packages:", "snapshots:")
        elif in_packages and (m := _PNPM_KEY.match(line)):
            yield "npm", m.group(1).lower(), m.group(2), no


_NAME_VERSION = re.compile(r'^name = "([^"]+)"\s*\nversion = "([^"]+)"', re.M)
_LOCAL_SOURCE = re.compile(r'^source = \{\s*(?:editable|virtual|directory|path)\s*=', re.M)


def _toml_lock(eco: str, registry_only: bool = False):
    """poetry.lock, uv.lock and Cargo.lock list each package as name then version. The project's
    own packages are skipped: in uv.lock they have a local source (editable = "."), in Cargo.lock
    no source at all (workspace members and path crates)."""
    def read(text: str):
        for m in _NAME_VERSION.finditer(text):
            end = text.find("[[package]]", m.end())
            block = text[m.end():end if end != -1 else len(text)]
            if _LOCAL_SOURCE.search(block) or registry_only and not re.search(r"^source = ", block, re.M):
                continue
            name = _norm(m.group(1)) if eco == "pypi" else m.group(1).lower()
            yield eco, name, m.group(2), text.count("\n", 0, m.start()) + 1
    return read


def _pipfile_lock(text: str):
    data = json.loads(text)
    where = _json_key_lines(text)
    for section in ("default", "develop"):
        for name, info in (data.get(section) or {}).items():
            ver = info.get("version", "").lstrip("=") if isinstance(info, dict) else None
            yield "pypi", _norm(name), ver or None, where.get(name)


def _go_sum(text: str):
    for no, line in enumerate(text.split("\n"), 1):
        parts = line.split()
        if len(parts) == 3 and not parts[1].endswith("/go.mod"):
            yield "go", parts[0], parts[1], no


def _gradle_lockfile(text: str):
    for no, line in enumerate(text.split("\n"), 1):
        if m := re.match(r"^([\w.\-]+):([\w.\-]+):([\w.\-]+)=", line):
            yield "maven", f"{m.group(1)}:{m.group(2)}", m.group(3), no


LOCKFILES = {"package-lock.json": _package_lock, "npm-shrinkwrap.json": _package_lock, "yarn.lock": _yarn_lock,
             "pnpm-lock.yaml": _pnpm_lock, "poetry.lock": _toml_lock("pypi"), "uv.lock": _toml_lock("pypi"),
             "pipfile.lock": _pipfile_lock, "cargo.lock": _toml_lock("cargo", registry_only=True), "go.sum": _go_sum,
             "gradle.lockfile": _gradle_lockfile}


def _pipfile(text: str):
    data = tomllib.loads(text)
    for section in ("packages", "dev-packages"):
        for name, spec in (data.get(section) or {}).items():
            ver = spec if isinstance(spec, str) else spec.get("version") if isinstance(spec, dict) else None
            ver = (ver or "").lstrip("^~=>< ")
            yield "pypi", _norm(name), None if ver in ("", "*") else ver, _key_line(text, name)


def _reader(path: Path):
    name = path.name.lower()
    if re.fullmatch(r"requirements[\w.\-]*\.(txt|in)", name):
        return _requirements
    return {"pyproject.toml": _pyproject, "package.json": _package_json, "go.mod": _go_mod,
            "pom.xml": _pom, "build.gradle": _gradle, "build.gradle.kts": _gradle, "cargo.toml": _cargo,
            "pipfile": _pipfile}.get(name)


def scan_file(root: Path, path: Path, snippets: bool = True,
              direct: set[tuple[str, str]] | None = None) -> list[Finding]:
    """Read one manifest or lockfile. For a lockfile, `direct` holds the packages declared in
    manifests in the same folder: those are already reported from the manifest."""
    lock = LOCKFILES.get(path.name.lower())
    reader = lock or _reader(path)
    if reader is None:
        return []
    raw = path.read_bytes()
    if len(raw) > (_LOCK_MAX_BYTES if lock else MAX_FILE_BYTES):
        return []
    text = raw.decode("utf-8", errors="replace")
    rel, digest = rel_path(root, path), sha384_hex(raw)
    lines = text.split("\n")
    out: list[Finding] = []

    def add(rule_id, algorithm, status, params, line, fix, confidence="low"):
        out.append(Finding(
            rule_id=rule_id, module="deps", algorithm=algorithm, primitive="library", quantum_status=status,
            params=params, path=rel, line=line, confidence=confidence, fix_hint=fix, file_sha384=digest,
            snippet=lines[line - 1].strip() if line and snippets else None, in_tests=looks_like_test(rel),
        ))

    try:
        entries = list(reader(text))
    except (ValueError, tomllib.TOMLDecodeError):
        return []
    if lock:
        _lock_findings(entries, direct, add)
        return out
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


def _lock_findings(entries, direct, add):
    """A lockfile gives the version that is actually installed, and the packages nobody declared.
    - A post-quantum-capable library resolved below its first post-quantum version: medium
      confidence, since this is what the build installs.
    - A classical-only library not declared in a manifest beside the lockfile: transitive, pulled
      in by another dependency. Declared ones are already reported from the manifest. With no
      manifest beside the lockfile (direct is None), it is reported without that claim."""
    seen = set()
    for eco, name, version, line in entries:
        if (eco, name, version) in seen:
            continue
        seen.add((eco, name, version))
        if (eco, name) in PQ_SINCE and version:
            floor, adds, _ = PQ_SINCE[(eco, name)]
            if _below(version, floor):
                add("qr.dep.pq-upgrade-locked", name, "unknown", version, line,
                    f"The lockfile installs {version}, which predates {adds}: update it to {floor} or later.",
                    confidence="medium")
        elif (eco, name) in CLASSICAL_ONLY and (direct is None or (eco, name) not in direct):
            algorithm, fix = CLASSICAL_ONLY[(eco, name)]
            if direct is None:
                add("qr.dep.classical-locked", f"{name} ({algorithm})", "unknown", version, line,
                    "Installed by this lockfile; with no manifest beside it, direct and transitive "
                    "dependencies cannot be told apart. " + fix)
            else:
                add("qr.dep.classical-transitive", f"{name} ({algorithm})", "unknown", version, line,
                    "Transitive: pulled in by another dependency, not declared by this project. " + fix)


def scan(root: Path, snippets: bool = True) -> list[Finding]:
    findings: list[Finding] = []
    paths = list(iter_files(root))
    direct: dict[Path, set[tuple[str, str]]] = {}
    for path in paths:  # manifests first, so lockfiles know what is declared beside them
        if _reader(path) and path.name.lower() not in LOCKFILES:
            try:
                findings.extend(scan_file(root, path, snippets))
                text = path.read_text(encoding="utf-8", errors="replace")
            except OSError as err:  # unreadable after all: leave it out and list it, not fail the scan
                note_unreadable(path, err)
                continue
            try:
                direct.setdefault(path.parent, set()).update((e, n) for e, n, _, _ in _reader(path)(text))
            except (ValueError, tomllib.TOMLDecodeError):
                pass
    for path in paths:
        if path.name.lower() in LOCKFILES:
            try:
                findings.extend(scan_file(root, path, snippets, direct.get(path.parent)))
            except OSError as err:
                note_unreadable(path, err)
    return findings
