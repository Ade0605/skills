"""lighttpd servers: the TLS key exchange that lighttpd.conf and the files it includes set.

Checked against lighttpd 1.4.67, 1.4.68, 1.4.76, 1.4.77, 1.4.82, 1.4.83 and 1.4.85 built with OpenSSL 3.5.10, and
1.4.76 and 1.4.85 built with OpenSSL 3.0.13 (tests/fixtures/lighttpd/SOURCE.md). Only mod_openssl is rated.

- ssl.openssl.ssl-conf-cmd holds OpenSSL commands. Groups, Curves and ECDHParameters set the groups (the last one in
  the list wins), MinProtocol, MaxProtocol and Protocol the TLS versions, CipherString the TLS 1.2 suites. A command or
  value OpenSSL rejects stops the server.
- The file does not say which release reads it, and the defaults differ:
  - groups: OpenSSL's own up to 1.4.76; X25519:P-256:P-384:X448 from 1.4.77 to 1.4.82, classical even with OpenSSL
    3.5; the same with X25519MLKEM768 first from 1.4.83, when built with OpenSSL 3.5 or later;
  - TLS 1.2 is allowed up to 1.4.76 (the oldest version is TLS 1.3 from 1.4.77);
  - the cipher list allows RSA key transport up to 1.4.67 and DHE up to 1.4.74, and ECDHE suites only from 1.4.75;
  - ssl.ec-curve sets one curve up to 1.4.67, and is ignored from 1.4.68.
- TLS is set in the global scope and in $SERVER["socket"] == "..." blocks, and ignored in other conditions. A socket
  with its own ssl.pemfile takes each setting it does not have from the global scope; one with only ssl.engine takes all.
- The file is read with lighttpd's grammar: variables, +, +=, :=, arrays, nested conditions, include with wildcards and
  braces, all names in any case. Includes are relative to the main file's folder. include_shell is not run.
"""

from __future__ import annotations

import glob as globmod
import os
import re
from pathlib import Path

from ..models import Finding
from . import ciphers, looks_like_test, rel_path, sha384_hex
from .dovecot import parse_groups
from .postgres import dhe_excluded
from .redis import unknown_ciphers

MAIN_NAME = re.compile(r"^lighttpd[\w.-]*\.conf$", re.I)
HINT = re.compile(r"^[ \t]*ssl\.(?:engine|pemfile|openssl\.ssl-conf-cmd|cipher-list|ec-curve)[ \t]*(?:\+|:)?=", re.M | re.I)
# the ssl.* settings of mod_openssl that need an ssl.pemfile beside them in a socket block
SSL_KEYS = {"ssl.cipher-list", "ssl.openssl.ssl-conf-cmd", "ssl.stek-file", "ssl.privkey", "ssl.ca-file",
            "ssl.ca-dn-file", "ssl.ca-crl-file", "ssl.read-ahead", "ssl.disable-client-renegotiation",
            "ssl.verifyclient.activate", "ssl.verifyclient.enforce", "ssl.verifyclient.depth",
            "ssl.verifyclient.username", "ssl.verifyclient.exportcert", "ssl.acme-tls-1", "ssl.stapling-file",
            "ssl.verifyclient.ca-file", "ssl.verifyclient.ca-dn-file", "ssl.verifyclient.ca-crl-file"}
OTHER_TLS = ("mod_gnutls", "mod_mbedtls", "mod_nss", "mod_wolfssl")
GROUP_CMDS = ("groups", "curves", "ecdhparameters")
# ssl_conf_cmds in OpenSSL 3.5.10's ssl/ssl_conf.c (the names a file may use), and lighttpd's own SecurityLevel
COMMANDS = {"signaturealgorithms", "clientsignaturealgorithms", *GROUP_CMDS, "cipherstring", "ciphersuites", "protocol",
            "minprotocol", "maxprotocol", "options", "verifymode", "certificate", "privatekey", "serverinfofile",
            "chaincapath", "chaincafile", "chaincastore", "verifycapath", "verifycafile", "verifycastore",
            "requestcafile", "clientcafile", "requestcapath", "clientcapath", "requestcastore", "clientcastore",
            "dhparameters", "recordpadding", "numtickets", "securitylevel"}
VERSIONS = {"None": 0, "SSLv3": 1, "TLSv1": 2, "TLSv1.1": 3, "TLSv1.2": 4, "TLSv1.3": 5}
PROTOCOL_WORDS = {"all", "sslv2", "sslv3", "tlsv1", "tlsv1.1", "tlsv1.2", "tlsv1.3", "dtlsv1", "dtlsv1.2"}
SUFFIX = ":!aNULL:!eNULL:!EXP"  # lighttpd adds this to every CipherString

