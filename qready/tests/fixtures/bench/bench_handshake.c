/* Benchmark corpus: C. EVP_PKEY_X25519 in this comment is a decoy. */
#include <openssl/evp.h>

static const char *note = "EVP_md5() is not used";

int setup(void) {
    // EVP_sha1() was removed
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_id(EVP_PKEY_X25519, NULL); /* expect: qr.c.x25519 */
    const EVP_CIPHER *c = EVP_aes_256_gcm(); /* expect: qr.c.aes256 */
    return ctx != NULL && c != NULL;
}
