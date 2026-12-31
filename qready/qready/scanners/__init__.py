"""Scanner modules. Each returns canonical Finding records."""

from __future__ import annotations

import hashlib
import os
from pathlib import Path

# Never product code: version control, caches, virtual environments.
TOOL_DIRS = {".git", ".hg", ".svn", "__pycache__", ".venv", "venv", ".tox", ".mypy_cache", ".pytest_cache"}
# Third-party code: the dependency scanner covers it through the lockfiles.
THIRD_PARTY_DIRS = {"node_modules", "vendor", "third_party"}
# Build output. Skipped only when the source or build file it was made from sits beside it, so a
# shipped package whose code lives only in dist/ (an npm package, a delivered build) is still read.
BUILD_DIRS = {"dist", "build", "target"}
BUILD_SOURCES = {"src", "lib", "source", "pom.xml", "build.gradle", "build.gradle.kts", "setup.py",
                 "pyproject.toml", "CMakeLists.txt", "Makefile", "tsconfig.json"}
SKIP_DIRS = TOOL_DIRS | THIRD_PARTY_DIRS  # kept for callers that only need the fixed names
MAX_FILE_BYTES = 2 * 1024 * 1024
# Folders that hold tests or test data, by common convention (regress/ is OpenSSH's, testdata/ Go's).
TEST_DIRS = ("/test/", "/tests/", "/testing/", "/__tests__/", "/regress/", "/testdata/", "/test-data/",
             "/fixtures/", "/t/")
TEST_NAMES = ("_test.", "test_", ".test.", ".spec.")
TEST_SUFFIXES = (".t",)  # Perl and cram test scripts
TEST_MARKERS = TEST_DIRS + TEST_NAMES  # kept for callers of the old name


def _skip_reason(folder: Path) -> str | None:
    name = folder.name
    if name in TOOL_DIRS:
        return "tool"
    if name in THIRD_PARTY_DIRS:
        return "third-party code, covered by the dependency findings"
    if name in BUILD_DIRS:
        beside = next((s for s in sorted(BUILD_SOURCES) if (folder.parent / s).exists()), None)
        if beside:
            return f"build output, made from {beside} beside it"
    return None


UNREADABLE_FILE = "not readable by the scanning user"
UNREADABLE_FOLDER = "folder not readable by the scanning user"


def _readable(path: Path) -> bool:
    return os.access(path, os.R_OK)


def _walk(root: Path):
    """Yield (path, None) for each file to scan and (path, reason) for each folder skipped and each file or
    folder the scanning user may not read: those are left out of the scan and listed, not a failed scan."""
    stack = [root]
    while stack:
        folder = stack.pop()
        try:
            entries = sorted(folder.iterdir())
        except OSError:
            yield folder, UNREADABLE_FOLDER
            continue
        subdirs = []
        for entry in entries:
            if entry.is_symlink():
                continue
            if entry.is_dir():
                reason = _skip_reason(entry)
                if reason:
                    yield entry, reason
                else:
                    subdirs.append(entry)
            elif entry.is_file():
                yield entry, None if _readable(entry) else UNREADABLE_FILE
        stack.extend(reversed(subdirs))


def iter_files(root: Path):
    """Yield files under root in a stable order, skipping tool, third-party and build folders."""
    if root.is_file():
        if _readable(root):
            yield root
        return
    files = [p for p, reason in _walk(root) if reason is None]
    yield from sorted(files)


def skipped_folders(root: Path) -> list[dict]:
    """The folders a scan of root leaves out, other than tool folders, and the files and folders it could not
    read, with the reason for each."""
    if root.is_file():
        return [] if _readable(root) else [{"path": root.name, "reason": UNREADABLE_FILE}]
    return [{"path": p.relative_to(root).as_posix() if p != root else ".", "reason": reason}
            for p, reason in _walk(root) if reason and reason != "tool"]


def sha384_hex(data: bytes) -> str:
    return hashlib.sha384(data).hexdigest()


def rel_path(root: Path, path: Path) -> str:
    if root.is_file():
        return path.name
    return path.relative_to(root).as_posix()


def looks_like_test(rel: str) -> bool:
    probe = "/" + rel.lower()
    name = probe.rsplit("/", 1)[-1]
    return (any(m in probe for m in TEST_DIRS) or any(m in name for m in TEST_NAMES)
            or name.endswith(TEST_SUFFIXES))
