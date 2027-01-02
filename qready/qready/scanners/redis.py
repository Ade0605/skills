"""Redis and Valkey servers: the TLS key exchange that redis.conf, valkey.conf and the files they include set.

Checked against Redis 8.12.2 and 7.2.17 and Valkey 9.2.2 and 8.1.13 built with OpenSSL 3.5.10, and Redis 7.2.17
built with OpenSSL 3.0.13 (tests/fixtures/redis/SOURCE.md):

- TLS is served when tls-port is not 0. tls-groups goes to SSL_CTX_set1_groups_list, so OpenSSL 3.5's group list
  syntax applies; a list OpenSSL rejects stops the server from starting. Only Redis 8.12 and later and Valkey 9.2.2
  and later know tls-groups: earlier releases do not start with it.
- Without tls-groups (or with tls-groups ""), OpenSSL's own default applies: X25519MLKEM768 first, with
  classical groups as a fallback, from OpenSSL 3.5; classical groups only before (X25519 with 3.0.13).
- tls-protocols is a list of TLSv1, TLSv1.1, TLSv1.2 and TLSv1.3 separated by single spaces (default TLSv1.2
  TLSv1.3); anything else stops the server. With only post-quantum groups, a TLS 1.2 client of a server with an
  RSA certificate still gets finite-field DHE (the server sets automatic DH parameters) or RSA key transport (in
  OpenSSL's default cipher list).
- The file is read as the server reads it: one directive per line, a line starting with # is a comment (a # later
  on a line is not), arguments split on blanks with "double" (escapes \\n \\r \\t \\b \\a \\xHH) and 'single'
  quotes, names in any case, a later value wins, and `include` reads a file, or the files a wildcard matches, in
  place. Redis, and Valkey before 9.0, refuse a closing quote followed by anything but a blank; Valkey 9.0 and later
  join it to the rest of the word. A setting given two words, an unknown directive or an unbalanced quote stops the
  server.
"""

from __future__ import annotations

import glob as globmod
import os
import re
from pathlib import Path

from ..models import Finding
from . import ciphers, looks_like_test, rel_path, sha384_hex
from .dovecot import parse_groups
from .postgres import HOW_KRSA, dhe_excluded

# the tls-* settings of Redis 7.2.17 and 8.12.2 and Valkey 8.1.13 and 9.2.2 (config.c); every one takes one value
TLS_NAMES = {
    "tls-alt-cert-file", "tls-alt-key-file", "tls-alt-key-file-pass", "tls-auth-clients", "tls-auth-clients-user",
    "tls-auto-reload-interval", "tls-ca-cert-dir", "tls-ca-cert-file", "tls-cert-file", "tls-ciphers",
    "tls-ciphersuites", "tls-client-cert-file", "tls-client-key-file", "tls-client-key-file-pass", "tls-cluster",
    "tls-dh-params-file", "tls-expected-peer-name", "tls-groups", "tls-key-file", "tls-key-file-pass", "tls-port",
    "tls-prefer-server-ciphers", "tls-protocols", "tls-replication", "tls-session-cache-size",
    "tls-session-cache-timeout", "tls-session-caching"}
PROTOCOLS = ["tlsv1", "tlsv1.1", "tlsv1.2", "tlsv1.3"]
MAIN_NAME = re.compile(r"^(?:redis|valkey|sentinel)[\w.-]*\.conf$", re.I)
HINT = re.compile(r"^[ \t]*tls-(?:port|cert-file|key-file|groups|protocols|ciphers|ciphersuites|auth-clients|"
                  r"replication|cluster|ca-cert-file|dh-params-file)[ \t]+[^ \t=\n]", re.M | re.I)
WILD = re.compile(r"[*?\[]")

OLD_OPENSSL = (" This needs OpenSSL 3.5 or later, the first with ML-KEM: OpenSSL 3.0 to 3.2 reject the whole list, "
               "and the server then does not start; 3.3 and 3.4 skip a name written with a ? in front "
               "(?X25519MLKEM768) and reject one without.")
