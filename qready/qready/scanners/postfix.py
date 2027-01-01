"""Postfix main.cf and master.cf: the key exchange of SMTP over TLS.

main.cf is read as Postfix reads it (util/readlline.c and util/split_nameval.c, Postfix 3.11.8): a line whose first
non-blank character is "#" is a comment, a line that starts with whitespace continues the logical line before it (a
comment line in between does not end it), "name = value" with blanks trimmed around both, and a later definition
replaces an earlier one. "$name", "${name}" and "$(name)" are expanded from the same file; any other form, or a name
the file does not set, makes the value unknown.

The groups come from tls_eecdh_auto_curves and tls_ffdhe_auto_groups, which the SMTP server and client share
(src/tls/tls_dh.c): the names of both are split at commas, blanks and colons, each name OpenSSL does not know is
skipped, and if none is left Postfix uses its compiled-in default instead. When neither is set, that default applies:
"?X25519MLKEM768:DEFAULT" with Postfix 3.11 built with OpenSSL 3.5 or later, a classical list with earlier releases or
libraries. When both are set empty, Postfix leaves the groups to OpenSSL and its configuration file (tls_config_file).
OpenSSL 3.5 syntax inside a name is followed: "?" and "*" prefixes, "-" to remove a group, "/" between tuples, and the
DEFAULT keyword (OpenSSL's built-in list, which in 3.5 is X25519MLKEM768 first, then classical groups).

The hybrid groups are TLS 1.3 only, so a protocol list that leaves out TLS 1.3 makes the exchange classical. The SMTP
server uses smtpd_tls_mandatory_protocols when TLS is mandatory (smtpd_tls_security_level encrypt, or
smtpd_tls_wrappermode) and smtpd_tls_protocols otherwise (src/smtpd/smtpd.c); the client uses smtp_tls_protocols at
level "may" and smtp_tls_mandatory_protocols at the levels above it (src/smtp/smtp_tls_policy.c), and "dane" can use
either. A role without TLS gets no finding: the server unless smtpd_tls_security_level is may or encrypt (or the
obsolete smtpd_use_tls, smtpd_enforce_tls), the client when its level is none, which is the default below
compatibility_level 3.11.

A master.cf service that sets one of these parameters with -o gets its own finding, evaluated over the main.cf next
to it. Per-destination smtp_tls_policy_maps tables and the LMTP client are not read.

Every rule here was checked against Postfix 3.11.8 built with OpenSSL 3.5.10 (tests/fixtures/postfix/SOURCE.md)."""

from __future__ import annotations

import re
from pathlib import Path

from ..models import Finding
from . import looks_like_test, rel_path, sha384_hex

# OpenSSL 3.5.10's TLS groups (providers/common/capabilities.c), each name and its alias, in lower case
PQ = {"x25519mlkem768", "secp256r1mlkem768", "secp384r1mlkem1024", "mlkem512", "mlkem768", "mlkem1024"}
HYBRID_IN_DEFAULT = {"x25519mlkem768"}  # the only post-quantum group in OpenSSL 3.5's DEFAULT list
CLASSICAL = {n.lower() for n in (
    "x25519 X448 secp256r1 prime256v1 P-256 secp384r1 P-384 secp521r1 P-521 ffdhe2048 ffdhe3072 ffdhe4096 ffdhe6144 "
    "ffdhe8192 brainpoolP256r1 brainpoolP384r1 brainpoolP512r1 brainpoolP256r1tls13 brainpoolP384r1tls13 "
    "brainpoolP512r1tls13 sect163k1 K-163 sect163r1 sect163r2 B-163 sect193r1 sect193r2 sect233k1 K-233 sect233r1 "
    "B-233 sect239k1 sect283k1 K-283 sect283r1 B-283 sect409k1 K-409 sect409r1 B-409 sect571k1 K-571 sect571r1 B-571 "
    "secp160k1 secp160r1 secp160r2 secp192k1 secp192r1 prime192v1 P-192 secp224k1 secp224r1 P-224 secp256k1").split()}

PARAMS = {"tls_eecdh_auto_curves", "tls_ffdhe_auto_groups", "tls_config_file", "smtpd_tls_security_level",
          "smtpd_use_tls", "smtpd_enforce_tls", "smtpd_tls_wrappermode", "smtpd_tls_protocols",
          "smtpd_tls_mandatory_protocols", "smtp_tls_security_level", "smtp_use_tls", "smtp_enforce_tls",
          "smtp_tls_protocols", "smtp_tls_mandatory_protocols", "compatibility_level"}
