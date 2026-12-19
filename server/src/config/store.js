// server/src/config/store.js
// Layer 5: Zero-config local in-memory + JSON persistence store

const fs = require("fs");
const path = require("path");
const { InfrastructureError } = require("../models/domainErrors");
const { createInitialData, hashPassword } = require("./storeSeed");

const DATA_FILE = path.join(__dirname, "store-data.json");

class LocalStore {
  constructor(options = {}) {
    this.persistToDisk = options.persistToDisk !== false;
    this.data = this._load();
  }

  _load() {
    if (this.persistToDisk && fs.existsSync(DATA_FILE)) {
      try {
        const raw = fs.readFileSync(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.courses)) {
          return parsed;
        }
      } catch (err) {
        console.error("[LocalStore] Failed to load JSON store, seeding fresh store:", err.message);
      }
    }
    const seed = createInitialData();
    if (this.persistToDisk) {
      this._write(seed);
    }
    return seed;
  }

  _write(data) {
    if (!this.persistToDisk) return;
    const tempFile = `${DATA_FILE}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), "utf8");
      fs.renameSync(tempFile, DATA_FILE);
    } catch (err) {
      try {
        if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
      } catch (_cleanupErr) {
        // Ignore cleanup errors
      }
      console.error("[LocalStore] Failed to write JSON store:", err.message);
      throw new InfrastructureError("Persistence store write failed", null, 503);
    }
  }

  save() {
    this._write(this.data);
  }

  reset(seed = createInitialData()) {
    this.data = seed;
    this.save();
  }
}

const defaultStore = new LocalStore({
  persistToDisk: process.env.NODE_ENV !== "test" && !process.env.NODE_TEST_CONTEXT,
});

module.exports = {
  LocalStore,
  defaultStore,
  createInitialData,
  hashPassword,
};
