"""PostgreSQL servers: the TLS key exchange that postgresql.conf, the files it includes and postgresql.auto.conf set.

Checked against PostgreSQL 17.12, 18.7 and 19.0 built with OpenSSL 3.5.10 (tests/fixtures/postgres/SOURCE.md):

- PostgreSQL 18 and later pass ssl_groups (ssl_ecdh_curve is another name for it) to SSL_CTX_set1_groups_list,
  so OpenSSL 3.5's group list syntax applies. The default is X25519:prime256v1: classical only.
- PostgreSQL 17 and earlier take one curve in ssl_ecdh_curve (default prime256v1) and set it with
  SSL_CTX_set_tmp_ecdh, which makes it the only group, in TLS 1.3 too. X25519, a list or a post-quantum name
  stops the server from starting, and so does ssl_groups, which these versions do not know.
- A group list OpenSSL rejects stops PostgreSQL 18 and later from starting; a list with no group left in it
  ('', '?foo') lets it start and fail every TLS connection.
- With only post-quantum groups, TLS 1.2 still works with an RSA certificate: PostgreSQL has built-in DH
  parameters, so a DHE suite gives finite-field Diffie-Hellman, and ssl_ciphers' default
  (HIGH:MEDIUM:+3DES:!aNULL) also allows RSA key transport.
- The file is read as guc-file.l reads it: "name [=] value", one value per line, a quoted value with '' and
  backslash escapes, # comments, case-insensitive names, include, include_if_exists and include_dir (*.conf
  files not starting with a dot, in name order), and a later value wins. postgresql.auto.conf (ALTER SYSTEM),
  read last, beats them all.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

from ..models import Finding
from . import ciphers, looks_like_test, rel_path, sha384_hex
from .dovecot import parse_groups

KEYS = {"ssl", "ssl_groups", "ssl_ecdh_curve", "ssl_min_protocol_version", "ssl_max_protocol_version",
        "ssl_ciphers"}
PROTOCOLS = ["tlsv1", "tlsv1.1", "tlsv1.2", "tlsv1.3"]  # compared without case
DEFAULT_CIPHERS = "HIGH:MEDIUM:+3DES:!aNULL"  # DEFAULT_SSL_CIPHERS, src/include/libpq/libpq.h
HINT = re.compile(r"^[ \t]*(?:ssl_groups|ssl_ecdh_curve|ssl_ciphers|ssl_min_protocol_version|ssl_max_protocol_version|"
                  r"ssl_dh_params_file|ssl_tls13_ciphers|ssl_cert_file|ssl_key_file|ssl_passphrase_command|"
                  r"listen_addresses|shared_buffers|max_connections)[ \t]*=", re.M | re.I)
# The ssl_* settings each version knows (guc.c in 14.25 and 15.20, guc_tables.c in 16.16 to 18.7,
# guc_parameters.dat in 19.0); any other ssl_* name stops the server from starting ("unrecognized configuration
# parameter"). ssl_library is listed, though it cannot be set in a file (GUC_DISALLOW_IN_FILE); that is not checked.
_SSL_14 = {"ssl", "ssl_ca_file", "ssl_cert_file", "ssl_ciphers", "ssl_crl_dir", "ssl_crl_file", "ssl_dh_params_file",
           "ssl_ecdh_curve", "ssl_key_file", "ssl_max_protocol_version", "ssl_min_protocol_version",
           "ssl_passphrase_command", "ssl_passphrase_command_supports_reload", "ssl_prefer_server_ciphers",
           "ssl_renegotiation_limit", "ssl_library"}
_SSL_18 = _SSL_14 | {"ssl_groups", "ssl_tls13_ciphers"}  # ssl_ecdh_curve stays, as another name for ssl_groups
SSL_NAMES = {14: _SSL_14, 15: _SSL_14, 16: _SSL_14, 17: _SSL_14, 18: _SSL_18, 19: _SSL_18 | {"ssl_sni"}}
VERSION_PATH = re.compile(r"(?:^|/)(?:postgresql|pgsql)[/-]?(\d{1,2})(?:/|$)")  # etc/postgresql/17/main, pgsql/18

OLD_OPENSSL = (" This needs OpenSSL 3.5 or later, the first with ML-KEM: OpenSSL 3.0 to 3.2 reject the whole "
               "list, and PostgreSQL then does not start; 3.3 and 3.4 skip a name written with a ? in front "
               "(?X25519MLKEM768) and reject one without.")
GROUPS = "ssl_groups = 'X25519MLKEM768:X25519:prime256v1'"
SET = f"Set {GROUPS} (PostgreSQL 18 or later)."
FIX_DEFAULT = ("ssl_groups is not set, so PostgreSQL's default applies: X25519:prime256v1 in PostgreSQL 18 and "
               "later, prime256v1 (ssl_ecdh_curve) in 17 and earlier. Both are classical only, whatever OpenSSL "
               "offers, so recorded database sessions can be decrypted once a quantum computer breaks them. "
               + SET + OLD_OPENSSL)
FIX_KEX = ("Only classical TLS groups are set, so recorded database sessions can be decrypted once a quantum "
           "computer breaks them. " + SET + OLD_OPENSSL)
FIX_OLD = ("PostgreSQL 17 and earlier set one classical curve (ssl_ecdh_curve) and cannot offer a post-quantum "
           "group. Upgrade to PostgreSQL 18 or later, then set " + GROUPS + "." + OLD_OPENSSL)
FIX_OK = "No action: only post-quantum TLS groups are enabled." + OLD_OPENSSL
FIX_FALLBACK = ("A post-quantum TLS group is offered, but classical groups are still allowed, so a client without "
                "ML-KEM gets a classical exchange. Remove them once every client supports ML-KEM." + OLD_OPENSSL)
FIX_TLS12 = ("Only post-quantum groups are set, but they exist in TLS 1.3 only, and TLS 1.2 is allowed ({min}): "
             "with an RSA certificate a TLS 1.2 client can still get {how}. Set ssl_min_protocol_version = "
             "'TLSv1.3' once every client supports it." + OLD_OPENSSL)
HOW_DHE = ("finite-field Diffie-Hellman, since PostgreSQL has built-in DH parameters and ssl_ciphers allows DHE "
           "suites")
HOW_KRSA = "RSA key transport, which ssl_ciphers allows"
FIX_MAX = ("ssl_max_protocol_version = {value} turns TLS 1.3 off, and post-quantum groups exist in TLS 1.3 only, "
           "so every connection that succeeds uses a classical key exchange. Leave it unset, or set it to 'TLSv1.3'.")
FIX_LIB_DEFAULT = ("The groups are OpenSSL's DEFAULT list: X25519MLKEM768 first with classical groups as a fallback "
                   "in OpenSSL 3.5 or later. Before 3.5 OpenSSL does not know DEFAULT here and PostgreSQL does not "
                   "start.")
FIX_DEFAULT_MINUS = ("X25519MLKEM768, the only post-quantum group in OpenSSL 3.5's DEFAULT list, is removed, so only "
                     "classical groups are left.")
FIX_REFUSE = ("PostgreSQL does not start with this setting: {why}. A running server that reloads it logs an "
              "error and keeps its old settings.")
FIX_EMPTY = "No group OpenSSL 3.5 knows is left in ssl_groups, so PostgreSQL starts but every TLS connection fails."
NOTE_VERSION = (" The PostgreSQL version is not known here: PostgreSQL 17 and earlier do not start with this "
                "ssl_ecdh_curve value.")
NOTE_NO_ROOT = (" No postgresql.conf that includes this file was found, so PostgreSQL's defaults were assumed for "
                "the rest.")
NOTE_INCLUDE = " An include could not be followed, so a setting in it may change this."
FIX_CIPHERS_DEFAULT = ("ssl_ciphers is not set, so PostgreSQL's default HIGH:MEDIUM:+3DES:!aNULL applies, and TLS 1.2 "
                       "is allowed. With an RSA certificate it lets a TLS 1.2 client use RSA key transport, which a "
                       "quantum computer breaks (checked with OpenSSL 3.5.10). Set "
                       "ssl_ciphers = 'HIGH:!aNULL:!kRSA', or ssl_min_protocol_version = 'TLSv1.3'.")

# guc-file.l, in rule order (flex takes the longest match, and the first rule on a tie)
_L, _LD = r"[A-Za-z_\x80-\U0010ffff]", r"[A-Za-z_0-9\x80-\U0010ffff]"
_TOKENS = [("id", re.compile(f"{_L}{_LD}*")), ("qid", re.compile(f"{_L}{_LD}*\\.{_L}{_LD}*")),
           ("string", re.compile(r"'(?:[^'\\\n]|\\.|'')*'")),
           ("unquoted", re.compile(f"{_L}(?:{_LD}|[-._:/])*")),
           ("integer", re.compile(r"[-+]?[0-9]+[a-zA-Z]*")), ("integer", re.compile(r"[-+]?0x[0-9a-fA-F]+[a-zA-Z]*")),
           ("real", re.compile(r"[-+]?[0-9]*\.[0-9]*(?:[Ee][-+]?[0-9]+)?")), ("equals", re.compile("="))]
_ESC = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


def _tokens(line: str) -> list[tuple[str, str]] | None:
    """The tokens of one line, or None for a character no rule takes (a syntax error)."""
    out, i = [], 0
    while i < len(line):
        if line[i] in " \t\r":
            i += 1
            continue
        if line[i] == "#":
            break
        best = None
        for kind, rx in _TOKENS:
            m = rx.match(line, i)
            if m and m.end() > i and (best is None or m.end() > best[1]):
                best = (kind, m.end())
        if best is None:
            return None
        out.append((best[0], line[i:best[1]]))
        i = best[1]
    return out


def _unquote(s: str) -> str:
    """DeescapeQuotedString: drop the quotes, '' is ', and \\b \\f \\n \\r \\t, octal and any other char escaped."""
    s, out, i = s[1:-1], [], 0
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s):
            i += 1
            m = re.match(r"[0-7]{1,3}", s[i:])
            if m:
                out.append(chr(int(m.group(0), 8) & 0xFF))  # (char) octVal: one byte
                i += len(m.group(0))
                continue
            out.append(_ESC.get(s[i], s[i]))
        elif c == "'" and s[i + 1:i + 2] == "'":
            out.append("'")
            i += 1
        else:
            out.append(c)
        i += 1
    return "".join(out)


