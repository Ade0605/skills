import java.security.KeyPairGenerator;
import java.security.Signature;

class Signer {
    byte[] sign(byte[] data) throws Exception {
        KeyPairGenerator gen = KeyPairGenerator.getInstance("RSA");
        gen.initialize(3072);
        Signature sig = Signature.getInstance("SHA256withECDSA");
        return data;
    }
}
