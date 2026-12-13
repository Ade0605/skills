const crypto = require("crypto");

const { publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const dh = crypto.createECDH("prime256v1");
const digest = crypto.createHash("sha1").update("x").digest("hex");
module.exports = { publicKey, dh, digest };
