"""Dovecot (IMAP, POP3, ManageSieve, submission): the TLS key exchange of the server, from dovecot.conf and
the files it includes.

Files are read as Dovecot 2.3 and 2.4 read them (src/config/config-parser.c, config_parse_line):

- Leading blanks are skipped; a line that is then empty or starts with ``#`` is skipped. ``#`` outside
  quotes starts a comment anywhere else on the line.
- A line ending in ``\\`` continues: the text before it, trailing blanks dropped, and one space are put in
  front of the next line. Any other line, an empty or comment line included, ends it: text gathered before
  an empty or comment line is dropped.
- ``key = value``: a value in double or single quotes is unquoted; a value starting with ``<`` is read from a
  file; an unquoted value containing ``$`` is a variable (``$SET:``, ``$ENV:`` in 2.4, ``$name`` in 2.3);
  ``key = <<MARK`` (2.4) takes the following lines up to one that is exactly ``MARK``.
- ``type [name] {`` opens a section and ``}`` closes it. ``!include`` and ``!include_try`` take a glob,
  relative to the including file's folder; matches are read in name order. A later value wins.

What decides the key exchange (checked with real IMAP handshakes against Dovecot 2.4.5 and 2.3.21.1, both
built with OpenSSL 3.5.10; see tests/fixtures/dovecot/SOURCE.md):

- ``ssl_curve_list`` goes to OpenSSL whole (SSL_CTX_set1_curves_list). Empty, the default, leaves the groups
  to OpenSSL: its openssl.cnf, or else its compiled-in default. One name OpenSSL does not know makes it
  reject the whole list, and Dovecot then fails every TLS connection.
- ML-KEM groups exist in TLS 1.3 only. Where TLS 1.2 is allowed (``ssl_min_protocol``, default TLSv1.2),
  a server with an RSA certificate can still give a TLS 1.2 client a classical exchange without any group:
  finite-field DHE once a DH file is set (``ssl_server_dh_file`` in 2.4, ``ssl_dh`` in 2.3), or RSA key
  transport when ``ssl_cipher_list`` allows it (Dovecot's default list has ``!kRSA``).
- ``ssl_min_protocol = LATEST`` means TLS 1.3 only in 2.3. Dovecot 2.4 is built with OPENSSL_NO_DEPRECATED,
  which hides OpenSSL's TLS_MAX_VERSION, so there LATEST sets no minimum. A 2.4 configuration starts with
  ``dovecot_config_version``; that is how the two are told apart.
- ``ssl = no`` turns TLS off. The filters ``local``, ``remote`` and ``protocol`` (and ``service`` in 2.4)
  change the settings for the connections they match, wherever they stand in the file; ``ssl_server`` (2.4)
  applies to every server connection. ``ssl_client``, ``inet_listener`` and ``local_name`` (SNI) blocks do
  not change the server's groups.
"""

from __future__ import annotations

import glob
import os
import re
from pathlib import Path

from ..models import Finding
from . import ciphers, looks_like_test, rel_path, sha384_hex
from .postfix import CLASSICAL, HYBRID_IN_DEFAULT, PQ

WS = " \t\n\v\f\r"
KEYS = {"ssl", "ssl_curve_list", "ssl_min_protocol", "ssl_cipher_list", "ssl_dh", "ssl_server_dh_file"}
TLS_KEYS = KEYS | {"ssl_cert", "ssl_key", "ssl_alt_cert", "ssl_alt_key", "ssl_ca", "ssl_server_cert_file",
                   "ssl_server_key_file", "ssl_server_alt_cert_file", "ssl_server_alt_key_file",
                   "ssl_server_ca_file", "ssl_prefer_server_ciphers", "ssl_server_prefer_ciphers",
                   "ssl_cipher_suites", "ssl_options"}