def statements(text: str) -> list[tuple]:
    """("set", line, name, value) with the name in lower case, or ("error", line) for a line PostgreSQL
    refuses (the whole file is then refused)."""
    out: list[tuple] = []
    for n, line in enumerate(text.split("\n"), 1):
        toks = _tokens(line)
        if toks == []:
            continue
        if toks is None or toks[0][0] not in ("id", "qid"):
            out.append(("error", n))
            continue
        rest = toks[1:]
        if rest[:1] and rest[0][0] == "equals":
            rest = rest[1:]
        if len(rest) != 1 or rest[0][0] not in ("id", "string", "integer", "real", "unquoted"):
            out.append(("error", n))
            continue
        kind, value = rest[0]
        out.append(("set", n, toks[0][1].lower(), _unquote(value) if kind == "string" else value))
    return out


def _within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except (OSError, ValueError):
        return False


def _locate(path: Path, target: str, root: Path, main: Path) -> Path | None:
    """The file or folder an include names, inside the scanned folder only: relative to the including file's
    folder, or, for an absolute path (the host's own /etc/postgresql/...), its longest ending found beside the
    including file or the main postgresql.conf, as in a copy kept in a repository."""
    if not target:
        return None
    if not os.path.isabs(target):
        tries = [path.parent / target]
    else:
        parts = Path(target).parts[1:]
        bases = [path.parent] + ([main.parent] if main.parent != path.parent else [])
        tries = [b / Path(*parts[k:]) for k in range(1, len(parts)) for b in bases]
    for t in tries:
        if t.exists() and _within(t, root):
            return t
    return None


