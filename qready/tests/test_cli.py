"""End to end: scan the fixtures, check every output, then check that tampering is caught."""

import json
from pathlib import Path

import pytest

from qready.cli import main

FIXTURES = Path(__file__).parent / "fixtures" / "code"


@pytest.fixture
def scanned(tmp_path):
    out = tmp_path / "out"
    key = tmp_path / "keys" / "collector.key"
    rc = main(["scan", str(FIXTURES), "--asset", "demo-radio", "--impact", "5", "--secrecy-years", "25",
               "--exposure", "external", "--as-of", "2027-01-01", "--key", str(key), "--out", str(out)])
    assert rc == 0
    return out, key


def test_outputs(scanned):
    out, _ = scanned
    assert {p.name for p in out.iterdir()} == {"findings.jsonl", "cbom.json", "plan.json", "report.pdf", "manifest.json",
                                               "manifest.sig", "collector.pub"}
    assert (out / "report.pdf").read_bytes().startswith(b"%PDF")

    findings = [json.loads(line) for line in (out / "findings.jsonl").read_text().splitlines()]
    assert len(findings) == 21
    centrals = [f["scores"]["central"] for f in findings]
    assert centrals == sorted(centrals, reverse=True)
    assert findings[0]["band"] == "Critical"
    assert all(f["file_sha384"] and len(f["file_sha384"]) == 96 for f in findings)

    bom = json.loads((out / "cbom.json").read_text())
    assert bom["bomFormat"] == "CycloneDX" and bom["specVersion"] == "1.6"
    names = {c["name"] for c in bom["components"]}
    assert {"RSA-2048", "ML-KEM-768", "X25519", "AES-256"} <= names
    mlkem = next(c for c in bom["components"] if c["name"] == "ML-KEM-768")
    assert mlkem["cryptoProperties"]["algorithmProperties"]["nistQuantumSecurityLevel"] == 3
    occurrences = sum(len(c["evidence"]["occurrences"]) for c in bom["components"])
    assert occurrences == len(findings)


def test_verify_ok_then_tamper(scanned, capsys):
    out, key = scanned
    pub = key.with_suffix(".pub")
    assert main(["verify", str(out), "--pubkey", str(pub)]) == 0

    path = out / "findings.jsonl"
    path.write_text(path.read_text().replace('"Critical"', '"Low"', 1))
    assert main(["verify", str(out), "--pubkey", str(pub)]) == 1
    assert "hash mismatch: findings.jsonl" in capsys.readouterr().out


def test_verify_rejects_untrusted_key(scanned, tmp_path):
    out, _ = scanned
    other = tmp_path / "other.key"
    assert main(["keygen", "--key", str(other)]) == 0
    assert main(["verify", str(out), "--pubkey", str(other.with_suffix(".pub"))]) == 1


def test_refuses_non_empty_output(tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    (out / "x").write_text("x")
    assert main(["scan", str(FIXTURES), "--asset", "a", "--key", str(tmp_path / "k"), "--out", str(out)]) == 2


def test_bad_profile_is_an_error(tmp_path):
    rc = main(["scan", str(FIXTURES), "--asset", "a", "--impact", "9", "--key", str(tmp_path / "k"),
               "--out", str(tmp_path / "o")])
    assert rc == 2