FILTERS = {"local", "remote", "protocol"}  # and "service" in 2.4
MIN_PROTOCOLS = {"any", "tlsv1", "tlsv1.1", "tlsv1.2", "tlsv1.3", "latest"}  # compared without case
HINT = re.compile(r"^[ \t]*(?:dovecot_config_version|ssl_curve_list|ssl_min_protocol|ssl_cipher_list|ssl_dh|"
                  r"ssl_cert|ssl_key|ssl_server_(?:cert|key|dh)_file)[ \t]*=", re.M)

OLD_OPENSSL = (" This needs OpenSSL 3.5 or later, the first with ML-KEM: OpenSSL 3.0 to 3.2 reject the whole "
               "list, and Dovecot then fails every TLS connection; 3.3 and 3.4 skip a name written with a ? in "
               "front (?X25519MLKEM768) and reject one without.")
FIX_KEX = ("Dovecot offers only classical TLS groups, so recorded mail sessions, passwords included, can be "
           "decrypted once a quantum computer breaks them. Put X25519MLKEM768 first in ssl_curve_list, for "
           "example ssl_curve_list = X25519MLKEM768:X25519:prime256v1, or leave it empty to use OpenSSL's "
           "default." + OLD_OPENSSL)
FIX_OK = "No action: only post-quantum TLS groups are enabled." + OLD_OPENSSL
FIX_FALLBACK = ("A post-quantum TLS group is offered, but classical groups are still allowed, so a mail client "
                "without ML-KEM gets a classical exchange. Remove them once every client supports ML-KEM."
                + OLD_OPENSSL)
FIX_TLS12 = ("Only post-quantum groups are listed, but they exist in TLS 1.3 only, and TLS 1.2 is allowed "
             "({min}): with an RSA certificate a TLS 1.2 client can still get {how}. Set ssl_min_protocol = "
             "TLSv1.3 once every client supports it{undo}." + OLD_OPENSSL)
HOW_DHE = "classical finite-field Diffie-Hellman, since {key} is set"
HOW_KRSA = "RSA key transport, which ssl_cipher_list allows"
FIX_OPENSSL = ("ssl_curve_list is empty, so OpenSSL chooses the groups, from the system-wide openssl.cnf if it "
               "sets Groups, or else its compiled-in default: OpenSSL 3.5 or later offers X25519MLKEM768 first, "
               "with classical groups as a fallback; earlier versions offer classical groups only.")
FIX_LIB_DEFAULT = ("The groups are OpenSSL's DEFAULT list: X25519MLKEM768 first with classical groups as a "
                   "fallback in OpenSSL 3.5 or later. Before 3.5 OpenSSL does not know DEFAULT here and rejects "
                   "the list, and Dovecot then fails every TLS connection.")
FIX_DEFAULT_MINUS = ("X25519MLKEM768, the only post-quantum group in OpenSSL 3.5's DEFAULT list, is removed, so "
                     "only classical groups are left.")
FIX_REJECTED = ("OpenSSL 3.5 does not know the group {name!r}, so it rejects the whole list and Dovecot fails "
                "every TLS connection (its log says \"Can't set curve list\"). Names are separated by colons, "
                "not spaces; a ? in front lets OpenSSL skip a name it does not know.")
FIX_EMPTY = "No group OpenSSL 3.5 knows is left in the list, so Dovecot fails every TLS connection."
FIX_BAD_MIN = ("ssl_min_protocol = {value} is not a value Dovecot knows (ANY, TLSv1, TLSv1.1, TLSv1.2, TLSv1.3, "
               "LATEST), so it fails every TLS connection.")
FIX_UNRESOLVED = "ssl_curve_list is read from a file or a variable, so the groups cannot be read here."
NOTE_NO_ROOT = " No dovecot.conf that includes this file was found, so Dovecot's defaults were assumed for the rest."
NOTE_INCLUDE = " An !include could not be followed, so a setting in it may change this."


def _strip_comment(s: str) -> str:
    i = 0
    while i < len(s):
        c = s[i]
        if c in "'\"":
            i += 1
            while i < len(s) and s[i] != c:
                i += 2 if s[i] == "\\" and i + 1 < len(s) else 1
            if i >= len(s):
                return s
        elif c == "#":
            return s[:i]
        i += 1
    return s


