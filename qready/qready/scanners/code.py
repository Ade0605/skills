"""Source code scanner: finds calls into crypto APIs in seven languages."""

from __future__ import annotations

import ast
import re
from functools import lru_cache
from pathlib import Path

from ..lexer import code_view
from ..models import Finding
from ..rules import RULES, Rule
from . import MAX_FILE_BYTES, iter_files, looks_like_test, note_unreadable, rel_path, sha384_hex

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


_TYPE_CALLS = {"isinstance", "issubclass"}
_TYPE_SUBSCRIPTS = {"Union", "Optional", "Type", "type", "tuple", "Tuple", "list", "List", "dict", "Dict",
                    "set", "Set", "frozenset", "FrozenSet", "Sequence", "Iterable", "ClassVar", "Final", "Annotated"}
_ENCLOSING_WINDOW = 600
_NAME_BEFORE = re.compile(r"([A-Za-z_][\w.]*)\s*$")


def _in_type_brackets(view: str, start: int) -> bool:
    """True if the match sits inside isinstance(...)/issubclass(...) or a typing subscript such as
    Union[...], however many lines and nested tuples away the opening bracket is."""
    depth, i, lo = 0, start - 1, max(0, start - _ENCLOSING_WINDOW)
    while i >= lo:
        c = view[i]
        if c in ")]}":
            depth += 1
        elif c in "([{":
            if depth:
                depth -= 1
            else:
                m = _NAME_BEFORE.search(view[max(lo, i - 80):i])
                name = m.group(1).rsplit(".", 1)[-1] if m else ""
                if (c == "(" and name in _TYPE_CALLS) or (c == "[" and name in _TYPE_SUBSCRIPTS):
                    return True
                if name or c == "{":
                    return False  # inside some other call or subscript: a real use
                # a bare tuple or list, such as isinstance(key, (A, B)): look one level further out
        i -= 1
    return False


def _is_type_reference(rule: Rule, view: str, start: int, end: int) -> bool:
    if not rule.id.startswith("qr.py.") or r"\(" in rule.pattern:
        return False  # only bare class-name rules (X25519PrivateKey, MLKEM768PrivateKey, ...)
    if view[end:end + 1] in (".", "("):
        return False  # X25519PrivateKey.generate() or a constructor call is a key operation
    before = view[max(0, start - _TYPE_WINDOW):start].split("\n")[-1]
    return bool(_TYPE_CONTEXT.search(before)) or _in_type_brackets(view, start)


# ---- Python imports: `from ...ec import ECDSA` makes a bare ECDSA(...) call an ec.ECDSA(...) call ----

# The qualifier a rule uses, and the package an import of it must come from to count.
_PY_ROOTS = {
    "ec": ("cryptography",), "rsa": ("cryptography",), "dsa": ("cryptography",), "dh": ("cryptography",),
    "padding": ("cryptography",), "hashes": ("cryptography",), "algorithms": ("cryptography",),
    "hashlib": ("hashlib",), "ssl": ("ssl",), "TLSVersion": ("ssl",),
    **{m: ("Crypto", "Cryptodome") for m in ("RSA", "ECC", "DSA", "AES", "DES", "DES3", "ARC4", "MD5", "SHA1",
                                             "SHA256", "PKCS1_OAEP", "PKCS1_v1_5", "pkcs1_15", "pss", "DSS")},
}
# Constants (ssl.PROTOCOL_TLSv1, TLSVersion.TLSv1) are passed, not called: a bare imported name counts
# without a call. Elsewhere a bare name must be called, so a variable that shares its name is not matched.
_CONSTANT_QUALIFIERS = {"ssl", "TLSVersion"}
_NAME_ENDS = re.compile(r"\\[(b)]|$|\||\)")  # \(  \b  \)  end  |  )
_QUALIFIED = re.compile(r"\\b([A-Za-z_]\w*)\\\.([A-Za-z_]\w*)?")


