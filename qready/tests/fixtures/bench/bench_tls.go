// Benchmark corpus: Go. rsa.GenerateKey(rand.Reader, 1024) in a comment is a decoy.
package bench

import (
	"crypto/ecdsa"
	"crypto/rand"
	"crypto/rsa"
)

const keyBits = 4096

var help = "use rsa.GenerateKey(rand.Reader, 2048)"
var raw = `ecdsa.GenerateKey(elliptic.P256(), rand.Reader)`

func Make() (*rsa.PrivateKey, error) {
	return rsa.GenerateKey(rand.Reader, keyBits) // expect: qr.go.rsa-keygen 4096
}

func Sign(k *ecdsa.PrivateKey, d []byte) ([]byte, error) {
	return ecdsa.SignASN1(rand.Reader, k, d) // expect: qr.go.ecdsa
}