def _unescape(s: str) -> str:
    return re.sub(r"\\(.)", r"\1", s)


def statements(text: str) -> list[tuple]:
    """config_parse_line: ("set", line, key, value, kind), ("open", line, type, name), ("close", line) and
    ("include", line, pattern, is_try), where kind is "value", "file" or "var". Lines Dovecot refuses give
    nothing. Blanks are C's isspace(), as in 2.4; 2.3 trims only spaces and tabs, which differs only for
    vertical tabs, form feeds and carriage returns inside a line (both versions drop the \r of a CRLF end)."""
    out: list[tuple] = []
    lines = [x[:-1] if x.endswith("\r") else x for x in text.split("\n")]
    full, start, i = "", 0, 0
    while i < len(lines):
        n, s = i + 1, lines[i].lstrip(WS)
        i += 1
        if not s or s[0] == "#":
            full, start = "", 0  # the caller clears the continued text after every line but a continuation
            continue
        s = _strip_comment(s).rstrip(WS)
        if s.endswith("\\"):
            body = s[:-1].rstrip(WS)
            if body:
                start = start or n
                full += body + " "
            continue
        line = start or n
        s, full, start = full + s, "", 0
        if s[0] == '"':  # a quoted key (2.4)
            j = 1
            while j < len(s) and s[j] != '"':
                j += 2 if s[j] == "\\" and j + 1 < len(s) else 1
            key, rest = _unescape(s[1:j]), s[j + 1:]
        else:
            m = re.match(r"[^ \t\n\v\f\r=]*", s)
            key, rest = m.group(0), s[m.end():]
        rest = rest.lstrip(WS)
        if key in ("!include", "!include_try"):
            out.append(("include", line, rest, key == "!include_try"))
            continue
        if rest.startswith("="):
            value = rest[1:].lstrip(WS)
            if value.startswith("<<") and value[2:].strip(WS):
                marker, body = value[2:].strip(WS), []
                while i < len(lines) and lines[i] != marker:
                    body.append(lines[i] + "\n")
                    i += 1
                if i < len(lines):  # no end marker: Dovecot refuses the file ("Missing EOT")
                    out.append(("set", line, key, "".join(body), "value"))
                i += 1
            elif value.startswith("<"):
                out.append(("set", line, key, value[1:].lstrip(WS), "file"))
            elif value[:1] not in ("'", '"') and "$" in value:
                out.append(("set", line, key, value, "var"))
            else:
                if value and value[0] == value[-1] and value[0] in "'\"":  # a lone ' is a quoted empty value
                    value = _unescape(value[1:-1])
                out.append(("set", line, key, value, "value"))
            continue
        if key == "}" and not rest:
            out.append(("close", line))
            continue
        if key == "group":  # 2.4: group @name label {
            m = re.fullmatch(r"([^ \t\n\v\f\r]+)[ \t\n\v\f\r]+([^ \t\n\v\f\r]+)[ \t\n\v\f\r]+\{", rest)
            if m:
                out.append(("open", line, key, f"{m.group(1)} {m.group(2)}"))
            continue
        # a name, then a blank, then {; a quoted name ends at the next "
        m = re.fullmatch(r'(?:"([^"]*)"[ \t\n\v\f\r]*|([^ \t\n\v\f\r"{][^ \t\n\v\f\r]*)[ \t\n\v\f\r]+)?\{',
                         rest)
        if m:
            name = _unescape(m.group(1)) if m.group(1) is not None else m.group(2)
            out.append(("open", line, key, name))
    return out


def _within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except (OSError, ValueError):
        return False