MAIN_HINTS = re.compile(r"^(myhostname|mydomain|myorigin|mydestination|mynetworks|relayhost|inet_interfaces|"
                        r"inet_protocols|compatibility_level|queue_directory|alias_maps|virtual_\w+|smtpd?_\w+|tls_\w+)"
                        r"\s*=", re.M)
DAEMONS = {"smtpd", "smtp", "lmtp", "postscreen", "tlsproxy", "pickup", "cleanup", "qmgr", "local", "virtual", "pipe",
           "bounce", "trivial-rewrite", "showq", "flush", "error", "discard", "scache", "verify", "anvil", "tlsmgr",
           "proxymap", "postlogd", "dnsblog", "oqmgr", "spawn", "qmqpd"}

FIX_KEX = ("Postfix offers only classical TLS groups, so recorded mail can be decrypted once a quantum computer "
           "breaks them. Add X25519MLKEM768 first in tls_eecdh_auto_curves (Postfix 3.10 or later with OpenSSL 3.5 "
           "or later), or leave it unset to get Postfix 3.11's default, ?X25519MLKEM768:DEFAULT.")
FIX_OK = "No action: only post-quantum TLS groups are enabled."
FIX_FALLBACK = ("A post-quantum TLS group is offered, but classical groups are still allowed, so a peer without ML-KEM "
                "gets a classical exchange. For SMTP, where a failed handshake can mean plain text, keeping the "
                "fallback is usually right; remove it where every peer is known to support ML-KEM.")
FIX_FFDHE_UNSET = ("tls_ffdhe_auto_groups is not set: Postfix built with OpenSSL before 3.5 adds ffdhe2048 and "
                   "ffdhe3072, classical groups a peer without ML-KEM can use. Set it empty to allow only the groups "
                   "in tls_eecdh_auto_curves.")
FIX_DEFAULT = ("tls_eecdh_auto_curves and tls_ffdhe_auto_groups are not set, so Postfix's compiled-in default "
               "applies: Postfix 3.11 or later built with OpenSSL 3.5 or later offers X25519MLKEM768 first, with "
               "classical groups as a fallback; earlier releases or libraries offer classical groups only. Check "
               "with `postconf -d tls_eecdh_auto_curves` on the host.")
FIX_OPENSSL = ("tls_eecdh_auto_curves and tls_ffdhe_auto_groups are both empty, so OpenSSL chooses the groups, "
               "from {where}. OpenSSL 3.5 or later offers X25519MLKEM768 by default; earlier versions offer classical "
               "groups only.")
FIX_LIB_DEFAULT = ("The groups are OpenSSL's DEFAULT list: X25519MLKEM768 first with classical groups as a fallback "
                   "in OpenSSL 3.5 or later, classical groups only before 3.5.")
FIX_DEFAULT_MINUS = ("X25519MLKEM768, the only post-quantum group in OpenSSL 3.5's DEFAULT list, is removed, so only "
                     "classical groups are left.")
FIX_UNKNOWN_NAMES = ("None of these group names is one OpenSSL 3.5 knows, and Postfix replaces a list with no usable "
                     "group by its compiled-in default. " + FIX_DEFAULT.split(", so ", 1)[1][0].upper()
                     + FIX_DEFAULT.split(", so ", 1)[1][1:])
FIX_EECDH_EMPTY = ("tls_eecdh_auto_curves is empty and tls_ffdhe_auto_groups is not set: built with OpenSSL 3.5 or "
                   "later, both are then empty and OpenSSL chooses the groups; with an earlier library only the "
                   "classical ffdhe2048 and ffdhe3072 are left.")
FIX_UNRESOLVED = "The group setting refers to a value this file does not define, so the groups cannot be read."
FIX_TLS12 = ("TLS 1.3 is left out ({param} = {value}), and the post-quantum groups are defined for TLS 1.3 only, so "
             "every session uses a classical key exchange. Allow TLS 1.3.")


def logical_lines(text: str) -> list[tuple[int, str]]:
    """Postfix's readllines(): (first physical line, text) of each logical line."""
    out: list[tuple[int, str]] = []
    cur: list[str] | None = None
    start = 0
    for n, line in enumerate(text.split("\n"), 1):
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if line[0] in " \t\r\v\f":
            if cur is not None:  # a continuation with nothing before it is dropped, as Postfix drops it
                cur.append(line)
            continue
        if cur is not None:
            out.append((start, "".join(cur)))
        cur, start = [line], n
    if cur is not None:
        out.append((start, "".join(cur)))
    return out


