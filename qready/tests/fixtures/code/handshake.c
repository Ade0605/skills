#include <openssl/evp.h>

int setup(void) {
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_id(EVP_PKEY_X25519, NULL);
    const EVP_CIPHER *c = EVP_aes_256_gcm();
    const EVP_MD *m = EVP_sha1();
    return ctx != NULL && c != NULL && m != NULL;
}