def load(path: Path, root: Path, _seen: set | None = None, _scope: tuple = (),
         _main: Path | None = None) -> tuple[list[dict], bool]:
    """Every setting of a configuration, includes followed (inside root only), in the order Dovecot reads them:
    ({key, value, kind, path, line, scope}, whether every !include was followed)."""
    seen = set() if _seen is None else _seen
    main = _main or path
    key = str(path.resolve())
    if key in seen or len(seen) > 200:
        return [], True
    seen.add(key)
    try:
        text = path.read_text(errors="replace")
    except OSError:
        return [], False
    out: list[dict] = []
    complete = True
    scope = list(_scope)
    for st in statements(text):
        if st[0] == "open":
            scope.append((st[2], st[3]))
        elif st[0] == "close":
            if len(scope) > len(_scope):
                scope.pop()
        elif st[0] == "set":
            out.append({"key": st[2], "value": st[3], "kind": st[4], "path": path, "line": st[1],
                        "scope": tuple(scope)})
        else:
            matches = _include(path, st[2], root, main)
            if not matches:
                complete = complete and st[3]  # a missing !include_try is not an error in Dovecot either
            for m in matches:
                sub, ok = load(Path(m), root, seen, tuple(scope), main)
                out += sub
                complete = complete and ok
    return out, complete


def _include(path: Path, pattern: str, root: Path, main: Path | None = None) -> list[Path]:
    """The files an !include pattern names, in name order, inside the scanned folder only. A relative pattern
    is taken from the including file's folder. An absolute one (/etc/dovecot/conf.d/*.conf) names the host's
    own files: it is matched by its longest ending that exists next to the including file or next to the main
    dovecot.conf, as in a copy of /etc/dovecot kept in a repository; the host's files themselves are never read."""
    pattern = pattern.strip(WS).strip('"')
    if not pattern:
        return []
    if not Path(pattern).is_absolute():
        tries = [(path.parent, pattern)]
    else:
        parts = Path(pattern).parts[1:]  # without the leading /
        bases = [path.parent] + ([main.parent] if main is not None and main.parent != path.parent else [])
        tries = [(b, str(Path(*parts[k:]))) for k in range(1, len(parts)) for b in bases]
    for base, t in tries:  # the folder is taken as it is; only the pattern is a glob
        found = sorted(Path(m) for m in glob.glob(os.path.join(glob.escape(str(base)), t)) if _within(Path(m), root))
        if found:
            return found
    return []


def _filter_path(setting: dict, v24: bool) -> tuple | None:
    """The filters a setting is under, or None when it does not apply to the server's TLS."""
    path = []
    for typ, name in setting["scope"]:
        if typ == "ssl_server" and v24:
            continue
        if typ in FILTERS or (typ == "service" and v24):
            path.append((typ, name))
        else:
            return None
    return tuple(path)


def _norm(setting: dict) -> str:
    key = setting["key"]
    if any(t == "ssl_server" for t, _ in setting["scope"]) and key not in TLS_KEYS and "_" in key:
        return "ssl_server_" + key  # 2.4: inside ssl_server { }, dh_file is ssl_server_dh_file
    return key


def parse_groups(value: str) -> dict:
    """OpenSSL 3.5's reading of a group list (tls1_set_groups_list): tuples split on /, groups on :, blanks
    around each name dropped; the prefixes ?, * and - at most once each; DEFAULT is OpenSSL's default list."""
    pq: list[str] = []
    classical: list[str] = []
    default = default_hybrid = False  # DEFAULT is in the list; its X25519MLKEM768 is still there
    for tup in value.split("/"):
        for item in tup.split(":"):
            name = item.strip(WS)
            if not name:
                continue
            flags: set[str] = set()
            while name and name[0] in "?*-":
                if name[0] in flags:
                    return {"rejected": item.strip(WS)}  # a prefix twice: a syntax error
                flags.add(name[0])
                name = name[1:]
            low = name.lower()
            if not name or low in ("default", "default_suite_b") and flags & {"?", "-"}:
                return {"rejected": item.strip(WS)}  # no name, or ? or - on DEFAULT: a syntax error
            if low == "default":
                default = default_hybrid = True
                continue
            if low == "default_suite_b":
                for g in ("secp256r1", "secp384r1"):
                    if g not in {c.lower() for c in classical}:
                        classical.append(g)
                continue
            if low not in PQ and low not in CLASSICAL:
                if "?" in flags:
                    continue
                return {"rejected": item.strip(WS)}
            if "-" in flags:
                pq = [g for g in pq if g.lower() != low]
                classical = [g for g in classical if g.lower() != low]
                if low in HYBRID_IN_DEFAULT:
                    default_hybrid = False
            elif low in PQ and low not in {g.lower() for g in pq}:
                pq.append(name)
            elif low in CLASSICAL and low not in {g.lower() for g in classical}:
                classical.append(name)
    return {"pq": pq, "classical": classical, "default": default, "default_hybrid": default_hybrid}