def _py_imports(text: str) -> tuple[dict[str, set[str]], dict[tuple[str, str], set[str]]]:
    """Module aliases {module: {alias}} and imported names {(module, name): {alias}} from the
    crypto packages in _PY_ROOTS."""
    mods: dict[str, set[str]] = {}
    names: dict[tuple[str, str], set[str]] = {}
    try:
        tree = ast.parse(text)
    except (SyntaxError, ValueError):
        return mods, names

    def ok(module: str, qualifier: str) -> bool:
        return module.split(".")[0] in _PY_ROOTS.get(qualifier, ())

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for a in node.names:
                last = a.name.rsplit(".", 1)[-1]
                if a.asname and ok(a.name, last):
                    mods.setdefault(last, set()).add(a.asname)
        elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
            last = node.module.rsplit(".", 1)[-1]
            for a in node.names:
                if a.asname and ok(node.module, a.name):  # from cryptography...asymmetric import ec as e
                    mods.setdefault(a.name, set()).add(a.asname)
                if ok(node.module, last):  # from cryptography...asymmetric.ec import ECDSA [as E]
                    names.setdefault((last, a.name), set()).add(a.asname or a.name)
    return mods, names


@lru_cache(maxsize=4096)
def _aliased(pattern: str, mods: tuple, names: tuple) -> re.Pattern | None:
    """The rule's pattern, widened to accept the file's import aliases; None if nothing changes."""
    mods_d, names_d = dict(mods), dict(names)
    changed = False

    def widen(m: re.Match) -> str:
        nonlocal changed
        mod, name = m.group(1), m.group(2)
        forms = [re.escape(a) for a in sorted(mods_d.get(mod, ()))]
        qualified = rf"\b(?:{'|'.join([mod, *forms])})\." if forms else rf"\b{mod}\."
        if name is not None and not _NAME_ENDS.match(pattern, m.end()):
            # The name runs on into a group, as in rsa\.RSA(?:Private|Public)Numbers: the whole name
            # is not known here, so only the module alias can be applied.
            changed |= bool(forms)
            return qualified + name
        if name is None:
            # The qualifier is followed by a group that reads the name itself, such as
            # ec.(?P<params>SECP\d+R1): accept a bare imported name there too (only unaliased ones,
            # since the group must match the real name).
            imported = sorted(n for (q, n), al in names_d.items() if q == mod and n != "*" and n in al)
            changed |= bool(forms or imported)
            if not imported:
                return qualified
            look = "|".join(re.escape(n) for n in imported)
            return rf"(?:{qualified}|(?<![\w.])(?=(?:{look})\b))"
        bare = set(names_d.get((mod, name), frozenset()))
        if (mod, "*") in names_d:  # from cryptography...asymmetric.ec import *
            bare.add(name)
        changed |= bool(forms or bare)
        alt = [qualified + name]
        # A bare name must be called (or, for hash functions, passed on); never `def md5(`.
        # a constant must not be the target of an assignment (PROTOCOL_TLS = 2 defines a fallback)
        call = r"(?!\s*=[^=])" if mod in _CONSTANT_QUALIFIERS else r"(?=\s*\()"
        alt += [rf"(?<![\w.])(?<!def ){re.escape(a)}{call}" for a in sorted(set(bare))]
        return "(?:" + "|".join(alt) + ")"

    widened = _QUALIFIED.sub(widen, pattern)
    return re.compile(widened) if changed else None


_HASHLIB_NEW = re.compile(r"\bhashlib\.new\(\s*")
_HASHLIB_NEW_NAME = re.compile(r"""['"](?P<name>[A-Za-z0-9_-]+)['"]""")
_HASHLIB_NEW_RULE = {"md5": "qr.py.md5", "sha1": "qr.py.sha1", "sha256": "qr.py.sha256", "sha-256": "qr.py.sha256"}
_NOT_FOR_SECURITY = re.compile(r"\busedforsecurity\s*=\s*False\b")
NOT_FOR_SECURITY_FIX = ("Declared not for security (usedforsecurity=False), for example a cache key or checksum: "
                        "no cryptographic risk if that holds. Some code sets the flag only so it runs on "
                        "FIPS-mode systems while the hash still protects something (HTTP Digest authentication, "
                        "for example), so check what it protects before marking it a false positive in review. "
                        "If it does protect something: ")
