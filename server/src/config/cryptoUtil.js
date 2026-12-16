// server/src/config/cryptoUtil.js
// Pure Node crypto scrypt utilities shared cleanly without upward layer dependencies

const crypto = require("crypto");

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string" || !storedHash.includes(":")) {
    return false;
  }
  const [salt, originalHex] = storedHash.split(":");
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(String(password), salt, 64);
    const original = Buffer.from(originalHex, "hex");
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch (_err) {
    return false;
  }
}

module.exports = { hashPassword, verifyPassword };
