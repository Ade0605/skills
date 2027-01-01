"""DNSSEC keys, DS records and signatures (scanners/dnssec.py). The fixtures, and what BIND, ldns and dnspython
report for them, are described in tests/fixtures/dnssec/SOURCE.md and reference.json."""

from __future__ import annotations

import json
import shutil
import warnings
from datetime import datetime, timezone
from pathlib import Path

from qready import cbom, key_inventory, plan
from qready.scanners import dnssec, keyid, pki

FIX = Path(__file__).parent / "fixtures" / "dnssec"
REF = json.loads((FIX / "reference.json").read_text())
warnings.filterwarnings("ignore", message="DSA is deprecated")  # cryptography's warning on building a DSA key


def test_keys_match_dnspython_bind_and_ldns():
    assert len(REF) == 14
    for name, rows in REF.items():
        keys = dnssec.read((FIX / name).read_text())["keys"]
        got = [{"flags": k["flags"], "algorithm": k["alg"], "key_tag": k["tag"], "key_id": keyid.of(k["key"])} for k in keys]
        assert got == rows, name
        if name.startswith(("bind/", "ldns/")):  # BIND and ldns put the key tag in the file name
            assert int(name.split("+")[2][:5]) == rows[0]["key_tag"]


def test_root_trust_anchors():
    found = pki.scan(FIX / "root")
    keys = [f for f in found if f.rule_id == "qr.dnssec.dnskey"]
    assert [f.snippet for f in keys] == [
        f"DNSKEY for .: key-signing key (SEP) (flags 257), algorithm 8 RSASHA256, key tag {t}" for t in (20326, 38696)]
    assert {(f.algorithm, f.params, f.primitive, f.quantum_status, f.line) for f in keys} == {
        ("RSA", "2048", "signature", "broken", 1), ("RSA", "2048", "signature", "broken", 2)}
    ds = [f for f in found if f.rule_id == "qr.dnssec.ds"]
    assert [f.snippet for f in ds] == [f"DS for .: key tag {t}, algorithm 8 RSASHA256, SHA-256 digest; key found in "
                                       "this scan (root.key)" for t in (20326, 38696)]
    assert [f.key_id for f in ds] == [f.key_id for f in keys] == [r["key_id"] for r in REF["root/root.key"]]


def test_signed_zone_links_signatures_and_ds_to_keys(tmp_path):
    shutil.copytree(FIX / "bind", tmp_path / "zone")
    found = pki.scan(tmp_path / "zone")
    by = lambda rule, path: [f for f in found if f.rule_id == rule and f.path == path]
    sigs = by("qr.dnssec.rrsig", "albion.example.zone.signed")
    zsk, ksk = REF["bind/Kalbion.example.+013+17892.key"][0], REF["bind/Kalbion.example.+013+37290.key"][0]
    assert [(f.snippet.split(";")[0], f.key_id, f.algorithm, f.params) for f in sigs] == [
        ("8 RRSIGs by albion.example. key tag 17892, algorithm 13 ECDSAP256SHA256, expiring 2027-01-30T00:00:00Z",
         zsk["key_id"], "ECDSA", "secp256r1"),
        ("1 RRSIG by albion.example. key tag 37290, algorithm 13 ECDSAP256SHA256, expiring 2027-01-30T00:00:00Z",
         ksk["key_id"], "ECDSA", "secp256r1")]
    assert sigs[1].snippet.endswith("key found in this scan (Kalbion.example.+013+37290.key)")
    zone_keys = by("qr.dnssec.dnskey", "albion.example.zone.signed")
    assert sorted(f.snippet for f in zone_keys) == [
        "DNSKEY for albion.example.: key-signing key (SEP) (flags 257), algorithm 13 ECDSAP256SHA256, key tag 37290",
        "DNSKEY for albion.example.: zone-signing key (flags 256), algorithm 13 ECDSAP256SHA256, key tag 17892"]
    ds = by("qr.dnssec.ds", "dsset-albion.example.")
    assert [(f.snippet.split(";")[0], f.key_id) for f in ds] == [
        ("DS for albion.example.: key tag 37290, algorithm 13 ECDSAP256SHA256, SHA-256 digest", ksk["key_id"])]
    # SHA-1 DS and RSASHA1 keys are also flagged as weak digests; a SHA-384 DS is not
    weak = sorted((f.path, f.algorithm) for f in found if f.rule_id == "qr.dnssec.weak-digest")
    assert {(f.primitive, f.quantum_status) for f in found if f.rule_id == "qr.dnssec.weak-digest"} == {("hash", "broken")}
    assert weak == [("Kalbion.example.+005+64110.key", "SHA-1"), ("Kalbion.example.+007+04818.key", "SHA-1"),
                    ("sha1.ds", "SHA-1")]
    assert by("qr.dnssec.ds", "sha384.ds")[0].snippet.startswith(
        "DS for albion.example.: key tag 15709, algorithm 14 ECDSAP384SHA384, SHA-384 digest")
    assert {plan.workstream(f) for f in found if f.rule_id.startswith("qr.dnssec.") and f.rule_id != "qr.dnssec.weak-digest"} \
        == {"trust-anchor"}
    inv = key_inventory.build([({"id": "a", "asset": "A"}, found)])
    row = next(k for k in inv["keys"] if k["key_id"] == ksk["key_id"])
    assert sorted(row["formats"]) == ["DNSSEC DS record", "DNSSEC key", "DNSSEC signatures"]
    assert any(c.get("cryptoProperties", {}).get("relatedCryptoMaterialProperties", {}).get("format") ==
               "DNSKEY / DNSSEC DS record / DNSSEC RRSIG" for c in cbom.build(found, "A")["components"])