# A finding of the key rule on the same line makes the other redundant.
# A broader rule that stays quiet on a line where a more exact rule has already reported the use.
_SUPERSEDED = {
    "qr.py.ec-curve": ("qr.py.ec-keygen", "qr.py.ec-derive", "qr.py.ec-numbers"),
    "qr.java.rsa-sig-name": ("qr.java.rsa-sig",),
    "qr.java.ecdsa-sig-name": ("qr.java.ecdsa-sig",),
    "qr.java.dsa-sig-name": ("qr.java.dsa-sig",),
}


_TLS_CONSTANT_RULES = {"qr.py.legacy-tls", "qr.py.tls-negotiated"}
NAMED_NOT_SET_FIX = ("Named as a lookup-table key or in a comparison, not set: check whether code elsewhere can "
                     "choose this version. ")
_COMPARED_BEFORE = re.compile(r"(?:[=!]=|\b(?:not\s+)?in\b|\bis(?:\s+not)?\b)\s*\(?[^=\n]*$")


def _named_not_set(view: str, m: re.Match) -> bool:
    """A TLS version constant used as a table key ({PROTOCOL_TLSv1: ...} or table[PROTOCOL_TLSv1]) or
    compared (== / in (...)), rather than passed to a context or assigned."""
    after = view[m.end():m.end() + 3].lstrip(" \t")
    if after.startswith(":") and not after.startswith(":="):
        return True
    before = view[max(0, m.start() - 3):m.start()].rstrip(" \t")
    if before.endswith("[") and after.startswith("]"):  # table[ssl.PROTOCOL_TLSv1] = ...
        return True
    line_start = view.rfind("\n", 0, m.start()) + 1
    return bool(_COMPARED_BEFORE.search(view[line_start:m.start()]))


_HMAC_SAFE = {"MD5", "SHA-1"}
_HMAC_CALL = re.compile(r"hmac", re.I)
HMAC_FIX = ("Used as the hash inside HMAC, which does not rely on collision resistance, so practical MD5 and "
            "SHA-1 collisions do not break it, and a quantum computer only halves the effective key "
            "strength. NIST still approves HMAC with SHA-1 (SP 800-131A Rev. 2); MD5 is not a NIST-approved "
            "hash. Move to HMAC-SHA-256 or stronger when this code next changes, and check the key is at "
            "least 128 bits.")


def _names_bare_hash(view: str, m: re.Match) -> bool:
    """The match names a hash function, as an HMAC takes it (EVP_md5(), hashes.SHA1(), hashlib.sha1),
    rather than hashing data (hashlib.sha1(pw), createHash('sha1').update(...)), which may be the key."""
    if "(" in m.group(0):
        return bool(re.match(r"\s*\)(?!\s*\.)", view[m.end():]))
    return not re.match(r"\s*[(.]", view[m.end():])


def _enclosing_call(view: str, pos: int, limit: int = 400) -> str:
    """The name of the call whose argument list holds pos (empty if none), e.g. HMAC_Init_ex or hmac.new."""
    depth, i = 0, pos - 1
    while i >= max(0, pos - limit):
        c = view[i]
        if c == ")":
            depth += 1
        elif c == "(":
            if depth == 0:
                j = i
                while j > 0 and view[j - 1] in " \t":
                    j -= 1
                k = j
                while k > 0 and (view[k - 1].isalnum() or view[k - 1] in "_.:"):
                    k -= 1
                return view[k:j]
            depth -= 1
        elif c in ";{}" and depth == 0:
            return ""
        i -= 1
    return ""


def _call_open(m: re.Match) -> int:
    """Where the call's opening bracket is: inside the match (hashlib.new( , ECDSA( ) or just after it."""
    paren = m.group(0).find("(")
    return m.start() + paren if paren >= 0 else m.end()