NEEDS = (" tls-groups needs Redis 8.12 or later or Valkey 9.2.2 or later: earlier releases do not start with it.")
SET = ("Set tls-groups X25519MLKEM768:X25519:prime256v1 (Redis 8.12 or later, Valkey 9.2.2 or later), or run the "
       "server with OpenSSL 3.5 or later, whose default list starts with X25519MLKEM768.")
FIX_OPENSSL = ("tls-groups is not set, so OpenSSL's default groups apply: from OpenSSL 3.5, X25519MLKEM768 first with "
               "classical groups as a fallback; with OpenSSL 3.4 or earlier, classical groups only, so recorded "
               "sessions can be decrypted once a quantum computer breaks them. Check the OpenSSL the server runs "
               "with: `redis-server --version` does not show it, but `ldd` on the binary shows which libssl it "
               "loads, and for the system's library `openssl version` gives its version. tls-groups X25519MLKEM768:X25519:prime256v1 makes the choice explicit on Redis 8.12 "
               "or later and Valkey 9.2.2 or later.")
FIX_KEX = ("Only classical TLS groups are set, so recorded sessions can be decrypted once a quantum computer breaks "
           "them. Put X25519MLKEM768 first in tls-groups, for example X25519MLKEM768:X25519:prime256v1."
           + OLD_OPENSSL)
FIX_OK = "No action: only post-quantum TLS groups are enabled." + OLD_OPENSSL
FIX_FALLBACK = ("A post-quantum TLS group is offered, but classical groups are still allowed, so a client without "
                "ML-KEM gets a classical exchange. Remove them once every client supports ML-KEM." + OLD_OPENSSL)
FIX_TLS12 = ("Only post-quantum groups are set, but they exist in TLS 1.3 only, and tls-protocols allows TLS 1.2: "
             "with an RSA certificate a TLS 1.2 client can still get {how}. Set tls-protocols TLSv1.3 once every "
             "client supports it." + OLD_OPENSSL)
HOW_DHE = ("finite-field Diffie-Hellman, since the server sets automatic DH parameters and tls-ciphers allows DHE "
           "suites")
HOW_DEFAULT = ("finite-field Diffie-Hellman (the server sets automatic DH parameters) or RSA key transport, both in "
               "OpenSSL's default cipher list, which applies while tls-ciphers is not set")
FIX_MAX = ("tls-protocols {value} leaves TLS 1.3 out, and post-quantum groups exist in TLS 1.3 only, so every "
           "connection that succeeds uses a classical key exchange. Add TLSv1.3.")
FIX_LIB_DEFAULT = ("The groups are OpenSSL's DEFAULT list: X25519MLKEM768 first with classical groups as a fallback "
                   "in OpenSSL 3.5 or later. Before 3.5 OpenSSL does not know DEFAULT here and the server does not "
                   "start.")
FIX_DEFAULT_MINUS = ("X25519MLKEM768, the only post-quantum group in OpenSSL 3.5's DEFAULT list, is removed, so only "
                     "classical groups are left.")
FIX_REFUSE = "The server does not start with this configuration: {why}."
FIX_CIPHERS_UNKNOWN = ("No word in tls-ciphers {value!r} is an OpenSSL cipher name or alias this scanner knows. If "
                       "OpenSSL matches no suite, the server does not start (checked with tls-ciphers NOPE, which "
                       "stops it with \"Failed to configure ciphers\"). Check the list with `openssl ciphers -v`.")
FIX_EMPTY = "No group OpenSSL 3.5 knows is left in tls-groups, so no TLS connection can succeed."
FIX_CIPHERS_DEFAULT = ("tls-ciphers is not set, so OpenSSL's default cipher list applies, and tls-protocols allows "
                       "TLS 1.2. With an RSA certificate it lets a TLS 1.2 client use RSA key transport, which a "
                       "quantum computer breaks (checked with OpenSSL 3.5.10). Set tls-ciphers "
                       "HIGH:!aNULL:!kRSA, or tls-protocols TLSv1.3.")
NOTE_PARSERS = "Redis (and Valkey before 9.0) and Valkey 9.0 or later read a quote on line {line} of {file} differently. "
NOTE_NO_ROOT = (" No redis.conf or valkey.conf that includes this file was found, so it was read alone, with the "
                "server's defaults for the rest.")
