# VPN fixtures

All names and addresses are fictional (192.0.2.0/24 and 198.51.100.0/24 are documentation ranges, RFC 5737).

- `swanctl.conf`: six connections. strongSwan master (commit b969ce45, 2026-12-11), built from source and run
  as charon with the vici socket, loaded all six with `swanctl --load-conns`.
- `ipsec.conf`: strongSwan's legacy format. The stroke plugin that reads it is not enabled by default since
  strongSwan 6.0.0 (NEWS), so it was not loaded; its handling follows the source: `stroke_config.c`
  (`add_proposals`: a list without a final `!` also gets the default proposals) and `starter/confread.c`
  (`%default`, `also=`).
- `proposals-reference.json`: 72 IKE proposal strings (12 written by hand, 60 random combinations of
  strongSwan keywords), each put in its own connection and loaded with `swanctl --load-conns`. `loaded` is
  whether strongSwan accepted it, and `slots` the key exchange methods `swanctl --list-conns --pretty` shows
  for it (`ke` is slot 0, `ake1` ... `ake7` slots 1 to 7). `default_ike_ke` is the key exchange list of
  strongSwan's default IKE proposals, as `--list-conns` showed it for a connection with no proposals (both
  default proposals had the same list). `more_ike`, `esp` and `ah` are 39 more proposals written to test
  strongSwan's rules (repeated key exchanges, `none`, AEAD with and without integrity, letter case, ESP and AH),
  loaded the same way, with the key exchanges of each loaded proposal. Two IKE cases, the empty value and a
  trailing `# note`, are read from a file in the tests, because the comment and the empty value are handled by
  the settings parser, not the proposal parser.
- `peers.txt`: three WireGuard public keys made with `wg genkey | wg pubkey` (wireguard-tools 1.0.20210914);
  their private keys were not kept. Tests that need a private or preshared key make one at run time.
  The public key the scanner derives from a `PrivateKey` was compared with `wg pubkey` for 50 keys from
  `wg genkey`: 50 of 50 the same.