GROUPS = '"Groups" => "X25519MLKEM768:X25519:P-256"'
OLD_OPENSSL = (" This needs OpenSSL 3.5 or later, the first with ML-KEM: OpenSSL 3.0 to 3.2 reject the whole list, and "
               "lighttpd then does not start; 3.3 and 3.4 skip a name written with a ? in front (?X25519MLKEM768) and "
               "reject one without.")
FIX_DEFAULT = ("No groups are set, so the release decides. lighttpd 1.4.83 or later built with OpenSSL 3.5 or later offers "
               "X25519MLKEM768 first, with classical groups as a fallback. lighttpd 1.4.77 to 1.4.82 offers classical "
               "groups only, even with OpenSSL 3.5. Up to 1.4.76 OpenSSL's own default applies, which has "
               "X25519MLKEM768 from OpenSSL 3.5. `lighttpd -v` prints the release. Better, set the groups: "
               "ssl.openssl.ssl-conf-cmd = (" + GROUPS + ") with OpenSSL 3.5 or later.")
FIX_EC_CURVE = ("ssl.ec-curve sets one classical curve, the only group, up to lighttpd 1.4.67. From 1.4.68 it is ignored. "
                "Remove it. ")
FIX_KEX = ("Only classical TLS groups are set, so recorded sessions can be decrypted once a quantum computer breaks "
           "them. Put X25519MLKEM768 first in ssl.openssl.ssl-conf-cmd, for example " + GROUPS + "." + OLD_OPENSSL)
FIX_OK = "No action: only post-quantum TLS groups are enabled." + OLD_OPENSSL
FIX_FALLBACK = ("A post-quantum TLS group is offered, but classical groups are still allowed, so a client without ML-KEM "
                "gets a classical exchange. Remove them once every client supports ML-KEM." + OLD_OPENSSL)
FIX_TLS12 = ("Only post-quantum groups are set, but they exist in TLS 1.3 only. {when}, a TLS 1.2 client of a server with "
             "an RSA certificate can still get {how}. Set \"MinProtocol\" => \"TLSv1.3\" once every client supports it."
             + OLD_OPENSSL)
HOW_OLD = ("finite-field Diffie-Hellman, which the default cipher list of those releases allows (with RSA key "
           "transport up to 1.4.67)")
HOW_DHE = "finite-field Diffie-Hellman, since the cipher list allows DHE suites"
HOW_KRSA = "RSA key transport, which the cipher list allows"
WHEN_74 = "Up to lighttpd 1.4.74"
WHEN_76 = "Up to lighttpd 1.4.76, where TLS 1.2 is allowed unless MinProtocol says otherwise"
WHEN_SET = "TLS 1.2 is allowed here, so"
FIX_MAX = ("{what} leaves TLS 1.3 out, and post-quantum groups exist in TLS 1.3 only, so every connection that succeeds "
           "uses a classical key exchange. Allow TLS 1.3.")
FIX_LIB_DEFAULT = ("The groups are OpenSSL's DEFAULT list: X25519MLKEM768 first with classical groups as a fallback in "
                   "OpenSSL 3.5 or later. OpenSSL 3.0 does not know DEFAULT here, and lighttpd then does not start.")
FIX_DEFAULT_MINUS = ("X25519MLKEM768, the only post-quantum group in OpenSSL 3.5's DEFAULT list, is removed, so only "
                     "classical groups are left.")
FIX_REFUSE = "lighttpd does not start with this configuration: {why}."
FIX_EMPTY = ("No group OpenSSL 3.5 knows is left, so no TLS connection can succeed. OpenSSL 3.0 rejects the list, and "
             "lighttpd then does not start.")
FIX_NO_VERSION = "No TLS version is left ({what}), so no TLS connection can succeed."
FIX_CIPHERS_UNKNOWN = ("No word in the cipher list {value!r} is an OpenSSL cipher name or alias this scanner knows. If "
                       "OpenSSL matches no suite, lighttpd does not start. Check the list with `openssl ciphers -v`.")
FIX_OTHER = ("TLS is served by {module}, not mod_openssl. This scanner rates only mod_openssl, so check what {module} "
             "and its library offer, for example with `openssl s_client -groups X25519MLKEM768` from OpenSSL 3.5.")
FIX_UNRESOLVED = "The TLS settings depend on a variable this scan cannot read, so check what `lighttpd -p` prints for them."
FIX_LEGACY_TLS = "TLS 1.0 and 1.1 are deprecated (RFC 8996). Set \"MinProtocol\" => \"TLSv1.2\" or \"TLSv1.3\"."
FIX_LEGACY_LEVEL = (" OpenSSL 3 refuses them at its default security level, so they work only with an older OpenSSL or with "
                    "@SECLEVEL=0 in the cipher list.")
NOTE_MAYBE12 = ("This list is used in TLS 1.2 only. From lighttpd 1.4.77 TLS 1.2 is off unless MinProtocol allows it, which "
                "is not set here. ")
NOTE_NO_ROOT = (" No lighttpd.conf that includes this file was found, so it was read alone, with lighttpd's defaults for "
                "the rest.")