def _targets(path: Path, name: str, value: str, root: Path, main: Path) -> list[Path] | None:
    """The files an include line names, in the order PostgreSQL reads them, or None when the file or folder is
    not there. include_dir takes the entries whose names end in .conf and do not start with a dot, except
    folders, sorted by strcmp (conffiles.c in 16 and later, guc-file.l before)."""
    found = _locate(path, value, root, main)
    if name == "include_dir":
        if found is None or not found.is_dir():
            return None
        return sorted((f for f in found.iterdir() if f.name.endswith(".conf") and not f.name.startswith(".")
                       and not f.is_dir()), key=lambda f: f.name.encode())
    return [found] if found is not None and found.is_file() else None


def load(path: Path, root: Path, _seen: set | None = None, _main: Path | None = None) -> tuple[list[dict], bool, bool]:
    """Every setting in the order PostgreSQL reads them: ({key, value, path, line}, whether every include was
    followed, whether a line has a syntax error)."""
    seen = set() if _seen is None else _seen
    main = _main or path
    key = str(path.resolve())
    if key in seen or len(seen) > 100:
        return [], True, False
    seen.add(key)
    try:
        text = path.read_text(errors="replace")
    except OSError:
        return [], False, False
    out: list[dict] = []
    complete, error = True, False
    for st in statements(text):
        if st[0] == "error":
            error = True
            continue
        _, line, name, value = st
        if name in ("include", "include_if_exists", "include_dir"):
            files = _targets(path, name, value, root, main)
            if files is None:
                complete = complete and name == "include_if_exists"  # PostgreSQL does not start without the others
                files = []
            for f in files:
                sub, ok, err = load(f, root, seen, main)
                out += sub
                complete, error = complete and ok, error or err
            continue
        out.append({"key": name, "value": value, "path": path, "line": line})
    return out, complete, error