def test_old_algorithms_from_ldns():
    found = {f.path: f for f in pki.scan(FIX / "ldns") if f.rule_id == "qr.dnssec.dnskey"}
    assert {p: (f.algorithm, f.params) for p, f in found.items()} == {
        "Kalbion.example.+001+34128.key": ("RSA", "1024"), "Kalbion.example.+003+56778.key": ("DSA", "1024"),
        "Kalbion.example.+006+52727.key": ("DSA", "1024")}
    weak = {f.path for f in pki.scan(FIX / "ldns") if f.rule_id == "qr.dnssec.weak-digest"}
    assert weak == set(found)  # RSAMD5 signs with MD5, DSA with SHA-1


def test_private_key_file_reads_only_the_algorithm_line(tmp_path):
    shutil.copy(FIX / "bind" / "Kalbion.example.+015+28406.key", tmp_path)
    # a stub: the header lines of a BIND .private file, with no key material
    (tmp_path / "Kalbion.example.+015+28406.private").write_text(
        "Private-key-format: v1.3\nAlgorithm: 15 (ED25519)\nPrivateKey: (not in this repository)\n")
    (tmp_path / "Kother.example.+013+00001.private").write_text("Private-key-format: v1.3\nAlgorithm: 13 (ECDSAP256SHA256)\n")
    (tmp_path / "notes.private").write_text("nothing here\n")
    (tmp_path / "other.private").write_text("Algorithm: 8 (RSASHA256)\n")  # not a BIND key file: no header line
    # a key file whose key cannot be decoded (a GOST key) next to its private file; and a key file misnamed
    (tmp_path / "Kgost.example.+012+28021.key").write_text("gost.example. IN DNSKEY 256 3 12 " + "QUFB" * 22 + "\n")
    (tmp_path / "Kgost.example.+012+28021.private").write_text("Private-key-format: v1.2\nAlgorithm: 12 (ECC-GOST)\n")
    shutil.copy(FIX / "bind" / "Kalbion.example.+013+17892.key", tmp_path / "Kalbion.example.+013+11111.key")
    found = [f for f in pki.scan(tmp_path) if f.rule_id == "qr.dnssec.private-key"]
    assert [(f.path, f.algorithm, f.key_id, f.snippet) for f in found] == [
        ("Kalbion.example.+015+28406.private", "Ed25519", REF["bind/Kalbion.example.+015+28406.key"][0]["key_id"],
         "BIND DNSSEC private key for albion.example.: algorithm 15 ED25519, key tag 28406; only the Algorithm line is read"),
        ("Kgost.example.+012+28021.private", "ECC-GOST", None,
         "BIND DNSSEC private key for gost.example.: algorithm 12 ECC-GOST (IANA: signing MUST NOT), key tag 28021; only the Algorithm line is read"),
        ("Kother.example.+013+00001.private", "ECDSAP256SHA256", None,
         "BIND DNSSEC private key for other.example.: algorithm 13 ECDSAP256SHA256, key tag 1; only the Algorithm line is read")]
    assert all("not in this repository" not in (f.snippet or "") for f in found)
    assert next(f for f in found if "gost" in f.path).quantum_status == "broken"  # GOST R 34.10-2001 is elliptic-curve
    misnamed = next(f for f in pki.scan(tmp_path) if f.path == "Kalbion.example.+013+11111.key")
    assert misnamed.snippet.endswith("key tag 17892; the file name says key tag 11111")
    assert {plan.workstream(f) for f in found} == {"rotate-key"}
    inv = key_inventory.build([({"id": "a", "asset": "A"}, pki.scan(tmp_path))])
    assert next(k for k in inv["keys"] if k["key_id"] == found[0].key_id)["private_exposed"] is True


