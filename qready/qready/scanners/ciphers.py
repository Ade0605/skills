"""OpenSSL cipher strings (nginx ssl_ciphers, Apache SSLCipherSuite, OpenSSL CipherString, HAProxy).

A cipher string is read the way OpenSSL reads it, token by token, for the kinds of TLS 1.2 cipher
suite that matter here. It is not expanded into suites: for each kind the reader tracks whether
some suite of that kind is still in the list.

- ``!X`` removes for good, ``-X`` removes until a later token adds back, ``+X`` only reorders.
- ``A+B`` selects the suites in both A and B.
- Only a leading ``DEFAULT`` or ``SUITEB...`` is special; elsewhere they match nothing.
- ``@SECLEVEL=n`` applies OpenSSL's security level rules (ssl_security_default_callback in
  ssl/ssl_cert.c, the same in 1.1.1 and 3.x): level 1 and up refuses anonymous, MD5-MAC and
  sub-80-bit suites (export, single DES, NULL); level 2 refuses RC4; level 3 refuses 3DES
  (112 bits) and every suite without forward secrecy, such as static RSA.

The meaning of each alias follows OpenSSL 1.1.0 and later: what it includes was read from OpenSSL
3.0.13 (``openssl ciphers -v``), its manual and the suite table in ssl/s3_lib.c (1.1.1 and 3.0).
An alias "definitely" includes a kind when every such build has a suite of that kind in it, and
"possibly" when only some builds do (3DES and RC4 suites exist only with enable-weak-ssl-ciphers;
single DES, export and LOW only before 1.1.0). A removal is trusted only when it is definitional:
``!kRSA`` removes all static RSA, ``!aNULL`` all anonymous suites, ``!MEDIUM`` all 3DES and RC4.
"""

from __future__ import annotations

import re

# The kinds tracked. ADH and AECDH are the two families of anonymous suites (no authentication).
KINDS = ("kRSA", "ADH", "AECDH", "NULL", "EXPORT", "DES", "3DES", "RC4")
_ANON = {"ADH", "AECDH"}
_WEAK = {"3DES", "RC4", "DES", "EXPORT"}  # never definite: they depend on the build

_A: dict[str, tuple[frozenset, frozenset, frozenset, frozenset]] = {}


def _alias(names, definite=(), possible=(), named=(), covers=(), weak=_WEAK):
    """definite: kinds every 1.1.0+ build includes. possible: kinds only some builds include.
    named: kinds the alias is about. covers: kinds that ``!alias`` removes entirely.
    weak: the weak ciphers (3DES, RC4, DES, export) its suites may use on builds that have them;
    they matter for ``A+B`` (RC4+RSA is RC4-SHA and RC4-MD5)."""
    for n in names.split():
        d = frozenset(definite)
        _A[n] = (d, d | frozenset(possible) | frozenset(weak), frozenset(named), frozenset(covers))


