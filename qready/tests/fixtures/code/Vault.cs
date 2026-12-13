using System.Security.Cryptography;

class Vault {
    void Setup() {
        using var rsa = RSA.Create(2048);
        using var ecdh = ECDiffieHellman.Create();
    }
}
