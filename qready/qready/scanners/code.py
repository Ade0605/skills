"""Source code scanner: finds calls into crypto APIs in seven languages."""

from __future__ import annotations

import re
from pathlib import Path

from ..lexer import code_view
from ..models import Finding
from ..rules import RULES, Rule
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex

SNIPPET_RADIUS = 2  # lines either side, so at most 5 lines (spec section 4)


# Key sizes below these are already weak today, before any quantum computer.
_CLASSICALLY_WEAK_BITS = {"RSA": 2048, "DSA": 2048, "DH": 2048}
_JAVA_INIT = re.compile(r"\.initialize\(\s*(?P<bits>\d{3,5})\b")
_JAVA_INIT_WINDOW = 400  # characters after KeyPairGenerator.getInstance to look for initialize(n)


def _resolve_var(name: str, view: str) -> str | None:
    """Find a single integer constant assigned to name in the same file (bits = 2048)."""
    rx = re.compile(rf"(?:^|[\s(,;{{])(?:(?:const|var|final|static|private|public|int|let)\s+)*"
                    rf"{re.escape(name)}\s*(?::\s*\w+\s*)?:?=\s*(\d{{3,5}})\b", re.M)
    values = {m.group(1) for m in rx.finditer(view)}
    return values.pop() if len(values) == 1 else None


def _params(rule: Rule, match, view: str) -> str | None:
    groups = match.groupdict()
    for key in ("bits", "bits2", "params"):
        if groups.get(key):
            return groups[key]
    if groups.get("bitsvar"):
        return _resolve_var(groups["bitsvar"], view)
    if rule.id == "qr.java.rsa-keygen":
        m = _JAVA_INIT.search(view, match.end(), match.end() + _JAVA_INIT_WINDOW)
        return m.group("bits") if m else None
    return None


def _fix_hint(rule: Rule, params: str | None) -> str:
    floor = _CLASSICALLY_WEAK_BITS.get(rule.algorithm)
    if floor and params and params.isdigit() and int(params) < floor:
        return f"{params}-bit {rule.algorithm} is already weak today, before any quantum computer: replace it now. " + rule.fix
    return rule.fix


# A bare class name inside isinstance()/issubclass() or a type annotation is a type check, not a
# key operation: keep it as evidence the code handles that key type, but at low confidence.
_TYPE_CONTEXT = re.compile(
    r"(?:\b(?:isinstance|issubclass)\([^()]*|(?:->|\w\s*:)\s*[\w.\[\], |\"']*|\b(?:Union|Optional|Type|type)\[[\w.\[\], |]*)$")
_TYPE_WINDOW = 120
TYPE_REF_FIX = "Type check or annotation, not a key operation: find where this key type is created or loaded. "


def _is_type_reference(rule: Rule, view: str, start: int, end: int) -> bool:
    if not rule.id.startswith("qr.py.") or r"\(" in rule.pattern:
        return False  # only bare class-name rules (X25519PrivateKey, MLKEM768PrivateKey, ...)
    if view[end:end + 1] in (".", "("):
        return False  # X25519PrivateKey.generate() or a constructor call is a key operation
    before = view[max(0, start - _TYPE_WINDOW):start].split("\n")[-1]
    return bool(_TYPE_CONTEXT.search(before))


def _line_starts(text: str) -> list[int]:
    starts = [0]
    i = text.find("\n")
    while i != -1:
        starts.append(i + 1)
        i = text.find("\n", i + 1)
    return starts


def scan_file(root: Path, path: Path, snippets: bool = True) -> list[Finding]:
    suffix = path.suffix
    rules = [r for r in RULES if r.applies_to(suffix)]
    if not rules:
        return []
    raw = path.read_bytes()
    if len(raw) > MAX_FILE_BYTES or b"\x00" in raw[:4096]:
        return []
    text = raw.decode("utf-8", errors="replace")
    view = code_view(text, suffix)  # comments, Python strings and imports blanked
    lines = text.split("\n")
    starts = _line_starts(text)

    rel = rel_path(root, path)
    digest = sha384_hex(raw)
    in_tests = looks_like_test(rel)
    out: list[Finding] = []
    seen: set[tuple[str, int]] = set()
    for rule in rules:
        # Language rules read live code only; raw-text rules (keys pasted into files) read everything.
        haystack = text if "*" in rule.exts else view
        for m in rule.regex.finditer(haystack):
            line_no = _line_of(starts, m.start())
            key = (rule.id, line_no)
            if key in seen:
                continue
            seen.add(key)
            snippet = None
            if snippets and lines and "*" in rule.exts:
                # A private key in a file: keep only its BEGIN header. The lines around it are key
                # material, which must never be copied into the evidence.
                snippet = m.group(0)
            elif snippets and lines:
                lo = max(0, line_no - 1 - SNIPPET_RADIUS)
                hi = min(len(lines), line_no + SNIPPET_RADIUS)
                snippet = "\n".join(lines[lo:hi]).rstrip("\r")
            params = _params(rule, m, view)
            confidence, fix = rule.confidence, _fix_hint(rule, params)
            if _is_type_reference(rule, view, m.start(), m.end()):
                confidence, fix = "low", TYPE_REF_FIX + fix
            out.append(Finding(
                rule_id=rule.id, module="code", algorithm=rule.algorithm, primitive=rule.primitive,
                quantum_status=rule.status, params=params, path=rel, line=line_no,
                confidence=confidence, fix_hint=fix, file_sha384=digest,
                snippet=snippet, in_tests=in_tests,
            ))
    return out


def _line_of(starts: list[int], offset: int) -> int:
    lo, hi = 0, len(starts) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if starts[mid] <= offset:
            lo = mid
        else:
            hi = mid - 1
    return lo + 1


HYBRID_FIX = ("Appears to be the classical half of a hybrid with ML-KEM in the same file, which stays "
              "quantum-safe while ML-KEM holds: confirm the two are combined, then no action.")


def mark_hybrids(findings: list[Finding]) -> list[Finding]:
    """A classical key agreement in the same file as ML-KEM is most likely one half of a hybrid
    (for example X25519MLKEM768), so it is not quantum-vulnerable on its own. Lower its status to
    resistant but drop confidence to medium, so an assessor confirms it."""
    pq_files = {f.path for f in findings if f.primitive == "kem" and f.quantum_status == "resistant"}
    for f in findings:
        if f.path in pq_files and f.primitive == "key-agree" and f.quantum_status == "broken":
            f.quantum_status = "resistant"
            f.confidence = "medium"
            f.fix_hint = HYBRID_FIX
            f.params = "hybrid with ML-KEM"
            f.rule_id += "+hybrid"
    return findings


def scan(root: Path, snippets: bool = True) -> list[Finding]:
    findings: list[Finding] = []
    for path in iter_files(root):
        findings.extend(scan_file(root, path, snippets))
    return mark_hybrids(findings)