_NONE = ()
_ALL_KINDS = {"kRSA", "ADH", "AECDH"}
_alias("ALL", _ALL_KINDS, (), (), _ALL_KINDS | _WEAK)  # ALL leaves out only eNULL
_alias("COMPLEMENTOFALL eNULL NULL", {"NULL"}, (), {"NULL"}, {"NULL"}, weak=_NONE)
_alias("COMPLEMENTOFDEFAULT", {"kRSA", "ADH", "AECDH"}, (), (), _ANON, weak={"3DES", "RC4"})
_alias("HIGH", {"kRSA", "ADH", "AECDH"}, weak=_NONE)  # 1.1.0 moved 3DES out of HIGH
_alias("MEDIUM", (), {"kRSA", "ADH", "AECDH"}, {"3DES", "RC4"}, {"3DES", "RC4"}, weak={"3DES", "RC4"})
_alias("LOW", (), {"kRSA", "ADH"}, {"DES"}, {"DES"}, weak={"DES"})
_alias("EXPORT EXP", (), {"kRSA", "ADH"}, {"EXPORT"}, {"EXPORT"}, weak={"EXPORT", "RC4", "DES"})
_alias("EXPORT40 EXPORT56", (), {"kRSA", "ADH"}, {"EXPORT"}, (), weak={"EXPORT", "RC4", "DES"})  # each is a part
_alias("3DES", (), {"kRSA", "ADH", "AECDH"}, {"3DES"}, {"3DES"}, weak={"3DES"})
_alias("RC4", (), {"kRSA", "ADH", "AECDH"}, {"RC4"}, {"RC4"}, weak={"RC4", "EXPORT"})
_alias("DES", (), {"kRSA", "ADH"}, {"DES"}, {"DES"}, weak={"DES", "EXPORT"})
_alias("SEED IDEA", (), {"kRSA", "ADH"}, weak=_NONE)
_alias("RC2", (), {"kRSA"}, weak={"EXPORT"})
_alias("kRSA RSA", {"kRSA", "NULL"}, (), {"kRSA"}, {"kRSA"})
_alias("aRSA", {"kRSA", "NULL"}, (), (), {"kRSA"})
_alias("aNULL", {"ADH", "AECDH", "NULL"}, (), _ANON, _ANON)
_alias("ADH", {"ADH"}, (), {"ADH"}, {"ADH"})
_alias("AECDH", {"AECDH", "NULL"}, (), {"AECDH"}, {"AECDH"}, weak={"3DES", "RC4"})
_alias("DH kDHE kEDH", {"ADH"}, (), (), {"ADH"})  # ephemeral DH, anonymous included (manual)
_alias("ECDH kECDHE kEECDH", {"AECDH", "NULL"}, (), (), {"AECDH"}, weak={"3DES", "RC4"})
_alias("ECDHE EECDH ECDSA aECDSA PSK aPSK kPSK kRSAPSK kDHEPSK kECDHEPSK", {"NULL"}, weak={"3DES", "RC4"})
_alias("SHA384", {"NULL"}, weak=_NONE)
_alias("MD5", {"NULL"}, {"kRSA", "ADH"}, weak={"RC4", "EXPORT", "DES", "3DES"})
_alias("DHE EDH DSS aDSS")
_alias("SRP aSRP kSRP", weak={"3DES"})
_alias("CHACHA20", weak=_NONE)
_alias("AES AES128 AES256", {"kRSA", "ADH", "AECDH"}, weak=_NONE)
_alias("CBC", {"kRSA", "ADH", "AECDH"}, weak={"3DES", "DES"})
_alias("FIPS", {"kRSA", "ADH", "AECDH"}, weak={"3DES"})
_alias("AESGCM CAMELLIA CAMELLIA128 CAMELLIA256", {"kRSA", "ADH"}, weak=_NONE)
_alias("SHA256 TLSv1.2", {"kRSA", "ADH", "NULL"}, weak=_NONE)
_alias("SSLv3", {"kRSA", "ADH", "NULL"})
_alias("SHA SHA1", {"kRSA", "ADH", "AECDH", "NULL"}, (), (), {"AECDH"})  # every AECDH suite uses SHA-1
_alias("AESCCM AESCCM8 ARIA ARIA128 ARIA256 ARIAGCM", {"kRSA"}, weak=_NONE)
_alias("TLSv1.0 TLSv1", {"AECDH", "NULL"})
# A weak cipher is reported when the list names it or uses one of these aliases. Other aliases
# (kRSA, ECDHE, SHA1 ...) also take in 3DES or RC4 suites on builds that have them; that is not
# reported (README, known limits).
_WEAK_BROAD = {"ALL", "COMPLEMENTOFDEFAULT"}

# Aliases whose suites depend on the build: a command glued to one (RC4@SECLEVEL=2) may be
# skipped by OpenSSL along with the word.
_BUILD_DEPENDENT = {"RC4", "DES", "EXPORT", "EXP", "EXPORT40", "EXPORT56", "3DES", "LOW", "MEDIUM",
                    "SEED", "IDEA", "RC2"}
# DEFAULT is ALL:!COMPLEMENTOFDEFAULT:!eNULL; every anonymous, NULL, 3DES and RC4 suite is marked
# not-default in ssl/s3_lib.c (1.1.1 and 3.x), so DEFAULT removes them for good.
_DEFAULT_BANS = {"ADH", "AECDH", "NULL", "3DES", "RC4"}

# Key exchange prefixes of OpenSSL suite names. A name with none of them is static RSA.
_KX_PREFIX = re.compile(r"^(?:ECDHE|ECDH|DHE|EDH|DH|ADH|AECDH|PSK|RSA-PSK|DHE-PSK|ECDHE-PSK|SRP|EXP|EXP1024|"
                        r"GOST\w*)-")
# Ciphers that every 1.1.0+ build has in TLS 1.2 suites
_MODERN_ENC = re.compile(r"AES|CAMELLIA|ARIA|CHACHA20")