def parse_bool(value: str) -> bool | None:
    """parse_bool_with_len (src/backend/utils/adt/bool.c): prefixes of true, false, yes and no; on and off
    with at least two letters; 1 and 0."""
    v = value.lower()
    if not v:
        return None
    for word, res in (("true", True), ("false", False), ("yes", True), ("no", False)):
        if word.startswith(v):
            return res
    if v == "on":
        return True
    if len(v) >= 2 and "off".startswith(v):
        return False
    return {"1": True, "0": False}.get(v)


def _version(path: Path, root: Path, settings: list[dict]) -> int | None:
    """The major version: PG_VERSION in the data folder, then the path (etc/postgresql/17/main), then
    ssl_groups, which only 18 and later know (17 does not start with it)."""
    try:
        v = (path.parent / "PG_VERSION").read_text().strip()
        if v.isdigit():
            return int(v)
    except OSError:
        pass
    m = VERSION_PATH.search(rel_path(root, path))
    if m:
        return int(m.group(1))
    if any(s["key"] == "ssl_groups" for s in settings):
        return 18
    return None


def dhe_excluded(spec: str) -> bool:
    """Whether a cipher list surely allows no DHE suite: it removes them (!kDHE, !DHE, !EDH, !kEDH), or every
    name it adds is an ECDHE, RSA key transport or TLS 1.3 one (a + joins conditions, so kRSA+AESGCM is kRSA
    suites only) or a suite whose own name has no DHE, EDH or ADH in it, as AES256-SHA256. Checked with a DHE client: ECDHE+AESGCM:ECDHE+CHACHA20, HIGH:!aNULL:!kRSA:!kDHE, kRSA+AESGCM
    and RSA+AESGCM."""
    words = [w for w in re.split(r"[:,\s]+", spec.strip()) if w]
    if any(w in ("!kDHE", "!DHE", "!EDH", "!kEDH") for w in words):
        return True
    adds = [w for w in words if w[0] not in "!-+@"]
    return bool(adds) and all(w.startswith(("ECDHE", "EECDH", "kECDHE", "TLS_", "kRSA", "RSA+")) or w == "RSA"
                              or ciphers._suite(w) is not None and not re.search(r"(?:^|-)(?:DHE|EDH|ADH)-", w)
                              for w in adds)