NOTE_INCLUDE = " An include could not be followed, so a setting in it may change this."
_ESC = {"n": "\n", "r": "\r", "t": "\t", "b": "\b", "a": "\a"}
_HEX = "0123456789abcdefABCDEF"


def _isspace(c: str) -> bool:
    return c in " \t\n\v\f\r"


def split_args(line: str, valkey9: bool = False) -> list[str] | None:
    """sdssplitargs: Redis and Valkey before 9.0, or (valkey9) Valkey 9.0 and later. None when the server
    rejects the line (an unbalanced quote; before Valkey 9.0 also a closing quote not followed by a blank)."""
    out: list[str] = []
    p, n = 0, len(line)
    at = lambda i: line[i] if i < n else ""
    while True:
        while p < n and _isspace(line[p]):
            p += 1
        if p >= n:
            return out
        cur: list[str] = []
        inq = insq = False
        while True:
            c = at(p)
            if inq:
                if c == "":
                    return None
                if c == "\\" and at(p + 1) == "x" and at(p + 2) and at(p + 2) in _HEX and at(p + 3) and at(p + 3) in _HEX:
                    cur.append(chr(int(line[p + 2:p + 4], 16)))
                    p += 4
                elif c == "\\" and at(p + 1):
                    cur.append(_ESC.get(at(p + 1), at(p + 1)))
                    p += 2
                elif c == '"':
                    p += 1
                    if valkey9:
                        inq = False
                    elif at(p) and not _isspace(at(p)):
                        return None
                    else:
                        break
                else:
                    cur.append(c)
                    p += 1
            elif insq:
                if c == "":
                    return None
                if c == "\\" and at(p + 1) == "'":
                    cur.append("'")
                    p += 2
                elif c == "'":
                    p += 1
                    if valkey9:
                        insq = False
                    elif at(p) and not _isspace(at(p)):
                        return None
                    else:
                        break
                else:
                    cur.append(c)
                    p += 1
            elif c in (" ", "\n", "\r", "\t", ""):
                break
            else:
                if c == '"':
                    inq = True
                elif c == "'":
                    insq = True
                else:
                    cur.append(c)
                p += 1
        out.append("".join(cur))


def _pieces(texts: list[tuple[Path, str]]) -> list[tuple[Path, int, str]]:
    """The lines of files read one after another with nothing between them (the server joins the files a
    wildcard matches, so a file without a final newline runs into the next), each with the file and line where
    it starts."""
    joined = "".join(t for _, t in texts)
    starts, pos = [], 0
    for path, t in texts:
        starts.append((pos, path, t))
        pos += len(t)
    out, off = [], 0
    for line in joined.split("\n"):
        i = max(k for k, s in enumerate(starts) if s[0] <= off) if starts else 0
        spos, path, t = starts[i]
        out.append((path, t.count("\n", 0, off - spos) + 1, line))
        off += len(line) + 1
    return out


def _within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except (OSError, ValueError):
        return False


def _locate(path: Path, target: str, root: Path, main: Path) -> Path | None:
    """A file or folder an include names, inside the scanned folder only. The server opens a relative path from
    its working folder, which a copy does not show: it is looked for beside the including file, then beside the
    main file. An absolute path (/etc/redis/...) is matched by its longest ending found there."""
    if not target:
        return None
    bases = [path.parent] + ([main.parent] if main.parent != path.parent else [])
    if os.path.isabs(target):
        parts = Path(target).parts[1:]
        tries = [b / Path(*parts[k:]) for k in range(1, len(parts)) for b in bases]
    else:
        tries = [b / target for b in bases]
    for t in tries:
        if t.exists() and _within(t, root):
            return t
    return None


def _targets(path: Path, target: str, root: Path, main: Path) -> list[Path] | None:
    """The files an include names, in order: one file, or what a wildcard in its last part matches (sorted, as
    glob() sorts; none is fine). None when a file without a wildcard is not there."""
    head, tail = os.path.split(target)
    if WILD.search(tail) and not WILD.search(head):
        folder = _locate(path, head, root, main) if head else path.parent
        if folder is None or not folder.is_dir():
            return []  # the server skips a wildcard that matches nothing; a folder not in the copy is unknown
        return sorted((Path(p) for p in globmod.glob(globmod.escape(str(folder)) + "/" + tail)
                       if Path(p).is_file()), key=lambda p: p.name.encode())
    if WILD.search(target):
        return None  # a wildcard in a folder name: not followed
    found = _locate(path, target, root, main)
    return [found] if found is not None and found.is_file() else None


