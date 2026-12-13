// Benchmark corpus: JS. crypto.createHash('md5') in a comment is a decoy.
const crypto = require('crypto');

const doc = "crypto.createECDH('prime256v1') is deprecated here";
const tpl = `generateKeyPairSync('rsa', {})`;

/* crypto.createDiffieHellman(2048) */
function digest(b) {
  return crypto.createHash('sha1').update(b).digest('hex'); // expect: qr.js.sha1
}

function agree() {
  return crypto.createECDH('prime256v1'); // expect: qr.js.ecdh
}

function mycreateHash(x) { return x; }