NOTE_INCLUDE = (" An include could not be followed, or a command in include_shell was not run, so a setting from it may "
                "change this.")
NOTE_DROPPED = (" Line {line} of {name} has a word or sign lighttpd does not expect there: releases up to 1.4.68 do not "
                "start with it, and later ones ignore it, so check that line.")
NOTE_NEWER = (" Line {line} of {name} uses if, elif, elsif or elseif, which lighttpd knows from 1.4.74: releases up to 1.4.68 "
              "do not start with it, and 1.4.69 to 1.4.73 misread the block.")

_PUNCT = {"(": "LP", "[": "LB", "]": "RB", "{": "LC"}
_KEY = re.compile(r"[A-Za-z0-9._-]+")
UNKNOWN = ("?",)


class Refused(Exception):
    """lighttpd does not start: path, line, why."""

    def __init__(self, path: Path, line: int, why: str):
        super().__init__(why)
        self.path, self.line, self.why = path, line, why


def tokens(text: str, path: Path) -> list[tuple[str, str, int]]:
    """config_tokenizer: [(kind, text, line)], ending in EOL and END. Raises Refused."""
    out: list[tuple[str, str, int]] = []
    i, n, line, parens, cond = 0, len(text), 1, 0, False
    prev, after_if = "", False

    def put(kind: str, value: str = "") -> None:
        nonlocal prev
        out.append((kind, value, line))
        prev = kind

    def bad(why: str) -> Refused:
        return Refused(path, line, f"line {line} {why}")

    while i < n:
        c, two = text[i], text[i:i + 2]
        if c in " \t":
            i += 1
        elif c == "#":
            while i < n and text[i] not in "\r\n":
                i += 1
        elif c in "\r\n":
            start = line
            while i < n and text[i] in "\r\n \t#":
                if text[i] == "#":
                    while i < n and text[i] not in "\r\n":
                        i += 1
                else:
                    if text[i] in "\r\n":
                        line += 1
                        i += text[i:i + 2] == "\r\n"
                    i += 1
            if not parens:
                out.append(("EOL", "", start))
                prev = "EOL"
        elif c == "=":
            if parens:
                if two != "=>":
                    raise bad("has = in an array, where => is needed")
                put("=>")
                i += 2
            elif cond:
                if two not in ("==", "=~", "=^", "=$"):
                    raise bad("has a condition without ==, =~, =^ or =$")
                put("COND", two)
                cond = False
                i += 2
            else:
                put("ASSIGN", "=")
                i += 1
        elif c == "!":
            if not cond or two not in ("!=", "!~"):
                raise bad("has an unexpected !")
            put("COND", two)
            cond = False
            i += 2
        elif c == ",":
            if parens:
                put("COMMA")
            i += 1
        elif c == '"':
            if prev in ("STR", "KEY"):
                raise bad("has a string where an operator is needed")
            m = re.compile(r'"((?:\\"|[^"])*)"').match(text, i)
            if not m:
                raise bad("has no closing quote")
            put("STR", m.group(1).replace('\\"', '"'))
            i = m.end()  # a newline inside a string does not count, as in lighttpd
        elif c == ")":
            if not parens:
                raise bad("has an unmatched )")
            parens -= 1
            put("RP")
            i += 1
        elif c in _PUNCT:
            parens += c == "("
            put(_PUNCT[c])
            i += 1
        elif c == "$":
            cond = True
            put("DOLLAR", "if" if after_if else "")
            after_if = False
            i += 1
        elif c == "+":
            put("ASSIGN", "+=") if two == "+=" else put("PLUS")
            i += 2 if two == "+=" else 1
        elif c == ":":
            if two != ":=":
                raise bad("has an unexpected :")
            put("ASSIGN", ":=")
            i += 2
        elif c == "}":
            put("RC")
            i += 1
            while i < n and text[i] in " \t":
                i += 1
            if i < n and text[i] not in "\r\n#":
                put("EOL")
        elif c == "\xa0":
            i += 1
        elif cond:
            m = re.compile(r"[A-Za-z_]+").match(text, i)
            if not m:
                raise bad("has an invalid character in a condition")
            put("VAR", m.group())
            i = m.end()
        elif c in "0123456789":
            m = re.compile(r"[0-9]+").match(text, i)
            put("INT", m.group())
            i = m.end()
        else:
            m = _KEY.match(text, i)
            if not m:
                raise bad("has an invalid character")
            word = m.group()
            i = m.end()
            if i == n:
                raise bad("ends the file with a name and no line break")
            if word == "if" and re.compile(r"[ \t]*\$").match(text, i):
                after_if = True
                continue
            kind = {"include": "INCLUDE", "include_shell": "SHELL", "global": "GLOBAL", "else": "ELSE", "elif": "ELSE",
                    "elsif": "ELSE", "elseif": "ELSE"}.get(word, "KEY")
            if kind == "KEY" and prev == "KEY":
                raise bad("has two names with no operator between them")
            put(kind, word)
    put("EOL")
    put("END")
    return out


