// server/src/config/env.js
// Lightweight built-in .env loader (avoids unnecessary external dotenv dependencies)

const fs = require("fs");
const path = require("path");

const DEFAULT_ENV_PATH = path.resolve(__dirname, "..", "..", ".env");

function loadEnvFile(envPath = DEFAULT_ENV_PATH, targetEnv = process.env) {
  if (!fs.existsSync(envPath)) return false;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in targetEnv) || targetEnv[key] === undefined || targetEnv[key] === "") {
      targetEnv[key] = value;
    }
  }
  return true;
}

module.exports = { loadEnvFile, DEFAULT_ENV_PATH };