def judge(eff: dict[str, dict], v24: bool) -> tuple[str, str, str, str, dict | None] | None:
    """(status, algorithm, confidence, fix, the setting that decided it) for the effective settings, or None
    when TLS is off."""
    ssl = eff.get("ssl")
    if ssl and ssl["kind"] == "value" and ssl["value"].strip(WS).lower() == "no":
        return None
    cl = eff.get("ssl_curve_list")
    mp = eff.get("ssl_min_protocol")
    if mp and mp["kind"] == "value" and mp["value"].strip(WS).lower() not in MIN_PROTOCOLS:
        return "unknown", "TLS groups", "high", FIX_BAD_MIN.format(value=mp["value"].strip(WS)), mp
    if cl is None or (cl["kind"] == "value" and not cl["value"].strip(WS)):
        return "unknown", "OpenSSL default TLS groups", "medium", FIX_OPENSSL, cl
    if cl["kind"] != "value":
        return "unknown", "TLS groups", "low", FIX_UNRESOLVED, cl
    g = parse_groups(cl["value"])
    if "rejected" in g:
        return "unknown", "TLS groups", "high", FIX_REJECTED.format(name=g["rejected"]), cl
    pq, classical = g["pq"], g["classical"]
    if g["default"]:
        if pq:
            return "resistant", pq[0], "medium", FIX_FALLBACK, cl
        if not g["default_hybrid"]:
            return "broken", classical[0] if classical else "OpenSSL DEFAULT TLS groups", "medium", \
                FIX_DEFAULT_MINUS, cl
        return "unknown", "OpenSSL DEFAULT TLS groups", "medium", FIX_LIB_DEFAULT, cl
    if not pq and not classical:
        return "unknown", "TLS groups", "high", FIX_EMPTY, cl
    if not pq:
        return "broken", classical[0], "high", FIX_KEX, cl
    if classical:
        return "resistant", pq[0], "medium", FIX_FALLBACK, cl
    low_min = mp["value"].strip(WS).lower() if mp and mp["kind"] == "value" else "tlsv1.2"
    if low_min == "tlsv1.3" or (low_min == "latest" and not v24):
        return "resistant", pq[0], "high", FIX_OK, cl
    how = []
    for dh_key in ("ssl_server_dh_file", "ssl_dh"):
        dh = eff.get(dh_key)
        if dh and (dh["kind"] != "value" or dh["value"].strip(WS)):
            how.append(HOW_DHE.format(key=dh_key))
            break
    cipher = eff.get("ssl_cipher_list")
    if cipher and cipher["kind"] == "value" and "kRSA" in ciphers.evaluate(cipher["value"])["kinds"]:
        how.append(HOW_KRSA)
    if not how:
        return "resistant", pq[0], "high", FIX_OK, cl
    shown = f"ssl_min_protocol = {mp['value'].strip(WS)}" if mp else "the default, TLSv1.2"
    if low_min == "latest":
        shown += ", which in Dovecot 2.4 sets no minimum at all"
    undo = "" if len(how) > 1 else ", or add !kRSA to ssl_cipher_list" if how == [HOW_KRSA] else \
        ", or remove the DH file"
    return "resistant", pq[0], "medium", FIX_TLS12.format(min=shown, how=" or ".join(how), undo=undo), cl