class Scope:
    """The global scope or one condition block."""

    def __init__(self, parent: "Scope | None", label: str, socket: bool):
        self.parent, self.label, self.socket = parent, label, socket
        self.values: dict[str, dict] = {}  # lower-case name: {val, path, line}
        self.children: dict[str, Scope] = {}


def _within(path: Path, root: Path) -> bool:
    try:
        path.resolve().relative_to(root.resolve())
        return True
    except (OSError, ValueError):
        return False


def _braces(pattern: str) -> list[str]:
    """{a,b} expanded, as GLOB_BRACE does (no nesting)."""
    m = re.search(r"\{([^{}]*)\}", pattern)
    if not m:
        return [pattern]
    return [p for alt in m.group(1).split(",") for p in _braces(pattern[:m.start()] + alt + pattern[m.end():])]


class Reader:
    """Evaluates a configuration as lighttpd does. complete is False when an include could not be followed."""

    def __init__(self, main: Path, root: Path, alone: bool = False):
        self.main, self.root = main, root
        self.complete = True
        self.strict = not alone  # a part read alone may use names its main file sets
        self.visited: set[Path] = set()
        self.scope = self.top = Scope(None, "global", False)
        self.top.values["var.cwd"] = self.top.values["var.pid"] = {"val": UNKNOWN}
        self.scopes = [self.top]
        self.depth = 0
        self.in_global = False
        self.dropped: tuple[Path, int] | None = None  # the first token no rule expects
        self.newer: tuple[Path, int] | None = None  # the first if, elif, elsif or elseif

    def read(self, path: Path) -> None:
        self.visited.add(path.resolve())
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            self.complete = False
            return
        _Parser(self, path, tokens(text, path)).run()

    # values: ("s", text), ("i", number), ("a", [{key, val, path, line}]) or UNKNOWN
    def lookup(self, name: str, path: Path, line: int) -> tuple:
        scope: Scope | None = self.scope
        while scope is not None and not name.startswith("env."):
            if name in scope.values:
                return scope.values[name]["val"]
            scope = scope.parent
        if name.startswith("env.") or not self.strict or not self.complete:
            return UNKNOWN
        raise Refused(path, line, f"line {line} uses {name}, which is not set")

    @staticmethod
    def merge(a: tuple, b: tuple, path: Path, line: int) -> tuple:
        if UNKNOWN in (a, b):
            return UNKNOWN
        if "a" not in (a[0], b[0]):
            return ("i", a[1] + b[1]) if a[0] == b[0] == "i" else ("s", f"{a[1]}{b[1]}")
        if a[0] != b[0]:
            raise Refused(path, line, f"line {line} joins an array and a single value")
        got = list(a[1])
        for e in b[1]:
            same = next((o for o in got if e["key"] is not None and o["key"] is not None
                         and o["key"].lower() == e["key"].lower()), None)
            if same is None:
                got.append(e)
            elif UNKNOWN not in (same["val"], e["val"]) and (same["val"] != e["val"] or e["val"][0] == "a"):
                raise Refused(path, line, f"line {line} sets {e['key']} again in an array that has it")
        return ("a", got)

    def include(self, name: str, path: Path, line: int) -> None:
        for target in _braces(name):
            self._include(target, name, path, line)

    def _include(self, target: str, name: str, path: Path, line: int) -> None:
        base = self.main.parent
        head, tail = os.path.split(target)
        if re.match(r"\.\.?/", target):
            self.complete = False  # relative to the folder lighttpd was started in, which a copy does not show
        if re.search(r"[*?\[]", head):
            self.complete = False
            return
        folder = self._find(base, head) if head else base
        wild = re.search(r"[*?\[]", tail)
        files = [] if folder is None else sorted(
            (Path(p) for p in globmod.glob(globmod.escape(str(folder)) + "/" + tail)), key=lambda p: p.name.encode())
        if folder is None or not files and not wild and name == target:
            self.complete = False  # lighttpd would not start; a copy may lack the file
        for f in files:
            if f.is_file() and _within(f, self.root) and self.depth < 20:
                self.depth += 1
                self.read(f)
                self.depth -= 1
            else:
                self.complete = False

    def _find(self, base: Path, head: str) -> Path | None:
        """The folder an include names: beside the main file, an absolute one by its longest ending found there."""
        if not os.path.isabs(head):
            tries = [base / head]
        else:
            parts = Path(head).parts[1:]
            tries = [base / Path(*parts[k:]) for k in range(len(parts))]
            tries += [base] if parts and parts[-1] == base.resolve().name or head == str(base.resolve()) else []
            tries += [base] if parts and parts[-1] == "lighttpd" else []  # /etc/lighttpd/x.conf beside the main file
        return next((t for t in tries if t.is_dir() and _within(t, self.root)), None)


