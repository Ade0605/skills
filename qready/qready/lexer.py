"""Build a "code view" of a source file: the same text, the same length and the same line
breaks, with the parts that are not live code replaced by spaces.

Why: pattern rules should only fire on code that runs. Text in comments, docstrings and
import lines names algorithms without using them, and was the main source of false
positives in early scans.

- Comments are blanked in every language.
- Python string literals are blanked too (no Python rule needs string content; private
  keys in strings are caught by the raw-text rules).
- In C-family languages a string that looks like an identifier (letters, digits and
  . / + - _ only) is kept, because rules read algorithm names from such strings, for
  example Signature.getInstance("SHA256withECDSA"). Any other string (prose, messages,
  code in a string) is blanked.
- Import statements are blanked for Python, Java/Kotlin/Scala and C#. Go imports are kept:
  the Go MD5 and SHA-1 rules match the import path itself.
"""

from __future__ import annotations

import re

PYTHON = "python"
CLIKE = "clike"  # C, C++, Java, Kotlin, Scala, Go, C#
JSLIKE = "js"  # adds template literals and regex-free handling of `...`

LANG_BY_SUFFIX = {
    ".py": PYTHON,
    **{s: CLIKE for s in (".c", ".h", ".cc", ".cpp", ".cxx", ".hpp", ".hh", ".java", ".kt", ".scala", ".go", ".cs")},
    **{s: JSLIKE for s in (".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx")},
}

_PY_IMPORT = re.compile(r"^[ \t]*(?:from[ \t]+[\w.]+[ \t]+)?import[ \t]+(?:\([^)]*\)|[^\n]*)", re.M)
_JAVA_IMPORT = re.compile(r"^[ \t]*import[ \t]+[\w.*]+[ \t]*;?", re.M)
_CS_USING = re.compile(r"^[ \t]*using[ \t]+[\w.]+[ \t]*;", re.M)
_KEEP_STRING = re.compile(r"[\w./+\-]{0,64}")
_IMPORT_BLANKERS = {
    ".py": (_PY_IMPORT,),
    ".java": (_JAVA_IMPORT,), ".kt": (_JAVA_IMPORT,), ".scala": (_JAVA_IMPORT,),
    ".cs": (_CS_USING,),
}


def _blank(chars: list[str], start: int, end: int) -> None:
    for i in range(start, end):
        if chars[i] != "\n":
            chars[i] = " "


def _python(text: str) -> list[str]:
    chars = list(text)
    i, n = 0, len(text)
    while i < n:
        c = text[i]
        if c == "#":
            j = text.find("\n", i)
            j = n if j == -1 else j
            _blank(chars, i, j)
            i = j
        elif c in "'\"":
            quote = text[i:i + 3] if text[i:i + 3] in ("'''", '"""') else c
            j = i + len(quote)
            while j < n:
                if text[j] == "\\":
                    j += 2
                    continue
                if text.startswith(quote, j):
                    j += len(quote)
                    break
                if len(quote) == 1 and text[j] == "\n":  # unterminated single-line string
                    break
                j += 1
            # Keep the quote characters so the code still reads as code; blank the contents.
            _blank(chars, i + len(quote), max(i + len(quote), min(j, n) - len(quote)))
            i = j
        else:
            i += 1
    return chars


def _clike(text: str, backtick: bool) -> list[str]:
    chars = list(text)
    i, n = 0, len(text)
    quotes = "'\"`" if backtick else "'\""
    while i < n:
        c = text[i]
        if text.startswith("//", i):
            j = text.find("\n", i)
            j = n if j == -1 else j
            _blank(chars, i, j)
            i = j
        elif text.startswith("/*", i):
            j = text.find("*/", i + 2)
            j = n if j == -1 else j + 2
            _blank(chars, i, j)
            i = j
        elif c in quotes:
            # Skip over the string so comment markers inside it ("http://...") are ignored.
            j = i + 1
            while j < n and text[j] != c:
                if text[j] == "\\":
                    j += 1
                elif text[j] == "\n" and c != "`":
                    break
                j += 1
            if not _KEEP_STRING.fullmatch(text[i + 1:j]):
                _blank(chars, i + 1, j)
            i = j + 1
        else:
            i += 1
    return chars


def code_view(text: str, suffix: str) -> str:
    """Return text with non-code blanked. Unknown languages are returned unchanged."""
    suffix = suffix.lower()
    lang = LANG_BY_SUFFIX.get(suffix)
    if lang is None:
        return text
    chars = _python(text) if lang == PYTHON else _clike(text, backtick=(lang == JSLIKE or suffix == ".go"))
    view = "".join(chars)
    for rx in _IMPORT_BLANKERS.get(suffix, ()):
        chars = list(view)
        for m in rx.finditer(view):
            _blank(chars, m.start(), m.end())
        view = "".join(chars)
    assert len(view) == len(text)
    return view