def evaluate(settings: list[dict]) -> list[dict]:
    """One result for the server as a whole and one for each filter whose settings give a different result:
    {"where", "status", "algorithm", "confidence", "fix", "anchor"}. Empty when TLS is not configured."""
    v24 = any(s["key"] == "dovecot_config_version" and not s["scope"] for s in settings)
    own_by, fill_by, used = _resolve(settings, v24)
    tls = [s for s in settings if _norm(s) in TLS_KEYS and (_filter_path(s, v24) is not None or s in used)]
    if not tls:
        return []
    eff = _effective(settings, v24)
    top = judge(eff[()], v24)
    if top is None:
        return []
    status, alg, conf, fix, decided = top
    results = [{"where": "server", "status": status, "algorithm": alg, "confidence": conf, "fix": fix,
                "anchor": decided or tls[0], "by_default": decided is None}]
    order = {id(s): i for i, s in enumerate(settings)}
    for fp in sorted(k for k in eff if k):
        res = judge(eff[fp], v24)
        parent = next(judge(eff[fp[:n]], v24) for n in range(len(fp) - 1, -1, -1) if fp[:n] in eff)
        if res is None or parent is not None and res[:4] == parent[:4]:
            continue  # TLS off here, or the same result as the scope around it
        mine = {**fill_by.get(fp, {}), **own_by.get(fp, {})}  # this filter's values, from a group or its own
        if "ssl_curve_list" in mine:
            anchor = mine["ssl_curve_list"]
        else:
            anchor = min((s for s in settings if _filter_path(s, v24) == fp and (_norm(s) in KEYS
                          or v24 and s["key"].startswith("@"))), key=lambda s: order[id(s)])
        results.append({"where": ", ".join(f"{t} {n}" if n else t for t, n in fp), "status": res[0],
                        "algorithm": res[1], "confidence": res[2], "fix": res[3], "anchor": anchor,
                        "by_default": False})
    return results


def kind(path: Path, text: str) -> str | None:
    if path.name == "dovecot.conf":
        return "main"
    if path.suffix == ".conf" and (path.parent.name == "conf.d" and (path.parent.parent / "dovecot.conf").is_file()
                                   or HINT.search(text)):
        return "part"
    return None


def _root_for(path: Path, root: Path) -> tuple[Path | None, bool]:
    """(the dovecot.conf whose includes reach this file, whether there is a dovecot.conf nearby at all), looking
    in this folder and the two above."""
    nearby = False
    for d in (path.parent, path.parent.parent, path.parent.parent.parent):
        main = d / "dovecot.conf"
        if main != path and main.is_file() and _within(main, root):
            nearby = True
            if _includes(main, path, root):
                return main, True
    return None, nearby


def _includes(main: Path, path: Path, root: Path) -> bool:
    """Whether main's !include lines reach path."""
    todo, seen, want = [main], set(), path.resolve()
    while todo:
        cur = todo.pop()
        if cur.resolve() in seen or len(seen) > 200:
            continue
        seen.add(cur.resolve())
        try:
            text = cur.read_text(errors="replace")
        except OSError:
            continue
        for st in statements(text):
            if st[0] == "include":
                for m in _include(cur, st[2], root, main):
                    if m.resolve() == want:
                        return True
                    todo.append(m)
    return False