def judge(eff: dict[str, dict], version: int | None) -> tuple | None:
    """(status, algorithm, confidence, fix, deciding setting or None) for the settings in effect, or None when
    TLS is off."""
    ssl = eff.get("ssl")
    if ssl is None:
        return None  # ssl = off is the default
    on = parse_bool(ssl["value"])
    if on is None:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"ssl = {ssl['value']} is not a boolean"), ssl
    if not on:
        return None
    mn, mx = eff.get("ssl_min_protocol_version"), eff.get("ssl_max_protocol_version")
    low = mn["value"].lower() if mn else "tlsv1.2"
    high = mx["value"].lower() if mx else ""
    if low not in PROTOCOLS:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"ssl_min_protocol_version = '{mn['value']}' is not a TLS version it knows"), mn
    if high and high not in PROTOCOLS:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"ssl_max_protocol_version = '{mx['value']}' is not a TLS version it knows"), mx
    if high and PROTOCOLS.index(high) < PROTOCOLS.index(low):
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why="ssl_max_protocol_version is below ssl_min_protocol_version"), mx
    groups = eff.get("groups")
    if version is not None and version <= 17:
        curve = groups["value"] if groups else "prime256v1"
        if _refused_by_17(curve):
            return "unknown", "TLS groups", "high", FIX_REFUSE.format(
                why=f"PostgreSQL {version} takes one classical curve in ssl_ecdh_curve, and not {curve!r}"), groups
        conf = "high" if curve in ("prime256v1", "secp384r1", "secp521r1") else "medium"
        return "broken", curve, conf, FIX_OLD, groups
    if high and high != "tlsv1.3":
        return "broken", "TLS groups", "high", FIX_MAX.format(value=f"'{mx['value']}'"), mx
    if groups is None:
        return "broken", "X25519" if version else "prime256v1", "high", FIX_DEFAULT, None
    g = parse_groups(groups["value"])
    if "rejected" in g:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"OpenSSL does not know the group {g['rejected']!r}, so it rejects the whole list (names are "
                "separated by colons, not spaces; a ? in front lets OpenSSL skip a name it does not know)"), groups
    res = _rate(g, low, eff)
    if version is None and groups["key"] == "ssl_ecdh_curve" and _refused_by_17(groups["value"]):
        status, alg, conf, fix = res
        res = status, alg, "medium" if conf == "high" else conf, fix + NOTE_VERSION
    return (*res, groups)


def unknown_name(settings: list[dict], version: int | None) -> tuple[dict, str] | None:
    """The first ssl_* setting this version does not know, and why, or None. Without a version, only a name
    no version from 14 to 19 knows counts; versions before 14 and after 19 are not checked."""
    if version is not None and version not in SSL_NAMES:
        return None
    known = SSL_NAMES[version] if version is not None else set().union(*SSL_NAMES.values())
    for s in settings:
        if s["key"].startswith("ssl") and "." not in s["key"] and s["key"] not in known:
            if version is None:
                return s, f"no PostgreSQL version from 14 to 19 knows the setting {s['key']}"
            newer = [v for v, names in sorted(SSL_NAMES.items()) if s["key"] in names]
            since = f" (it came in {newer[0]})" if newer else ""
            return s, f"PostgreSQL {version} does not know the setting {s['key']}{since}"
    return None