def split_nameval(text: str) -> tuple[str, str] | None:
    """Postfix's split_nameval(): the name runs to a blank or "=", blanks are trimmed around the value."""
    m = re.match(r"\s*([^\s=]+)\s*=(.*)$", text, re.S)
    return (m.group(1), m.group(2).strip()) if m else None


def read_main(text: str) -> dict[str, tuple[str, int]]:
    params: dict[str, tuple[str, int]] = {}
    for line, logical in logical_lines(text):
        nv = split_nameval(logical)
        if nv:
            params[nv[0]] = (nv[1], line)
    return params


def expand(value: str, params: dict[str, tuple[str, int]], depth: int = 0) -> str | None:
    """$name, ${name} and $(name) from params; None for anything else or a name not set."""
    if "$" not in value:
        return value
    if depth > 10:
        return None
    out, i = [], 0
    for m in re.finditer(r"\$(?:\{([A-Za-z0-9_]+)\}|\(([A-Za-z0-9_]+)\)|([A-Za-z0-9_]+))|\$", value):
        name = m.group(1) or m.group(2) or m.group(3)
        if not name or name not in params:
            return None
        sub = expand(params[name][0], params, depth + 1)
        if sub is None:
            return None
        out.append(value[i:m.start()] + sub)
        i = m.end()
    return "".join(out) + value[i:]


def _tokens(value: str) -> list[str]:
    return [t for t in re.split(r"[,\s:]+", value) if t]


NAMES = {"sslv2": 0.2, "sslv3": 0.3, "tlsv1": 1.0, "tlsv1.1": 1.1, "tlsv1.2": 1.2, "tlsv1.3": 1.3}


def _version(tok: str) -> float | None:
    """A bound after >= or <=: a protocol name or a hexadecimal version (parse_tls_version)."""
    t = tok.lower()
    if t in NAMES:
        return NAMES[t]
    hexa = re.fullmatch(r"(?:0x)?0*([0-9a-f]{3,4})", t)
    if hexa:
        n = int(hexa.group(1), 16)
        return {0x300: 0.3, 0x301: 1.0, 0x302: 1.1, 0x303: 1.2, 0x304: 1.3}.get(n, 9 if n > 0x304 else None)
    return None


def excludes_tls13(value: str) -> bool | None:
    """Postfix's tls_proto_mask_lims(): True when TLS 1.3 is left out, None for a list Postfix would refuse."""
    toks = _tokens(value)
    include, exclude, ceiling = set(), set(), None
    i = 0
    while i < len(toks):
        t = toks[i]
        if t.startswith((">=", "<=")):
            v = t[2:] or (toks[i + 1] if i + 1 < len(toks) else "")
            if not t[2:]:
                i += 1
            ver = _version(v)
            if ver is None:
                return None
            if t.startswith("<="):
                ceiling = ver
        elif t.startswith("!"):  # names only: the exclusion syntax takes no hexadecimal versions
            if t[1:].lower() not in NAMES:
                return None
            exclude.add(NAMES[t[1:].lower()])
        else:
            if t.lower() not in NAMES:
                return None
            include.add(NAMES[t.lower()])
        i += 1
    return (ceiling is not None and ceiling < 1.3) or 1.3 in exclude or bool(include and 1.3 not in include)


def judge_groups(eecdh: str | None, ffdhe: str | None) -> tuple[str, str, str, str]:
    """(status, algorithm, confidence, fix) for tls_eecdh_auto_curves and tls_ffdhe_auto_groups (None: not set)."""
    if eecdh == "" and ffdhe == "":
        return "unknown", "OpenSSL default TLS groups", "medium", ""  # the caller names the configuration file
    if eecdh is None:
        return "unknown", "Postfix default TLS groups", "medium", FIX_DEFAULT
    if eecdh == "" and ffdhe is None:
        return "unknown", "TLS groups", "medium", FIX_EECDH_EMPTY
    pq: list[str] = []
    classical: list[str] = []
    removed: set[str] = set()
    default = unknown = False
    for tok in _tokens(eecdh or "") + _tokens(ffdhe or ""):
        for item in tok.split("/"):
            name = item.lstrip("?*")
            minus = name.startswith("-")
            name = name.lstrip("-?*")
            low = name.lower()
            if minus:
                removed.add(low)
            elif low == "default":
                default = True
            elif low in PQ:
                pq.append(name)
            elif low in CLASSICAL:
                classical.append(name)
            elif name:
                unknown = True
    pq = [g for g in pq if g.lower() not in removed]
    classical = [g for g in classical if g.lower() not in removed]
    default_pq = default and not HYBRID_IN_DEFAULT <= removed
    if not (pq or classical or default):
        return "unknown", "Postfix default TLS groups", "medium", FIX_UNKNOWN_NAMES
    conf = "medium" if unknown else "high"
    if pq:
        if classical or default:
            return "resistant", pq[0], "medium", FIX_FALLBACK
        if ffdhe is None:
            return "resistant", pq[0], "medium", FIX_FFDHE_UNSET
        return "resistant", pq[0], conf, FIX_OK
    if default_pq:
        return "unknown", "OpenSSL DEFAULT TLS groups", "medium", FIX_LIB_DEFAULT
    if default:
        return "broken", classical[0] if classical else "OpenSSL DEFAULT TLS groups", "medium", FIX_DEFAULT_MINUS
    return "broken", classical[0], conf, FIX_KEX


