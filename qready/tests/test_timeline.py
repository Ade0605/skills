"""NIST IR 8547 (final, October 2026) transitions, by security strength."""

from qready import timeline as t


def text(label, params=None):
    x = t.transition(label, params)
    return x["text"] if x else None


def test_every_use_from_112_bits_up_is_deprecated_after_2030_and_disallowed_after_2035():
    # the final report's Tables 2 and 4: the same transition at 112 bits and at 128 or more
    for label, params in (("RSA-2048", "2048"), ("ECC", "P-224"), ("DH", "group 14"), ("DH-2048", None),
                          ("RSA-3072", "3072"), ("RSA-4096", None), ("ECC-P-256", "P-256"), ("ECDSA-secp256r1", "secp256r1"),
                          ("X25519", None), ("Ed25519", None), ("ECDSA", "P-384")):
        x = t.transition(label, params)
        assert x["text"] == "deprecated after 2030, disallowed after 2035" and x["certain"], label
        assert (x["deprecated_after"], x["disallowed_after"]) == (2030, 2035), label


def test_no_size_is_guessed():
    for label in ("RSA", "RSA key exchange", "ECDH", "ECDSA", "ECC"):
        x = t.transition(label, None)
        assert x["strength"] is None and not x["certain"], label
        assert x["text"] == "key size not recorded: deprecated after 2030, disallowed after 2035 (below 112 bits it is already disallowed)"
    # a cipher-suite name is not a key size
    assert t.strength("RSA key exchange", "TLS_RSA_WITH_AES_128_GCM_SHA256") is None


def test_below_112_bits_is_already_disallowed():
    assert text("RSA-1024", "1024") == "below 112 bits: already disallowed (SP 800-131A)"


def test_outside_the_public_key_tables():
    for label in ("X25519MLKEM768", "X25519-hybrid with ML-KEM", "ML-DSA-65", "AES", "SHA-1", "Triple DES", "RC4", "MD5"):
        assert t.transition(label, None) is None, label


def test_impact_counts():
    class F:
        def __init__(self, label, params, status="broken"):
            self.label, self.params, self.quantum_status = label, params, status
            self.id, self.band, self.path, self.line = label, "Critical", "a", 1
    r = t.impact([("s1", "A", [F("RSA-2048", "2048"), F("ECDH", None), F("RSA-3072", "3072"), F("RSA-1024", "1024"),
                               F("X25519MLKEM768", None, "resistant"), F("AES", None)])])
    assert r["totals"] == {"already_disallowed": 1, "deprecated_after_2030": 2, "size_not_recorded": 1, "all": 4}
    assert r["source"] == t.SOURCE == "NIST IR 8547 (final, October 2026), Tables 2 and 4"