def _refused_by_17(curve: str) -> bool:
    """Whether PostgreSQL 17 and earlier refuse an ssl_ecdh_curve value: a list, a prefix, a post-quantum name,
    or X25519 or X448, which are no EC curves ("unrecognized curve name", "could not create key")."""
    return bool(re.search(r"[:/?*\-]|mlkem|^x(?:25519|448)$", curve, re.I))


def _rate(g: dict, low: str, eff: dict) -> tuple[str, str, str, str]:
    pq, classical = g["pq"], g["classical"]
    if g["default"]:
        if pq:
            return "resistant", pq[0], "medium", FIX_FALLBACK
        if not g["default_hybrid"]:
            return "broken", classical[0] if classical else "OpenSSL DEFAULT TLS groups", "medium", FIX_DEFAULT_MINUS
        return "unknown", "OpenSSL DEFAULT TLS groups", "medium", FIX_LIB_DEFAULT
    if not pq and not classical:
        return "unknown", "TLS groups", "high", FIX_EMPTY
    if not pq:
        return "broken", classical[0], "high", FIX_KEX
    if classical:
        return "resistant", pq[0], "medium", FIX_FALLBACK
    if low == "tlsv1.3":
        return "resistant", pq[0], "high", FIX_OK
    spec = eff["ssl_ciphers"]["value"] if "ssl_ciphers" in eff else DEFAULT_CIPHERS
    how = [HOW_DHE] if not dhe_excluded(spec) else []
    if "kRSA" in ciphers.evaluate(spec)["kinds"]:
        how.append(HOW_KRSA)
    if not how:
        return "resistant", pq[0], "high", FIX_OK
    shown = f"ssl_min_protocol_version = '{eff['ssl_min_protocol_version']['value']}'" \
        if "ssl_min_protocol_version" in eff else "the default, TLSv1.2"
    return "resistant", pq[0], "medium", FIX_TLS12.format(min=shown, how=" or ".join(how))


def effective(settings: list[dict]) -> dict[str, dict]:
    """The settings in effect: a later value wins; ssl_groups and ssl_ecdh_curve are one setting ("groups")."""
    eff: dict[str, dict] = {}
    for s in settings:
        if s["key"] in ("ssl_groups", "ssl_ecdh_curve"):
            eff["groups"] = s
        elif s["key"] in KEYS:
            eff[s["key"]] = s
    return eff


def kind(path: Path, text: str) -> str | None:
    if path.name in ("postgresql.conf", "postgresql.auto.conf"):
        return "main"
    if path.suffix == ".conf" and HINT.search(text):
        return "part"
    if path.suffix == ".conf" and path.parent.name == "conf.d" and (path.parent.parent / "postgresql.conf").is_file():
        return "part"  # include_dir 'conf.d', as Debian's postgresql.conf has
    return None


def _root_for(path: Path, root: Path) -> tuple[Path | None, bool]:
    """(the postgresql.conf up to two folders above whose includes reach this file, whether there is one)."""
    nearby = False
    for d in (path.parent, path.parent.parent, path.parent.parent.parent):
        main = d / "postgresql.conf"
        if main.is_file() and _within(main, root):
            nearby = True
            if _includes(main, path, root):
                return main, True
    return None, nearby


def _includes(main: Path, path: Path, root: Path) -> bool:
    """Whether main's include lines reach path (a file that sets nothing still counts)."""
    todo, seen, want = [main], set(), path.resolve()
    while todo:
        cur = todo.pop()
        if cur.resolve() in seen or len(seen) > 100:
            continue
        seen.add(cur.resolve())
        try:
            text = cur.read_text(errors="replace")
        except OSError:
            continue
        for st in statements(text):
            if st[0] == "set" and st[2] in ("include", "include_if_exists", "include_dir"):
                for m in _targets(cur, st[2], st[3], root, main) or []:
                    if m.resolve() == want:
                        return True
                    todo.append(m)
    return False