def test_master_file_syntax_and_expiry(tmp_path):
    key = (FIX / "bind" / "Kalbion.example.+013+17892.key").read_text().split("DNSKEY", 1)[1].strip()
    flags, proto, alg, *b64 = key.split()
    (tmp_path / "db.albion").write_text(
        "$ORIGIN albion.example.\n$TTL 300\n"
        f"keys 3600 IN CDNSKEY {flags} {proto} {alg} ( {b64[0]} ; split\n  {' '.join(b64[1:])} )\n"
        "     IN CDS 17892 13 2 ( 0123456789ABCDEF0123456789ABCDEF\n 0123456789ABCDEF0123456789ABCDEF )\n"
        "bad  IN DS 1 13 2 00FF\n"  # a SHA-256 digest of the wrong length is not read
        "old  IN RRSIG A 13 3 300 1767225600 1764547200 17892 albion.example. AAAA\n"
        "old  IN RRSIG TXT 13 3 300 20280101000000 20261201000000 17892 albion.example. AAAA\n"
        "; www IN DNSKEY 256 3 13 commented out\n")
    found = dnssec.scan_file(tmp_path / "db.albion", "db.albion", (tmp_path / "db.albion").read_bytes(), False, "x",
                             as_of=datetime(2027, 1, 1, tzinfo=timezone.utc))
    assert [(f.rule_id, f.line, f.snippet) for f in found] == [
        ("qr.dnssec.dnskey", 3, "CDNSKEY for keys.albion.example.: zone-signing key (flags 256), algorithm 13 ECDSAP256SHA256, key tag 17892"),
        ("qr.dnssec.ds", 5, "CDS for keys.albion.example.: key tag 17892, algorithm 13 ECDSAP256SHA256, SHA-256 digest"),
        ("qr.dnssec.rrsig", 8, "2 RRSIGs by albion.example. key tag 17892, algorithm 13 ECDSAP256SHA256, expiring from "
                               "2026-01-01T00:00:00Z to 2028-01-01T00:00:00Z; some already expired on 2027-01-01")]
    assert found[0].key_id == REF["bind/Kalbion.example.+013+17892.key"][0]["key_id"]


def test_unrelated_files_are_left_alone(tmp_path):
    (tmp_path / "server.key").write_text("-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----\n")
    (tmp_path / "data.db").write_bytes(b"SQLite format 3\x00\xff\xfe")
    (tmp_path / "hosts.zone").write_text("www IN A 192.0.2.1\n")
    assert not [f for f in pki.scan(tmp_path) if f.rule_id.startswith("qr.dnssec.")]
    assert dnssec.key_tag(256, 1, b"\x01\x02\x03\x04") == 0x0203  # RFC 4034 B.1: algorithm 1 uses the modulus
    assert dnssec.public_key(13, b"\x00" * 10) is None and dnssec.public_key(8, b"\x01\x03") is None
    assert dnssec.public_key(3, b"\x00" + bytes(100)) is None  # DSA, T=0: shorter than Q, P, G and Y
    assert dnssec.public_key(15, bytes(31)) is None  # Ed25519 keys are 32 bytes: cryptography refuses it
    assert dnssec.public_key(200, bytes(32)) is None
    assert dnssec._time("2027-01-01") is None and dnssec._time("1767225600").year == 2026