_VALUE = ("STR", "INT", "LP", "KEY")
_LINE = ("EOL", "KEY", "GLOBAL", "DOLLAR", "INCLUDE", "SHELL")
_OPPOSITE = {"==": "!=", "!=": "==", "=~": "!~", "!~": "=~", "=^": "!^", "=$": "!$"}


class _Parser:
    """configparser.y for one file, in the reader's current scope. From 1.4.69 lighttpd's generated parser silently
    drops a token it does not expect, and refuses a file only when it ends inside a statement or block; so does this.
    Earlier releases refuse the file, so the first token dropped is kept."""

    def __init__(self, reader: Reader, path: Path, toks: list[tuple[str, str, int]]):
        self.r, self.path, self.toks, self.i = reader, path, toks, 0

    @property
    def kind(self) -> str:
        return self.toks[self.i][0]

    def skip_to(self, *kinds: str) -> str:
        """Drop tokens until one of these."""
        while self.kind not in kinds:
            if self.kind == "END":
                raise Refused(self.path, self.toks[self.i][2], f"the file ends inside an unfinished setting or block "
                                                               f"(line {self.toks[self.i][2]})")
            self.drop()
        return self.kind

    def drop(self) -> None:
        self.r.dropped = self.r.dropped or (self.path, self.toks[self.i][2])
        self.i += 1

    def take(self, *kinds: str) -> tuple[str, str, int]:
        self.skip_to(*kinds)
        self.i += 1
        return self.toks[self.i - 1]

    def run(self) -> None:
        self.lines("END")

    def lines(self, close: str) -> None:
        while self.skip_to(close, *_LINE) != close:
            if self.kind == "EOL":
                self.i += 1
            elif self.kind == "KEY":
                self.setting()
            elif self.kind == "GLOBAL":
                line = self.take("GLOBAL")[2]
                self.not_in_global(line)
                before, self.r.in_global = self.r.in_global, True
                self.block(self.r.top)
                self.r.in_global = before
            elif self.kind == "DOLLAR":
                self.conditions()
            else:
                shell = self.kind == "SHELL"
                line = self.take("INCLUDE", "SHELL")[2]
                name = self.text()
                if shell or name is None:
                    self.r.complete = False
                else:
                    self.r.include(name, self.path, line)

    def block(self, scope: Scope) -> None:
        old, self.r.scope = self.r.scope, scope
        self.take("LC")
        self.lines("RC")
        self.i += 1
        self.r.scope = old

    def conditions(self) -> None:
        """A condition and its else branches, each of which must be a block not seen before."""
        before, op, label = self.condition()
        while self.toks[self.i][0] == "EOL" and self.toks[self.i + 1][0] == "ELSE":
            self.i += 1
            _, word, line = self.take("ELSE")
            if word != "else":
                self.r.newer = self.r.newer or (self.path, line)
            if not op:
                raise Refused(self.path, line, f"line {line} has an else after the last else")
            if self.kind == "DOLLAR":
                scope, op, label = self.condition()
            else:  # the key of a plain else is the condition before it, reversed
                label = label.replace(f"] {op} ", f"] {_OPPOSITE[op]} ", 1)
                new = label not in self.r.scope.children
                scope, op = self.child(label, False), ""
                self.block(scope)
                if not new:
                    raise Refused(self.path, line, f"line {line} has an else that is never reached")
            if self.r.scopes.index(before) >= self.r.scopes.index(scope):
                raise Refused(self.path, line, f"line {line} has an else condition that is never reached")
            before = scope

    def not_in_global(self, line: int) -> None:
        if self.r.in_global and self.r.scope is self.r.top:
            raise Refused(self.path, line, f"line {line} has a block inside a global block")

    def condition(self) -> tuple[Scope, str, str]:
        _, word, line = self.take("DOLLAR")
        if word:
            self.r.newer = self.r.newer or (self.path, line)
        var = self.take("VAR")[1]
        self.take("LB")
        tag = self.text()
        self.take("RB")
        op = self.take("COND")[1]
        value = self.text()
        self.not_in_global(line)
        label = f"{var}[{tag}] {op} {value}"
        scope = self.child(label, (var, tag, op) == ("SERVER", "socket", "=="))
        self.block(scope)
        return scope, op, label

    def child(self, label: str, socket: bool) -> Scope:
        """The block for a condition; the same condition in the same place is the same block."""
        parent = self.r.scope
        if label not in parent.children:
            parent.children[label] = Scope(parent, label, socket)
            self.r.scopes.append(parent.children[label])
        return parent.children[label]

    def setting(self) -> None:
        _, name, line = self.take("KEY")
        op = self.take("ASSIGN")[1]
        value = self.expression()
        name = (name if "." in name else "var." + name).lower()
        values = self.r.scope.values
        if name.startswith("env."):
            raise Refused(self.path, line, f"line {line} sets an environment variable")
        if op == "=" and name in values:
            raise Refused(self.path, line, f"line {line} sets {name} again in the same block (use += or :=)")
        if op == "+=":
            scope: Scope | None = self.r.scope
            while scope is not None and name not in scope.values:
                scope = scope.parent
            if scope is not None:
                value = Reader.merge(scope.values[name]["val"], value, self.path, line)
        values[name] = {"val": value, "path": self.path, "line": line}

    def text(self) -> str | None:
        line = self.toks[self.i][2]
        v = self.expression()
        if v[0] == "a":
            raise Refused(self.path, line, f"line {line} has an array where a string is needed")
        return None if v == UNKNOWN else str(v[1])

    def expression(self) -> tuple:
        v = self.value()
        while self.kind == "PLUS":
            line = self.take("PLUS")[2]
            v = Reader.merge(v, self.value(), self.path, line)
        return v

    def value(self) -> tuple:
        self.skip_to(*_VALUE)
        if self.kind == "STR":
            return "s", self.take("STR")[1]
        if self.kind == "INT":
            return "i", int(self.take("INT")[1])
        if self.kind == "LP":
            return self.array()
        _, name, line = self.take("KEY")
        return self.r.lookup((name if "." in name else "var." + name).lower(), self.path, line)

    def array(self) -> tuple:
        self.take("LP")
        got: list[dict] = []
        while self.skip_to("RP", "COMMA", *_VALUE) != "RP":
            if self.kind == "COMMA":  # extra commas count for nothing; one before any element is an unexpected token
                if got:
                    self.i += 1
                else:
                    self.drop()
                continue
            line = self.toks[self.i][2]
            val, key = self.expression(), None
            if self.kind == "=>":
                self.i += 1
                if val[0] == "a":
                    raise Refused(self.path, line, f"line {line} has an array as an array key")
                key = None if val == UNKNOWN else str(val[1])
                val = self.expression()
            if key is not None and any(e["key"] is not None and e["key"].lower() == key.lower() for e in got):
                raise Refused(self.path, line, f"line {line} has {key} twice in one array")
            got.append({"key": key, "val": val, "path": self.path, "line": line})
            self.skip_to("RP", "COMMA")
        self.i += 1
        return "a", got