def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> tuple[list[Finding], list[tuple]]:
    """Findings for this file, and the ssl_ciphers lists it sets that TLS 1.2 uses: [(value, line)]."""
    rel = rel_path(root, path)
    lines = text.split("\n")
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}
    if path.name == "postgresql.conf":
        main = path
    elif path.name == "postgresql.auto.conf":  # in the data folder; postgresql.conf may be elsewhere (/etc)
        main = path.parent / "postgresql.conf" if (path.parent / "postgresql.conf").is_file() else None
    else:
        main, nearby = _root_for(path, root)
        if main is None and nearby:
            return [], []  # a postgresql.conf is near it but does not include it: PostgreSQL never reads it
    start = main or path
    settings, complete, error = load(start, root)
    auto = start.parent / "postgresql.auto.conf"
    if main is not None and auto.is_file() and _within(auto, root):
        more, ok, err = load(auto, root, _main=start)
        settings, complete, error = settings + more, complete and ok, error or err
    here = path.resolve()
    version = _version(start, root, settings)
    eff = effective(settings)
    res = judge(eff, version)
    out: list[Finding] = []
    cipher_lists: list[tuple] = []

    def add(rule, alg, primitive, status, conf, fix, anchor_line):
        out.append(Finding(rule_id=rule, algorithm=alg, primitive=primitive, quantum_status=status, params=None,
                           line=anchor_line, confidence=conf, fix_hint=fix,
                           snippet=lines[anchor_line - 1].strip() if snippets else None, **base))

    if error:
        bad = next((st[1] for st in statements(text) if st[0] == "error"), None)
        if bad is not None:
            add("qr.cfg.postgres-kex", "TLS groups", "key-agree", "unknown", "high", "PostgreSQL server: " +
                FIX_REFUSE.format(why=f"line {bad} is not a setting it can read (a syntax error), so the whole "
                                      "file is refused"), bad)
        return out, []
    bad_name = unknown_name(settings, version)
    if bad_name is not None:
        s, why = bad_name
        if s["path"].resolve() == here:
            add("qr.cfg.postgres-kex", "TLS groups", "key-agree", "unknown", "high" if main is not None else "low",
                "PostgreSQL server: " + FIX_REFUSE.format(why=why), s["line"])
        return out, []
    if res is None:
        return out, []
    status, alg, conf, fix, decided = res
    anchor = decided or eff.get("ssl")
    if main is None:
        conf = "low" if decided is None or decided["key"] not in ("ssl_groups", "ssl_ecdh_curve") else conf
        fix += NOTE_NO_ROOT
    if not complete:
        conf, fix = "low", fix + NOTE_INCLUDE
    if anchor["path"].resolve() == here:
        add("qr.cfg.postgres-kex", alg, "key-agree", status, conf, f"PostgreSQL server: {fix}", anchor["line"])
    if status == "unknown" and conf == "high" and "does not start" in fix:
        return out, []
    low = eff["ssl_min_protocol_version"]["value"].lower() if "ssl_min_protocol_version" in eff else "tlsv1.2"
    if low == "tlsv1.3" or "every TLS connection fails" in fix:
        return out, []  # TLS 1.2 is off, or nothing connects: the cipher list is never used
    spec = eff.get("ssl_ciphers")
    if spec is not None:
        if spec["path"].resolve() == here:
            cipher_lists.append((spec["value"], spec["line"]))
    elif eff["ssl"]["path"].resolve() == here:
        add("qr.cfg.postgres-ciphers-default", "RSA key exchange", "pke", "broken",
            "low" if main is None else "medium", FIX_CIPHERS_DEFAULT, eff["ssl"]["line"])
    return out, cipher_lists