def load(path: Path, root: Path, valkey9: bool, _seen: set | None = None, _main: Path | None = None,
         _texts: list | None = None) -> tuple[list[dict], bool, list[dict]]:
    """Every directive in the order the server reads them ({key, args, path, line}), whether every include was
    followed, and the lines the server rejects ({path, line, why})."""
    seen = set() if _seen is None else _seen
    main = _main or path
    if _texts is None:  # the main file; included files come with their text
        seen.add(str(path.resolve()))
        try:
            _texts = [(path, path.read_text(errors="replace"))]
        except OSError:
            return [], False, []
    out: list[dict] = []
    errors: list[dict] = []
    complete = True
    for where, n, raw in _pieces(_texts):
        line = raw.strip(" \t\r\n")
        if not line or line[0] == "#":
            continue
        args = split_args(line, valkey9)
        if args is None:
            errors.append({"path": where, "line": n, "why": f"line {n} has an unbalanced quote"})
            continue
        if not args:
            continue
        name = args[0].lower()
        if name == "include" and len(args) == 2:
            files = _targets(where, args[1], root, main)
            if files is None:
                complete = False
                continue
            texts = []
            for f in files:
                if str(f.resolve()) in seen or len(seen) > 100:
                    continue
                seen.add(str(f.resolve()))
                try:
                    texts.append((f, f.read_text(errors="replace")))
                except OSError:
                    complete = False
            if texts:
                sub, ok, err = load(texts[0][0], root, valkey9, seen, main, texts)
                out += sub
                errors += err
                complete = complete and ok
            continue
        out.append({"key": name, "args": args[1:], "path": where, "line": n})
    return out, complete, errors


def effective(settings: list[dict]) -> tuple[dict[str, dict], dict | None]:
    """The tls-* settings in effect (a later one wins), and the first one the server rejects, with why."""
    eff: dict[str, dict] = {}
    for s in settings:
        if not s["key"].startswith("tls-"):
            continue
        if s["key"] not in TLS_NAMES:
            return eff, {**s, "why": f"no Redis or Valkey release knows the setting {s['key']}"}
        if len(s["args"]) != 1:
            return eff, {**s, "why": f"{s['key']} takes one value, and here it has {len(s['args'])}; put a list in "
                                     "quotes, and a comment on a line of its own"}
        eff[s["key"]] = s
    return eff, None


def _protocols(value: str) -> list[str] | None:
    """parseProtocolsConfig: names separated by single spaces, any case; None if one is not a TLS version."""
    if value == "":
        return ["tlsv1.2", "tlsv1.3"]
    names = [t.lower() for t in value.split(" ")]
    return names if all(t in PROTOCOLS for t in names) else None


def unknown_ciphers(spec: str) -> bool:
    """Whether no word that adds suites to an OpenSSL cipher list is a name or alias this scanner knows."""
    if spec.strip().startswith(("DEFAULT", "SUITEB")):
        return False
    words = [w.partition("@")[0] for w in re.split(r"[:,\s]+", spec) if w]
    adds = [w for w in words if w and w[0] not in "!-+"]
    return bool(adds) and all(any(p not in ciphers._A and ciphers._suite(p) is None for p in w.split("+"))
                              for w in adds)