def _bool(v: str | None) -> bool:
    return (v or "").strip().lower() == "yes"


def _compat(v: str | None) -> tuple[int, int, int]:
    """compatibility_level as (major, minor, patch); 0 when not set or not a number."""
    m = re.fullmatch(r"(\d+)(?:\.(\d+))?(?:\.(\d+))?", (v or "0").strip())
    return tuple(int(x or 0) for x in m.groups()) if m else (0, 0, 0)


def roles(params: dict[str, tuple[str, int]]) -> list[dict]:
    """The SMTP server and client as these settings configure them: each with its TLS state and protocol setting."""
    def get(name):
        v = params.get(name)
        return (expand(v[0], params), v[1]) if v else (None, None)

    out = []
    level, _ = get("smtpd_tls_security_level")
    wrapper = _bool(get("smtpd_tls_wrappermode")[0])
    use, enforce = _bool(get("smtpd_use_tls")[0]), _bool(get("smtpd_enforce_tls")[0])
    if not wrapper and level:
        lv = level.strip().lower()
        use, enforce = lv in ("may", "encrypt", "secure", "verify", "fingerprint"), lv in ("encrypt", "secure", "verify",
                                                                                        "fingerprint")
    enforce = enforce or wrapper
    use = use or enforce
    if use:
        out.append({"role": "server", "protocols": ["smtpd_tls_mandatory_protocols" if enforce else "smtpd_tls_protocols"]})
    level, _ = get("smtp_tls_security_level")
    if level is None or level.strip() == "":
        if _bool(get("smtp_enforce_tls")[0]):
            level = "encrypt"
        elif _bool(get("smtp_use_tls")[0]):
            level = "may"
        else:
            level = "may" if _compat(get("compatibility_level")[0]) >= (3, 11, 0) else "none"
    lv = level.strip().lower()
    if lv not in ("none", ""):
        out.append({"role": "client", "protocols": {"may": ["smtp_tls_protocols"],
                                                    "dane": ["smtp_tls_protocols", "smtp_tls_mandatory_protocols"]}.get(
            lv, ["smtp_tls_mandatory_protocols"])})
    return out


def judge(params: dict[str, tuple[str, int]], role: dict, first: int) -> tuple[str, str, str, str, int]:
    """(status, algorithm, confidence, fix, line) for one role."""
    for name in role["protocols"]:
        if name in params:
            value = expand(params[name][0], params)
            cap = excludes_tls13(value) if value is not None else None
            if cap:
                status, alg, conf, fix, _ = _groups(params, first)
                alg = alg if status == "broken" else "TLS 1.2 key exchange"
                return ("broken", alg, "high" if len(role["protocols"]) == 1 else "medium",
                        FIX_TLS12.format(param=name, value=params[name][0]), params[name][1])
    return _groups(params, first)


def _groups(params: dict[str, tuple[str, int]], first: int) -> tuple[str, str, str, str, int]:
    e, f = params.get("tls_eecdh_auto_curves"), params.get("tls_ffdhe_auto_groups")
    ev = expand(e[0], params) if e else None
    fv = expand(f[0], params) if f else None
    if (e and ev is None) or (f and fv is None):
        return "unknown", "TLS groups", "low", FIX_UNRESOLVED, (e or f)[1]
    status, alg, conf, fix = judge_groups(ev, fv)
    if alg == "OpenSSL default TLS groups":
        cf = params.get("tls_config_file")
        where = (f"the OpenSSL configuration in tls_config_file ({cf[0]})" if cf and cf[0] not in ("default", "none")
                 else "its compiled-in default" if cf and cf[0] == "none"
                 else "the system-wide openssl.cnf, if it sets Groups, or else its compiled-in default")
        fix = FIX_OPENSSL.format(where=where)
    line = e[1] if e else f[1] if f else first
    return status, alg, conf, fix, line


