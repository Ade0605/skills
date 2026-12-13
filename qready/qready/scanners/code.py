"""Source code scanner: finds calls into crypto APIs in seven languages."""

from __future__ import annotations

from pathlib import Path

from ..models import Finding
from ..rules import RULES, Rule
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex

SNIPPET_RADIUS = 2  # lines either side, so at most 5 lines (spec section 4)


def _params(rule: Rule, match) -> str | None:
    groups = match.groupdict()
    return groups.get("bits") or groups.get("params") or None


def scan_file(root: Path, path: Path, snippets: bool = True) -> list[Finding]:
    suffix = path.suffix
    rules = [r for r in RULES if r.applies_to(suffix)]
    if not rules:
        return []
    raw = path.read_bytes()
    if len(raw) > MAX_FILE_BYTES or b"\x00" in raw[:4096]:
        return []
    text = raw.decode("utf-8", errors="replace")
    lines = text.splitlines()
    # Offsets of the start of each line, to turn a match offset into a line number.
    starts, pos = [], 0
    for line in text.splitlines(keepends=True):
        starts.append(pos)
        pos += len(line)

    rel = rel_path(root, path)
    digest = sha384_hex(raw)
    in_tests = looks_like_test(rel)
    out: list[Finding] = []
    seen: set[tuple[str, int]] = set()
    for rule in rules:
        for m in rule.regex.finditer(text):
            line_no = _line_of(starts, m.start())
            key = (rule.id, line_no)
            if key in seen:
                continue
            seen.add(key)
            snippet = None
            if snippets and lines:
                lo = max(0, line_no - 1 - SNIPPET_RADIUS)
                hi = min(len(lines), line_no + SNIPPET_RADIUS)
                snippet = "\n".join(lines[lo:hi])
            out.append(Finding(
                rule_id=rule.id, module="code", algorithm=rule.algorithm, primitive=rule.primitive,
                quantum_status=rule.status, params=_params(rule, m), path=rel, line=line_no,
                confidence=rule.confidence, fix_hint=rule.fix, file_sha384=digest,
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
