# OpenPGP test keys

Public keys only, with fictional user IDs (Tester N <tN@example.invalid>). The gnupg-* files were made with GnuPG 2.4.4, the sequoia-* files with Sequoia (pysequoia, RFC 9580 profile). reference.json holds what each tool itself reports for them (algorithm, size, capabilities, fingerprint), so the tests compare the scanner with the tools, not with itself. The secret halves were made in a throwaway keyring and never written here.