def test_ml_dsa_44_zone_signed_with_dnspython():
    found = pki.scan(FIX / "mldsa")
    key = next(f for f in found if f.rule_id == "qr.dnssec.dnskey")
    ref = REF["mldsa/pq.albion.example.zone.signed"][0]
    assert (key.algorithm, key.params, key.quantum_status, key.key_id) == ("ML-DSA", "44", "resistant", ref["key_id"])
    assert key.snippet == ("DNSKEY for pq.albion.example.: key-signing key (SEP) (flags 257), algorithm 18 MLDSA44 "
                           "(draft-westerbaan-dnssec-mldsa-03, an Internet-Draft), key tag 25634")
    assert key.fix_hint == dnssec.FIX_PQ
    sig = next(f for f in found if f.rule_id == "qr.dnssec.rrsig")
    assert (sig.quantum_status, sig.key_id) == ("resistant", ref["key_id"])
    assert sig.snippet.startswith("6 RRSIGs by pq.albion.example. key tag 25634, algorithm 18 MLDSA44")
    assert not [f for f in found if f.rule_id == "qr.dnssec.weak-digest"]


def test_origin_relative_names_quotes_and_flags(tmp_path):
    key = (FIX / "bind" / "Kalbion.example.+013+17892.key").read_text().split("DNSKEY", 1)[1].split()[3:]
    (tmp_path / "albion.zone").write_text(
        '$ORIGIN albion.example.\n'
        '@ 300 IN TXT "v=spf1 -all; (not a comment \\" ( ; " ; a quoted ; and ( are text, \\" too\n'
        f'@ IN DNSKEY 385 3 13 {" ".join(key)}\n'  # 256 zone key + 128 revoked + 1 SEP
        f'www DNSKEY 256 3 13 {" ".join(key)}\n'  # no TTL and no class
        '$ORIGIN sub.albion.example.\n'
        'deep IN DS 17892 13 2 ' + "AB" * 32 + '\n'
        'deep IN RRSIG A 13 4 300 20270101000000 20261201000000 17892 @ AAAA\n')
    found = dnssec.scan_file(tmp_path / "albion.zone", "albion.zone", (tmp_path / "albion.zone").read_bytes(), False, "x",
                             as_of=datetime(2027, 6, 1, tzinfo=timezone.utc))
    assert [(f.rule_id, f.line, f.snippet) for f in found] == [
        ("qr.dnssec.dnskey", 3, "DNSKEY for albion.example.: key-signing key (SEP), revoked (flags 385), algorithm 13 "
                                "ECDSAP256SHA256, key tag 18021"),  # dnspython's key_id
        ("qr.dnssec.dnskey", 4, "DNSKEY for www.albion.example.: zone-signing key (flags 256), algorithm 13 "
                                "ECDSAP256SHA256, key tag 17892"),
        ("qr.dnssec.ds", 6, "DS for deep.sub.albion.example.: key tag 17892, algorithm 13 ECDSAP256SHA256, SHA-256 digest"),
        ("qr.dnssec.rrsig", 7, "1 RRSIG by sub.albion.example. key tag 17892, algorithm 13 ECDSAP256SHA256, expiring "
                               "2027-01-01T00:00:00Z; all already expired on 2027-06-01")]
    assert found[0].key_id == found[1].key_id  # the revoked bit changes the key tag, not the key


