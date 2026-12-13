"""Scanner modules. Each returns canonical Finding records."""

from __future__ import annotations

import hashlib
from pathlib import Path

SKIP_DIRS = {
    ".git", ".hg", ".svn", "node_modules", "vendor", "third_party", ".venv", "venv",
    "__pycache__", "dist", "build", ".tox", ".mypy_cache", ".pytest_cache", "target",
}
MAX_FILE_BYTES = 2 * 1024 * 1024
TEST_MARKERS = ("/test/", "/tests/", "/testing/", "_test.", "test_", ".test.", ".spec.")


def iter_files(root: Path):
    """Yield files under root in a stable order, skipping vendored and build folders."""
    if root.is_file():
        yield root
        return
    for path in sorted(root.rglob("*")):
        rel_parts = path.relative_to(root).parts
        if any(part in SKIP_DIRS for part in rel_parts[:-1]):
            continue
        if path.is_file() and not path.is_symlink():
            yield path


def sha384_hex(data: bytes) -> str:
    return hashlib.sha384(data).hexdigest()


def rel_path(root: Path, path: Path) -> str:
    if root.is_file():
        return path.name
    return path.relative_to(root).as_posix()


def looks_like_test(rel: str) -> bool:
    probe = "/" + rel.lower()
    name = probe.rsplit("/", 1)[-1]
    return any(m in probe for m in TEST_MARKERS[:3]) or any(m in name for m in TEST_MARKERS[3:])