def _bool(v: tuple) -> bool | None:
    """An enable/disable setting: also true/false and a number; None when lighttpd refuses it."""
    if v[0] == "i":
        return v[1] != 0
    low = v[1].lower() if v[0] == "s" else ""
    return True if low in ("enable", "true", "1") else False if low in ("disable", "false", "0") else None


def listeners(r: Reader) -> list[dict]:
    """Each place that serves TLS: {engine, cmds, ciphers, curve} (settings in effect). Raises Refused."""
    out = []
    top = r.top.values
    for scope in r.scopes:
        if scope is not r.top and not scope.socket:
            continue
        own = scope.values
        mine = {k for k in own if k in SSL_KEYS}
        if scope is not r.top and not mine and "ssl.engine" not in own and "ssl.pemfile" not in own:
            continue  # nothing of its own: as the global scope
        engine = own.get("ssl.engine") or top.get("ssl.engine")
        if engine is None:
            continue
        on = True if engine["val"] == UNKNOWN else _bool(engine["val"])
        if on is None:
            raise Refused(engine["path"], engine["line"], f"ssl.engine on line {engine['line']} is not enable or disable")
        if not on:
            continue
        if "ssl.pemfile" not in own and r.strict and r.complete and not _module(r):
            if mine and scope is not r.top:
                raise Refused(engine["path"], engine["line"],
                              "a socket block with ssl.* settings besides ssl.engine needs its own ssl.pemfile")
            if "ssl.pemfile" not in top:
                raise Refused(engine["path"], engine["line"], "ssl.engine is on and no ssl.pemfile is set")
        pick = lambda k: own.get(k) or top.get(k)
        out.append({"engine": engine, "cmds": pick("ssl.openssl.ssl-conf-cmd"), "ciphers": pick("ssl.cipher-list"),
                    "curve": pick("ssl.ec-curve")})
    return out


def _versions(cmds: dict[str, dict]) -> tuple | None:
    """(allows TLS 1.3, allows TLS 1.2: True, False or None when the release decides, the deciding element), or a
    ("bad", element) pair for a value OpenSSL rejects."""
    low, high = None, 5
    off: set[str] = set()
    last = None
    for name, e in cmds.items():
        value = e["val"][1] if e["val"][0] == "s" else ""
        if name in ("minprotocol", "maxprotocol"):
            if value not in VERSIONS:
                return "bad", e
            if name == "minprotocol":
                low = VERSIONS[value]
            else:
                high = VERSIONS[value] or 5
                last = e if high < 5 else last
        elif name == "protocol":
            for word in value.split(","):
                word = word.strip(" \t")
                on, word = word[:1] != "-", word.lstrip("+-").lower()
                if word not in PROTOCOL_WORDS:
                    return "bad", e
                names = PROTOCOL_WORDS if word == "all" else {word}
                off = off - names if on else off | names
            last = e if "tlsv1.3" in off else last
    tls13 = high == 5 and "tlsv1.3" not in off
    older = high >= 4 and "tlsv1.2" not in off or any(high >= v and n not in off for n, v in (("tlsv1", 2), ("tlsv1.1", 3)))
    tls12 = False if low == 5 or not older else None if low is None else True
    return tls13, tls12, last


