// Benchmark corpus: C#. RSA.Create(1024) in a comment is a decoy.
using System.Security.Cryptography;

class BenchVault {
    const string Note = "call ECDsa.Create() instead";

    RSA Make() => RSA.Create(3072); // expect: qr.cs.rsa 3072
    RSA Legacy() => new RSACryptoServiceProvider(1024); // expect: qr.cs.rsa 1024
    ECDsa Sign() => ECDsa.Create(); // expect: qr.cs.ecdsa
}