def judge(eff: dict[str, dict], bad: dict | None) -> tuple | None:
    """(status, algorithm, confidence, fix, deciding setting or None), or None when no TLS port is set."""
    port = eff.get("tls-port")
    if bad is not None:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(why=bad["why"]), bad
    if port is None:
        return None
    if not re.fullmatch(r"[0-9]+", port["args"][0]) or int(port["args"][0]) > 65535:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"tls-port {port['args'][0]} is not a port number"), port
    if int(port["args"][0]) == 0:
        return None
    proto = eff.get("tls-protocols")
    names = _protocols(proto["args"][0]) if proto else ["tlsv1.2", "tlsv1.3"]
    if names is None:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"tls-protocols {proto['args'][0]!r} is not a list of TLSv1, TLSv1.1, TLSv1.2 and TLSv1.3 "
                "separated by single spaces"), proto
    spec = eff.get("tls-ciphers")
    if spec is not None and unknown_ciphers(spec["args"][0]):  # Redis sets the list whatever the protocols
        return "unknown", "TLS groups", "medium", FIX_CIPHERS_UNKNOWN.format(value=spec["args"][0]), spec
    if "tlsv1.3" not in names:
        return "broken", "TLS groups", "high", FIX_MAX.format(value=repr(proto["args"][0])), proto
    tls12 = any(n != "tlsv1.3" for n in names)
    groups = eff.get("tls-groups")
    if groups is None or groups["args"][0] == "":
        return "unknown", "OpenSSL default TLS groups", "medium", FIX_OPENSSL, groups
    g = parse_groups(groups["args"][0])
    if "rejected" in g:
        return "unknown", "TLS groups", "high", FIX_REFUSE.format(
            why=f"OpenSSL does not know the group {g['rejected']!r}, so it rejects the whole tls-groups list (names "
                "are separated by colons; a ? in front lets OpenSSL skip a name it does not know)"), groups
    status, alg, conf, fix = _rate(g, tls12, eff)
    return status, alg, conf, fix + NEEDS, groups


def _rate(g: dict, tls12: bool, eff: dict) -> tuple[str, str, str, str]:
    pq, classical = g["pq"], g["classical"]
    if g["default"]:
        if pq:
            return "resistant", pq[0], "medium", FIX_FALLBACK
        if not g["default_hybrid"]:
            return "broken", "OpenSSL DEFAULT TLS groups", "medium", FIX_DEFAULT_MINUS
        return "unknown", "OpenSSL DEFAULT TLS groups", "medium", FIX_LIB_DEFAULT
    if not pq and not classical:
        return "unknown", "TLS groups", "high", FIX_EMPTY
    if not pq:
        return "broken", classical[0], "high", FIX_KEX
    if classical:
        return "resistant", pq[0], "medium", FIX_FALLBACK
    if not tls12:
        return "resistant", pq[0], "high", FIX_OK
    spec = eff.get("tls-ciphers")
    if spec is None or spec["args"][0] == "":
        return "resistant", pq[0], "medium", FIX_TLS12.format(how=HOW_DEFAULT)
    how = [HOW_DHE] if not dhe_excluded(spec["args"][0]) else []
    if "kRSA" in ciphers.evaluate(spec["args"][0])["kinds"]:
        how.append(HOW_KRSA.replace("ssl_ciphers", "tls-ciphers"))
    if not how:
        return "resistant", pq[0], "high", FIX_OK
    return "resistant", pq[0], "medium", FIX_TLS12.format(how=" or ".join(how))


_BLOCKS = re.compile(r"[{;][ \t]*$", re.M)  # nginx, Apache and HAProxy-style files; never in redis.conf


def kind(path: Path, text: str) -> str | None:
    if path.suffix != ".conf" or _BLOCKS.search(text):
        return None
    if MAIN_NAME.match(path.name):
        return "main"
    return "part" if HINT.search(text) else None


def _includes(main: Path, path: Path, root: Path) -> bool:
    """Whether main's include lines reach path. Quotes are read as Valkey 9 reads them: Redis reads a line the
    same way or refuses it, and then the finding is on that line of the main file's chain either way."""
    want = path.resolve()
    todo, seen = [main], set()
    while todo:
        cur = todo.pop()
        if cur.resolve() in seen or len(seen) > 100:
            continue
        seen.add(cur.resolve())
        try:
            text = cur.read_text(errors="replace")
        except OSError:
            continue
        for line in text.split("\n"):
            args = split_args(line.strip(" \t\r\n"), True)
            if args and len(args) == 2 and args[0].lower() == "include":  # "#include" is another word
                for m in _targets(cur, args[1], root, main) or []:
                    if m.resolve() == want:
                        return True
                    todo.append(m)
    return False