def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> tuple[list[Finding], list[tuple]]:
    """Findings for this file, and the TLS 1.2 cipher lists it sets for the server: (value, line, TLS 1.3 only)."""
    rel = rel_path(root, path)
    lines = text.split("\n")
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}
    main, nearby = (path, True) if path.name == "dovecot.conf" else _root_for(path, root)
    if main is None and nearby:
        return [], []  # a dovecot.conf is next to it but does not include it: Dovecot never reads this file
    if main is not None:
        settings, complete = load(main, root)
    else:
        settings, complete = load(path, root)
    here = path.resolve()
    out: list[Finding] = []
    for r in evaluate(settings):
        anchor = r["anchor"]
        if anchor["path"].resolve() != here:
            continue
        fix, conf = r["fix"], r["confidence"]
        if main is None:
            if r["by_default"] or r["anchor"]["key"] != "ssl_curve_list":
                conf = "low"
            fix += NOTE_NO_ROOT
        if not complete:
            conf = "low"
            fix += NOTE_INCLUDE
        who = "Dovecot server" if r["where"] == "server" else f"Dovecot {r['where']}"
        line = anchor["line"]
        out.append(Finding(rule_id="qr.cfg.dovecot-kex", algorithm=r["algorithm"], primitive="key-agree",
                           quantum_status=r["status"], params=None, line=line, confidence=conf,
                           fix_hint=f"{who}: {fix}", snippet=lines[line - 1].strip() if snippets else None,
                           **base))
    v24 = any(s["key"] == "dovecot_config_version" and not s["scope"] for s in settings)
    cipher_lists = [(s["value"], s["line"]) for s in _cipher_lists_in_use(settings, v24)
                    if s["path"].resolve() == here]
    return out, cipher_lists


def _resolve(settings: list[dict], v24: bool) -> tuple[dict, dict, list[dict]]:
    """Each scope's own values, the values 2.4 groups give it, and the group settings in use. A scope's own
    value beats a group's, whichever comes first (group @tls strict { ... } with @tls = strict in the scope);
    a later @tls in the same scope replaces an earlier one."""
    own: dict[tuple, dict[str, dict]] = {}
    refs: dict[tuple, dict[str, dict]] = {}
    groups: dict[str, list[dict]] = {}
    for s in settings:
        scope = tuple(x for x in s["scope"] if not (v24 and x[0] == "ssl_server"))
        if v24 and len(scope) == 1 and scope[0][0] == "group":
            groups.setdefault(scope[0][1], []).append(s)
            continue
        k, fp = _norm(s), _filter_path(s, v24)
        if fp is None:
            continue
        if v24 and k.startswith("@"):
            refs.setdefault(fp, {})[k] = s
        elif k in KEYS:
            own.setdefault(fp, {})[k] = s
    fill: dict[tuple, dict[str, dict]] = {}
    used: list[dict] = []
    for fp, labels in refs.items():
        for label, ref in labels.items():
            for g in groups.get(f"{label} {ref['value'].strip(WS)}", []):
                used.append(g)
                if _norm(g) in KEYS:
                    fill.setdefault(fp, {})[_norm(g)] = g
    return own, fill, used


def _effective(settings: list[dict], v24: bool) -> dict[tuple, dict[str, dict]]:
    """The settings in effect at the top level () and in each filter: a filter's own values beat the global
    ones wherever they stand; within one scope a later value wins, and a group's value fills a gap only."""
    own, fill, _ = _resolve(settings, v24)
    eff: dict[tuple, dict[str, dict]] = {}
    for fp in set(own) | set(fill) | {()}:
        e: dict[str, dict] = {}
        for n in range(len(fp) + 1):
            e.update(fill.get(fp[:n], {}))
            e.update(own.get(fp[:n], {}))
        eff[fp] = e
    return eff


def _cipher_lists_in_use(settings: list[dict], v24: bool) -> list[dict]:
    """The ssl_cipher_list settings the server uses where TLS is on and TLS 1.2 is allowed."""
    used = []
    for e in _effective(settings, v24).values():
        s, mp = e.get("ssl_cipher_list"), e.get("ssl_min_protocol")
        if s is None or s["kind"] != "value" or judge(e, v24) is None:
            continue
        low = mp["value"].strip(WS).lower() if mp and mp["kind"] == "value" else "tlsv1.2"
        if low == "tlsv1.3" or (low == "latest" and not v24):
            continue
        if s not in used:
            used.append(s)
    return used
