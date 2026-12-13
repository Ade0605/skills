// Benchmark corpus: Java. KeyPairGenerator.getInstance("RSA") in a comment is a decoy.
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.Signature;

/* Old code:
   Signature.getInstance("SHA1withRSA");
*/
public class BenchSigner {
    static final String NOTE = "MessageDigest.getInstance(\"MD5\") is banned";

    KeyPairGenerator weak() throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("RSA"); // expect: qr.java.rsa-keygen 1024
        g.initialize(1024);
        return g;
    }

    Signature sig() throws Exception {
        return Signature.getInstance("SHA256withECDSA"); // expect: qr.java.ecdsa-sig
    }

    MessageDigest myMessageDigest() { return null; }
}