def test_unlisted_and_undecodable_algorithms(tmp_path):
    (tmp_path / "keys.zone").write_text(
        "gost.example. IN DNSKEY 256 3 12 " + "QUFB" * 22 + "\n"  # 66 bytes: not a GOST key cryptography can load
        "next.example. IN DNSKEY 257 3 200 AAAA\n"
        "gost.example. IN DS 28021 12 2 " + "AB" * 32 + "\n"  # names the GOST key, which has no key ID to link
        "next.example. IN DS 1 200 9 ABCD\n"
        "next.example. IN RRSIG SOA 200 2 300 20991231000000 20261201000000 1 next.example. AAAA\n"  # expires far ahead: this test reads the clock
        "bad.example. IN DNSKEY 256 3 13 not*base64\n"
        "bad.example. IN DNSKEY 256 x 13 AAAA\n"
        "bad.example. IN DNSKEY 256 3 abc AAAA\n"
        "bad.example. IN DS 1 x 2 " + "AB" * 32 + "\n"
        "bad.example. IN RRSIG A 13 2 300 20270101000000\n"
        "bad.example. IN RRSIG A x 2 300 20270101000000 20261201000000 1 bad.example. AAAA\n"
        "unclosed.example. IN DNSKEY ( 256 3 13 AAAA\n")
    found = pki.scan(tmp_path)
    assert [(f.rule_id, f.algorithm, f.quantum_status, f.key_id, f.snippet) for f in found] == [
        ("qr.dnssec.dnskey", "GOST R 34.10-2001", "broken", None,
         "DNSKEY for gost.example.: zone-signing key (flags 256), algorithm 12 ECC-GOST (IANA: signing MUST NOT), key tag 28021"),
        ("qr.dnssec.dnskey", "DNSSEC algorithm 200", "unknown", None,
         "DNSKEY for next.example.: key-signing key (SEP) (flags 257), algorithm 200 (not assigned in IANA's registry), "
         "key tag 1225"),
        ("qr.dnssec.dnskey", "ECDSAP256SHA256", "broken", None,
         "DNSKEY for unclosed.example.: zone-signing key (flags 256), algorithm 13 ECDSAP256SHA256, key tag "
         "1037"),  # the key tags are dnspython's key_id
        ("qr.dnssec.ds", "ECC-GOST", "broken", None,
         "DS for gost.example.: key tag 28021, algorithm 12 ECC-GOST (IANA: signing MUST NOT), SHA-256 digest"),
        ("qr.dnssec.ds", "DNSSEC algorithm 200", "unknown", None,
         "DS for next.example.: key tag 1, algorithm 200 (not assigned in IANA's registry), digest type 9 digest"),
        ("qr.dnssec.rrsig", "DNSSEC algorithm 200", "unknown", None,
         "1 RRSIG by next.example. key tag 1, algorithm 200 (not assigned in IANA's registry), expiring "
         "2099-12-31T00:00:00Z")]
    assert all(f.primitive == "signature" for f in found)
    assert [f.fix_hint for f in found] == [dnssec.FIX, dnssec.FIX_UNKNOWN, dnssec.FIX, dnssec.FIX, dnssec.FIX_UNKNOWN,
                                           dnssec.FIX_UNKNOWN]


def test_iana_registry_algorithms_and_digests(tmp_path):
    """IANA's registries (updated 2026-12-03 and 2026-01-13): SM2SM3 (17), MTL-ML-DSA-44 (19) and ECC-GOST12 (23),
    DS digests 5 and 6, and the signing and delegation uses they mark MUST NOT."""
    (tmp_path / "more.zone").write_text(
        "sm2.example. IN DNSKEY 256 3 17 AAAA\n"
        "mtl.example. IN DNSKEY 256 3 19 AAAA\n"
        "gost12.example. IN DNSKEY 256 3 23 AAAA\n"
        "gost12.example. IN DS 1 23 5 ABCDEF\n"
        "sm2.example. IN DS 1 17 6 ABCDEF\n"
        "old.example. IN DS 1 8 1 " + "AB" * 20 + "\n")
    found = pki.scan(tmp_path)
    assert [(f.rule_id, f.algorithm, f.quantum_status, f.snippet) for f in found if f.rule_id != "qr.dnssec.weak-digest"] == [
        ("qr.dnssec.dnskey", "SM2", "broken", "DNSKEY for sm2.example.: zone-signing key (flags 256), algorithm 17 SM2SM3, "
                                              "key tag 1041"),  # key tags: dnspython's key_id
        ("qr.dnssec.dnskey", "MTL-ML-DSA-44", "resistant",
         "DNSKEY for mtl.example.: zone-signing key (flags 256), algorithm 19 MTLMLDSA44 "
         "(draft-kaizer-dnsop-ml-dsa-mtl-dnssec-05, an Internet-Draft), key tag 1043"),
        ("qr.dnssec.dnskey", "GOST R 34.10-2012", "broken",
         "DNSKEY for gost12.example.: zone-signing key (flags 256), algorithm 23 ECC-GOST12, key tag 1047"),
        ("qr.dnssec.ds", "ECC-GOST12", "broken", "DS for gost12.example.: key tag 1, algorithm 23 ECC-GOST12, "
                                                 "GOST R 34.11-2012 digest"),
        ("qr.dnssec.ds", "SM2SM3", "broken", "DS for sm2.example.: key tag 1, algorithm 17 SM2SM3, SM3 digest"),
        ("qr.dnssec.ds", "RSASHA256", "broken", "DS for old.example.: key tag 1, algorithm 8 RSASHA256, SHA-1 digest "
                                                "(IANA: delegation use MUST NOT)")]
    assert [f.fix_hint for f in found if f.rule_id == "qr.dnssec.dnskey"] == [dnssec.FIX, dnssec.FIX_PQ, dnssec.FIX]
    assert [f.snippet for f in found if f.rule_id == "qr.dnssec.weak-digest"] == [
        "DS for old.example. key tag 1 uses a SHA-1 digest"]