def _call_args(view: str, end: int, limit: int = 800) -> str:
    """The argument text of the call whose opening bracket is at or after `end` (empty if none)."""
    i = end
    while i < len(view) and view[i] in " \t":
        i += 1
    if i >= len(view) or view[i] != "(":
        return ""
    depth, j = 0, i
    while j < min(len(view), i + limit):
        if view[j] == "(":
            depth += 1
        elif view[j] == ")":
            depth -= 1
            if depth == 0:
                return view[i + 1:j]
        j += 1
    return view[i + 1:j]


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
    if suffix.lower() == ".py":
        mods, names = _py_imports(text)
        mods_key = tuple(sorted((k, frozenset(v)) for k, v in mods.items()))
        names_key = tuple(sorted((k, frozenset(v)) for k, v in names.items()))
    else:
        mods_key = names_key = ()

    def matches(rule):
        haystack = text if "*" in rule.exts else view
        regex = (_aliased(rule.pattern, mods_key, names_key) if mods_key or names_key else None) or rule.regex
        yield from ((m, m) for m in regex.finditer(haystack))
        if rule.id in _HASHLIB_NEW_RULE.values():  # hashlib.new("md5"): the name is in a (blanked) string
            for m in _HASHLIB_NEW.finditer(view):
                lit = _HASHLIB_NEW_NAME.match(text, m.end())
                if lit and _HASHLIB_NEW_RULE.get(lit.group("name").lower()) == rule.id:
                    yield m, lit

    for rule in rules:
        # Language rules read live code only; raw-text rules (keys pasted into files) read everything.
        for m, _ in matches(rule):
            if "*" in rule.exts and not _key_follows(text, m.end()):
                continue  # a BEGIN line with no key after it: a PEM parser's constant, not a key
            line_no = _line_of(starts, m.start())
            key = (rule.id, line_no)
            if key in seen or any((other, line_no) in seen for other in _SUPERSEDED.get(rule.id, ())):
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
            elif rule.id in _TLS_CONSTANT_RULES and _named_not_set(view, m):
                confidence, fix = "low", NAMED_NOT_SET_FIX + fix
            elif rule.primitive == "hash" and suffix.lower() == ".py" and _NOT_FOR_SECURITY.search(
                    _call_args(view, _call_open(m))):
                confidence, fix = "low", NOT_FOR_SECURITY_FIX + fix
            rule_id, algorithm, primitive, status = rule.id, rule.algorithm, rule.primitive, rule.status
            if rule.primitive == "hash" and rule.algorithm in _HMAC_SAFE and _names_bare_hash(view, m) \
                    and _HMAC_CALL.search(_enclosing_call(view, m.start())):
                # The hash keys an HMAC (or PBKDF2-HMAC): collisions do not break it.
                rule_id, algorithm, primitive = rule.id + "+hmac", "HMAC-" + rule.algorithm, "mac"
                status, fix = "weakened", HMAC_FIX
            out.append(Finding(
                rule_id=rule_id, module="code", algorithm=algorithm, primitive=primitive,
                quantum_status=status, params=params, path=rel, line=line_no,
                confidence=confidence, fix_hint=fix, file_sha384=digest,
                snippet=snippet, in_tests=in_tests,
            ))
    return out


# What may sit between a PEM BEGIN line and its base64 body: line breaks, real, written as "\n" in
# a string, or a C line continuation; the quotes, "+" and commas of a key split across string
# literals; the line prefixes of a key quoted in a comment or a transcript ("#", "*", ">", "//");
# and the Proc-Type and DEK-Info lines of an encrypted key. Then at least 40 base64 characters.
_KEY_BODY = re.compile(
    r"""(?:\s|\\[nr]|\\\r?\n|["'`+,;(#*>]|//|Proc-Type:[^\\\n"']*|DEK-Info:[^\\\n"']*)*"""
    r"(?P<body>[A-Za-z0-9+/]{40})")


def _key_follows(text: str, end: int) -> bool:
    """True when key material follows a PEM BEGIN line, not a placeholder such as XXXX...XXXX."""
    m = _KEY_BODY.match(text, end)
    return bool(m) and len(set(m.group("body"))) >= 8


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
        try:
            findings.extend(scan_file(root, path, snippets))
        except OSError as err:  # unreadable after all: leave it out and list it, not fail the scan
            note_unreadable(path, err)
    return mark_hybrids(findings)