def kind(path: Path, text: str) -> str | None:
    if path.name == "main.cf" and MAIN_HINTS.search(text):
        return "main"
    if path.name == "master.cf" and any(_service(l) for _, l in logical_lines(text)):
        return "master"
    return None


def _service(logical: str) -> dict | None:
    """A master.cf service entry: name, type and command, and its -o name=value settings (src/master/master_ent.c)."""
    fields: list[str] = []
    i, s = 0, logical
    while i < len(s):
        while i < len(s) and s[i] in " \t\r\n\v\f":
            i += 1
        if i >= len(s):
            break
        j, level = i, 0
        while j < len(s) and (level or s[j] not in " \t\r\n\v\f"):
            level += s[j] == "{"
            level -= s[j] == "}" and level > 0
            j += 1
        tok = s[i:j]
        if tok.startswith("{") and tok.endswith("}"):
            tok = tok[1:-1].strip()
        fields.append(tok)
        i = j
    if len(fields) < 8 or fields[1] not in ("inet", "unix", "unix-dgram", "fifo", "pass"):
        return None
    if fields[7] not in DAEMONS:
        return None
    opts: dict[str, str] = {}
    args = fields[8:]
    k = 0
    while k < len(args):
        a = args[k]
        val = None
        if a == "-o" and k + 1 < len(args):
            val, k = args[k + 1], k + 1
        elif a.startswith("-o") and len(a) > 2:
            val = a[2:]
        if val is not None:
            nv = split_nameval(val)
            if nv:
                opts[nv[0]] = nv[1]
        k += 1
    return {"name": fields[0], "type": fields[1], "command": fields[7], "opts": opts}


def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> list[Finding]:
    rel = rel_path(root, path)
    lines = text.split("\n")
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}
    out: list[Finding] = []

    def add(status, alg, conf, fix, line, show=True):
        snippet = lines[line - 1].strip() if snippets and show and line else None
        out.append(Finding(rule_id="qr.cfg.postfix-kex", algorithm=alg, primitive="key-agree", quantum_status=status,
                           params=None, line=line, confidence=conf, fix_hint=fix, snippet=snippet, **base))

    if kind(path, text) == "main":
        params = read_main(text)
        first = min((v[1] for v in params.values()), default=1)
        results = [(r["role"], judge(params, r, first)) for r in roles(params)]
        if len(results) == 2 and results[0][1] == results[1][1]:
            results = [("server and client", results[0][1])]
        for who, (status, alg, conf, fix, line) in results:
            add(status, alg, conf, f"Postfix SMTP {who}: {fix}", line)
        return out
    main = path.parent / "main.cf"
    try:
        main_params = read_main(main.read_text(errors="replace")) if main.is_file() else {}
    except OSError:
        main_params = {}
    for line, logical in logical_lines(text):
        svc = _service(logical)
        if not svc or svc["command"] not in ("smtpd", "smtp") or not set(svc["opts"]) & PARAMS:
            continue
        params = dict(main_params)
        for k, v in svc["opts"].items():
            params[k] = (v, line)
        want = "server" if svc["command"] == "smtpd" else "client"
        role = [r for r in roles(params) if r["role"] == want]
        levels = {"smtpd_tls_security_level", "smtpd_use_tls", "smtpd_enforce_tls", "smtpd_tls_wrappermode",
                  "smtp_tls_security_level", "smtp_use_tls", "smtp_enforce_tls"}
        if not role and (main.is_file() or set(svc["opts"]) & levels):
            continue  # TLS is off for this service
        if not role:  # without main.cf the client's TLS level is not known: rate what TLS would use
            role = [{"role": want, "protocols": ["smtpd_tls_protocols" if want == "server" else "smtp_tls_protocols"]}]
        status, alg, conf, fix, decided = judge(params, role[0], 0)  # 0: decided by a default
        where = f"master.cf service {svc['name']} ({svc['command']})"
        if not main.is_file():
            if decided != line:  # the result rests on defaults, not on this service's own settings
                conf = "low"
            fix += " No main.cf was found next to this master.cf, so Postfix's defaults were assumed for the rest."
        add(status, alg, conf, f"Postfix {where}: {fix}", line)
    return out