def judge(lis: dict, module: str | None) -> tuple[str, str, str, str, dict]:
    """(status, algorithm, confidence, fix, the setting that decided it) for one listener."""
    engine, conf = lis["engine"], lis["cmds"]
    refuse = lambda why, at: ("unknown", "TLS groups", "high", FIX_REFUSE.format(why=why), at)
    if module:
        return "unknown", "TLS groups", "medium", FIX_OTHER.format(module=module), engine
    if conf is not None and conf["val"] != UNKNOWN and conf["val"][0] != "a":
        return refuse("ssl.openssl.ssl-conf-cmd is not a list", conf)
    if conf is not None and (conf["val"] == UNKNOWN or any(e["key"] is None or e["val"] == UNKNOWN for e in conf["val"][1])):
        return "unknown", "TLS groups", "low", FIX_UNRESOLVED, conf
    cmds = {e["key"].lower(): e for e in conf["val"][1]} if conf is not None else {}
    for name, e in cmds.items():
        if name not in COMMANDS:
            return refuse(f"OpenSSL has no configuration command {e['key']!r}", e)
    versions = _versions(cmds)
    if versions[0] == "bad":
        e = versions[1]
        return refuse(f"OpenSSL does not accept {e['val'][1]!r} for {e['key']} (the names are case-sensitive in MinProtocol "
                      "and MaxProtocol)", e)
    tls13, tls12, last = versions
    spec = cipher_list(lis)
    if spec and unknown_ciphers(spec[0].removesuffix(SUFFIX)):
        return ("unknown", "TLS groups", "medium", FIX_CIPHERS_UNKNOWN.format(value=spec[0].removesuffix(SUFFIX)), spec[1])
    group = next((e for n, e in reversed(cmds.items()) if n in GROUP_CMDS and not (
        n == "ecdhparameters" and e["val"][1].lower() in ("automatic", "+automatic"))), None)
    g = None
    for name, e in cmds.items():  # every one is applied in turn, so a bad one stops the server even if a later one wins
        if name in GROUP_CMDS and not (name == "ecdhparameters" and e["val"][1].lower() in ("automatic", "+automatic")):
            got = parse_groups(e["val"][1])
            if "rejected" in got or name == "ecdhparameters" and ":" in e["val"][1]:
                return refuse(f"OpenSSL does not know the group {got.get('rejected', e['val'][1])!r}, so it rejects the "
                              "whole list (names are separated by colons; a ? in front lets OpenSSL skip a name it does "
                              "not know)", e)
            if e is group:
                g = got
    if not tls13:
        what = f"{last['key']} {last['val'][1]!r}"
        if tls12 is False:
            return "unknown", "TLS groups", "high", FIX_NO_VERSION.format(what=what), last
        return "broken", "TLS groups", "high", FIX_MAX.format(what=what), last
    if g is None:
        curve = lis["curve"]
        fix = (FIX_EC_CURVE if curve else "") + FIX_DEFAULT
        return "unknown", "lighttpd default TLS groups", "medium", fix, curve or engine
    return (*_rate(g, tls12, spec), group)


def _rate(g: dict, tls12: bool | None, spec: tuple | None) -> tuple[str, str, str, str]:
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
    if tls12 is False:
        return "resistant", pq[0], "high", FIX_OK
    if spec is None:
        return "resistant", pq[0], "medium", FIX_TLS12.format(when=WHEN_74, how=HOW_OLD)
    how = [] if dhe_excluded(spec[0]) else [HOW_DHE]
    how += [HOW_KRSA] if "kRSA" in ciphers.evaluate(spec[0])["kinds"] else []
    if not how:
        return "resistant", pq[0], "high", FIX_OK
    return "resistant", pq[0], "medium", FIX_TLS12.format(when=WHEN_SET if tls12 else WHEN_76, how=" or ".join(how)).replace(
        "so, a", "so a")


def cipher_list(lis: dict) -> tuple[str, dict] | None:
    """(the TLS 1.2 cipher list set, the setting), or None for lighttpd's default. CipherString is applied after
    ssl.cipher-list; an empty one means HIGH."""
    conf = lis["cmds"]
    for e in conf["val"][1] if conf is not None and conf["val"][0] == "a" else []:
        if (e["key"] or "").lower() == "cipherstring" and e["val"][0] == "s":
            return (e["val"][1] if e["val"][1].strip() else "HIGH") + SUFFIX, e
    old = lis["ciphers"]
    return (old["val"][1], old) if old is not None and old["val"][0] == "s" and old["val"][1].strip() else None