def _root_for(path: Path, root: Path) -> tuple[Path | None, bool]:
    """(the redis.conf, valkey.conf or sentinel.conf up to two folders above whose includes reach this file,
    whether there is such a file at all)."""
    nearby = False
    for d in (path.parent, path.parent.parent, path.parent.parent.parent):
        try:
            mains = sorted(f for f in d.iterdir() if MAIN_NAME.match(f.name) and f.is_file() and f != path
                           and kind(f, f.read_text(errors="replace")) == "main")
        except OSError:
            continue
        for main in mains:
            if _within(main, root):
                nearby = True
                if _includes(main, path, root):
                    return main, nearby
    return None, nearby


def _result(start: Path, root: Path, valkey9: bool):
    settings, complete, errors = load(start, root, valkey9)
    eff, bad = effective(settings)
    if errors:
        e = errors[0]
        return ("unknown", "TLS groups", "high", FIX_REFUSE.format(why=e["why"]), e), complete, eff
    return judge(eff, bad), complete, eff


def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> tuple[list[Finding], list[tuple]]:
    """Findings for this file, and the tls-ciphers lists it sets that TLS 1.2 uses: [(value, line)]."""
    rel = rel_path(root, path)
    lines = text.split("\n")
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}
    if kind(path, text) == "main":
        main = path
    else:
        main, nearby = _root_for(path, root)
        if main is None and nearby:
            return [], []  # a redis.conf is near it but does not include it: the server never reads it
    start = main or path
    here = path.resolve()
    (res_a, complete, eff), (res_b, _, _) = _result(start, root, False), _result(start, root, True)
    out: list[Finding] = []

    def add(rule, alg, primitive, status, conf, fix, at):
        out.append(Finding(rule_id=rule, algorithm=alg, primitive=primitive, quantum_status=status, params=None,
                           line=at, confidence=conf, fix_hint=fix,
                           snippet=lines[at - 1].strip() if snippets else None, **base))

    if res_a is None and res_b is None:
        return [], []
    if res_a is not None and res_b is not None and res_a[:4] == res_b[:4]:
        status, alg, conf, fix, decided = res_a
    else:  # the two quote readings disagree: say both
        # Only a closing quote followed by more of the word reads differently, and Redis refuses that line: its
        # reading is a refusal that names the file and line (a file without the TLS port reads the same in both)
        first = res_a or res_b  # res_a is never None here; this only keeps a scan from failing if it were
        decided = first[4]
        say = lambda r: "TLS stays off." if r is None else f"{r[0]}: {r[3]}"
        status, alg, conf = "unknown", first[1], "medium"
        fix = (NOTE_PARSERS.format(line=decided["line"], file=rel_path(root, decided["path"]))
               + "Read as Redis reads it, " + say(res_a) + " Read as Valkey 9 reads it, " + say(res_b))
    if decided is None:
        decided = eff.get("tls-port")
    if main is None:
        conf = "low" if decided is None or decided.get("key") != "tls-groups" else conf
        fix += NOTE_NO_ROOT
    if not complete:
        conf, fix = "low", fix + NOTE_INCLUDE
    if decided is not None and decided["path"].resolve() == here:
        add("qr.cfg.redis-kex", alg, "key-agree", status, conf, f"Redis or Valkey server: {fix}", decided["line"])
    if fix.startswith(FIX_REFUSE.split("{")[0]) or fix.startswith(FIX_EMPTY):
        return out, []  # the server does not start, or no connection succeeds: no cipher list is used
    if res_a is None or res_a[:4] != (res_b or (None,) * 4)[:4]:
        return out, []
    proto = eff.get("tls-protocols")
    names = _protocols(proto["args"][0]) if proto else ["tlsv1.2", "tlsv1.3"]
    if not names or all(n == "tlsv1.3" for n in names):
        return out, []  # TLS 1.2 is off: the cipher list is never used
    spec = eff.get("tls-ciphers")
    if spec is not None and spec["args"][0] != "":
        return out, [(spec["args"][0], spec["line"])] if spec["path"].resolve() == here else []
    port = eff.get("tls-port")
    if port is not None and port["path"].resolve() == here:
        add("qr.cfg.redis-ciphers-default", "RSA key exchange", "pke", "broken",
            "low" if main is None else "medium", FIX_CIPHERS_DEFAULT, port["line"])
    return out, []
