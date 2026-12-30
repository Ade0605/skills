# Albion endpoint agent (fictional demo)

`bin/albion-agent.exe` is a minimal Windows executable (headers only, no code) with two Authenticode
signatures: RSA-3072 with a SHA-1 digest, and a nested ECDSA P-256 signature with SHA-256. Neither is
timestamped; both signer certificates expire on 2029-12-29. A scan reports both signatures and the SHA-1
digest. The signing keys were made for this demo and deleted: none is in this repository.