def kind(path: Path, text: str) -> str | None:
    if path.suffix != ".conf":
        return None
    if MAIN_NAME.match(path.name):
        return "main"
    return "part" if HINT.search(text) else None


def _module(r: Reader) -> str | None:
    """The TLS module in server.modules when it is not mod_openssl (which lighttpd adds itself when there is none)."""
    got = r.top.values.get("server.modules")
    names = [e["val"][1] for e in got["val"][1] if e["val"][0] == "s"] if got and got["val"][0] == "a" else []
    return None if "mod_openssl" in names else next((m for m in names if m in OTHER_TLS), None)


def _evaluate(main: Path, root: Path, alone: bool = False) -> tuple[Reader, list[dict], Refused | None]:
    r = Reader(main, root, alone)
    try:
        r.read(main)
        return r, listeners(r), None
    except Refused as e:
        return r, [], e


def _root_for(path: Path, root: Path) -> tuple[Path | None, bool]:
    """(the lighttpd.conf up to two folders above that reads this file, whether one is there that surely does not)."""
    nearby = False
    for d in (path.parent, path.parent.parent, path.parent.parent.parent):
        try:
            mains = sorted(f for f in d.iterdir() if MAIN_NAME.match(f.name) and f.is_file() and f != path)
        except OSError:
            continue
        for main in mains:
            if _within(main, root):
                r, _, refused = _evaluate(main, root)
                if path.resolve() in r.visited:
                    return main, True
                nearby = nearby or r.complete and refused is None
    return None, nearby


def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> tuple[list[Finding], list[tuple]]:
    """Findings for this file, and the TLS 1.2 cipher lists it sets: [(value, line, whether TLS 1.2 is surely on)]."""
    rel = rel_path(root, path)
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}
    main: Path | None = path
    if kind(path, text) != "main":
        main, nearby = _root_for(path, root)
        if main is None and nearby:
            return [], []  # a lighttpd.conf is near it but does not read it
    r, found, refused = _evaluate(main or path, root, main is None)
    here = path.resolve()
    out: list[Finding] = []
    specs: dict[int, tuple] = {}
    seen: set[tuple] = set()

    def add(rule, alg, primitive, status, conf, fix, at):
        if at["path"].resolve() != here or (rule, at["line"], fix) in seen:
            return
        seen.add((rule, at["line"], fix))
        out.append(Finding(rule_id=rule, algorithm=alg, primitive=primitive, quantum_status=status, params=None,
                           line=at["line"], confidence=conf, fix_hint=fix,
                           snippet=lines[at["line"] - 1].strip() if snippets else None, **base))

    note = ("" if main else NOTE_NO_ROOT) + ("" if r.complete else NOTE_INCLUDE)
    odd = NOTE_DROPPED.format(line=r.dropped[1], name=r.dropped[0].name) if r.dropped else ""
    odd += NOTE_NEWER.format(line=r.newer[1], name=r.newer[0].name) if r.newer else ""
    if refused is not None:
        conf = "low" if note else "high"
        add("qr.cfg.lighttpd-kex", "TLS groups", "key-agree", "unknown", conf,
            "lighttpd server: " + FIX_REFUSE.format(why=refused.why) + odd + note, {"path": refused.path, "line": refused.line})
        return out, []
    module = _module(r)
    for lis in found:
        status, alg, conf, fix, at = judge(lis, module)
        if note and (at is lis["engine"] or not r.complete):
            conf = "low"
        elif odd and conf == "high":
            conf = "medium"
        add("qr.cfg.lighttpd-kex", alg, "key-agree", status, conf, "lighttpd server: " + fix + odd + note, at)
        if fix.startswith((FIX_REFUSE.split("{")[0], FIX_EMPTY, FIX_NO_VERSION.split("{")[0], FIX_UNRESOLVED)) or module:
            continue
        cmds = {e["key"].lower(): e for e in lis["cmds"]["val"][1]} if lis["cmds"] else {}
        low = cmds.get("minprotocol")
        tls12, spec = _versions(cmds)[1], cipher_list(lis)
        if low and low["val"][1] in ("None", "SSLv3", "TLSv1", "TLSv1.1"):
            level0 = spec is not None and ciphers.evaluate(spec[0])["seclevel"] == 0
            add("qr.cfg.legacy-tls", "TLS < 1.2", "other", "broken", "high" if level0 else "medium",
                FIX_LEGACY_TLS + ("" if level0 else FIX_LEGACY_LEVEL), low)
        if spec and tls12 is not False and spec[1]["path"].resolve() == here:
            line = spec[1]["line"]
            specs[line] = (spec[0], line, tls12 is True or line in specs and specs[line][2])
    return out, list(specs.values())