def _suite(name: str):
    """(definite, possible, named) kinds for one OpenSSL suite name, or None if it is not one."""
    if not re.fullmatch(r"[A-Z0-9]+(?:-[A-Z0-9]+)+", name):
        return None
    kinds = set()
    if name.startswith("EXP"):
        kinds.add("EXPORT")
    if name.startswith("ADH-"):
        kinds.add("ADH")
    if name.startswith("AECDH-"):
        kinds.add("AECDH")
    if re.search(r"(?:^|-)NULL-", name):
        kinds.add("NULL")
    if "DES-CBC3" in name:
        kinds.add("3DES")
    elif re.search(r"(?:^|-)DES-CBC-", name):
        kinds.add("DES")
    if re.search(r"(?:^|-)RC4-", name):
        kinds.add("RC4")
    if not _KX_PREFIX.match(name) and "NULL" not in kinds:
        kinds.add("kRSA")
    kinds = frozenset(kinds)
    modern = bool(_MODERN_ENC.search(name)) and not kinds & _WEAK
    return (kinds if modern else frozenset()), kinds, kinds


def _meaning(token: str):
    """(definite, possible, named, covers) for one token, which may join aliases with '+'."""
    found = []
    for part in token.split("+"):
        if part in _A:
            found.append(_A[part])
        else:
            suite = _suite(part)
            if suite is None:
                return frozenset(), frozenset(), frozenset(), frozenset()  # unknown: claim nothing
            found.append((*suite, frozenset()))
    definite = frozenset.intersection(*(f[0] for f in found))
    possible = frozenset.intersection(*(f[1] for f in found))
    named = frozenset(k for k in possible if any(k in f[2] for f in found))
    covers = frozenset.intersection(*(f[3] for f in found))
    if token not in _WEAK_BROAD:
        possible = possible - (_WEAK - named)
    return definite, possible, named, covers


_RANK = {"possible": 0, "possibly named": 1, "broad": 2, "named": 3}


def evaluate(spec: str) -> dict:
    """Read an OpenSSL cipher string.

    Returns {"kinds": {kind: how}, "source": {kind: token}, "seclevel": int | None}. ``how`` is "named" (the list names
    the kind), "broad" (an alias brings it in), or "possibly named" / "possible" when that holds
    only on builds that have such suites (e.g. static RSA through RC4-SHA). 3DES, RC4, DES and
    export suites depend on the build whatever ``how`` says.
    """
    state: dict[str, str] = {}
    source: dict[str, str] = {}
    banned: set[str] = set()
    seclevel = None
    spec = spec.strip()
    if spec.startswith(("SUITEB128", "SUITEB192")):
        # A leading SUITEB keyword switches to Suite B mode: only ECDHE-ECDSA with AES-GCM
        # (check_suiteb_cipher_list in ssl/ssl_ciph.c).
        return {"kinds": {}, "source": {}, "seclevel": None}
    if spec.startswith("DEFAULT"):
        # Only a leading DEFAULT is expanded (ssl_create_cipher_list in ssl/ssl_ciph.c).
        state["kRSA"], source["kRSA"] = "broad", "DEFAULT"
        banned |= _DEFAULT_BANS
        spec = spec[7:].lstrip(":")
    for word in (t for t in re.split(r"[:,\s]+", spec) if t):
        # '@' starts a command even inside a word (HIGH@SECLEVEL=3), but OpenSSL skips it when the
        # word before it matches nothing, which can depend on the build. A command ends its word:
        # the rest of the word is thrown away (ssl_cipher_process_rulestr in ssl/ssl_ciph.c).
        token, _, command = word.partition("@")
        m = re.match(r"SECLEVEL=([0-5])(?![0-9A-Za-z.=-])", command)
        if m:
            level = int(m.group(1))
            name = token.lstrip("!-+")
            if not token or (name in _A and name not in _BUILD_DEPENDENT):
                seclevel = level
            elif seclevel is not None and level < seclevel:
                seclevel = level  # unsure it applies: take the reading that reports more
        if not token:
            continue
        op = token[0] if token[0] in "!-+" else ""
        definite, possible, named, covers = _meaning(token[len(op):])
        if op == "+":
            continue
        if op in ("!", "-"):
            for k in covers:
                state.pop(k, None)
                if op == "!":
                    banned.add(k)
            continue
        for k in possible - banned:
            sure = k in definite or k in _WEAK
            how = ("named" if sure else "possibly named") if k in named else "broad" if sure else "possible"
            if k not in state or _RANK[how] > _RANK[state[k]]:
                state[k], source[k] = how, token
    if seclevel is not None:
        dropped = set()
        if seclevel >= 1:
            dropped |= {"ADH", "AECDH", "NULL", "EXPORT", "DES"}
        if seclevel >= 2:
            dropped.add("RC4")
        if seclevel >= 3:
            dropped |= {"3DES", "kRSA"}
        for k in dropped:
            state.pop(k, None)
    return {"kinds": state, "source": {k: source[k] for k in state}, "seclevel": seclevel}
