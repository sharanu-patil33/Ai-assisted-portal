// server/src/config/adapters/fileStorageAdapter.js
// Layer 4: External Material File & Ingestion Payload Storage Adapter (ADR-012)
// Stores uploaded raw binaries/text outside MongoDB via FILE_STORAGE_DIR (or memory Map in test runs).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function createFileStorageAdapter({
  storageDir = process.env.FILE_STORAGE_DIR || path.resolve(__dirname, "../../../uploads"),
  persistToDisk = process.env.NODE_ENV !== "test" && !process.env.NODE_TEST_CONTEXT,
} = {}) {
  const memoryPayloads = new Map();

  function safeKeyFile(storageKey) {
    const cleaned = String(storageKey || "").replace(/[^A-Za-z0-9._-]/g, "");
    if (!cleaned || cleaned === "." || cleaned === "..") {
      throw new Error("Invalid storageKey");
    }
    return cleaned;
  }

  return {
    async saveMaterialPayload({
      storageKey = crypto.randomUUID(),
      buffer = null,
      contentText = "",
      pages = null,
      simulateFailure = false,
    }) {
      const key = safeKeyFile(storageKey);
      const rawBuf = buffer
        ? Buffer.isBuffer(buffer)
          ? buffer
          : Buffer.from(buffer)
        : Buffer.from(String(contentText || (Array.isArray(pages) ? JSON.stringify(pages) : "")), "utf8");

      const checksumSha256 = crypto.createHash("sha256").update(rawBuf).digest("hex");
      const sizeBytes = Math.max(1, rawBuf.length);

      const record = {
        bufferBase64: buffer ? rawBuf.toString("base64") : null,
        contentText: String(contentText || ""),
        pages: Array.isArray(pages) ? pages : null,
        simulateFailure: Boolean(simulateFailure),
      };

      if (persistToDisk) {
        fs.mkdirSync(storageDir, { recursive: true });
        fs.writeFileSync(
          path.join(storageDir, `${key}.json`),
          JSON.stringify(record),
          "utf8"
        );
      } else {
        memoryPayloads.set(key, record);
      }

      return { storageKey: key, checksumSha256, sizeBytes };
    },

    async readMaterialPayload(storageKey) {
      if (!storageKey) return null;
      const key = safeKeyFile(storageKey);
      let record = memoryPayloads.get(key) || null;
      if (!record && persistToDisk) {
        const target = path.join(storageDir, `${key}.json`);
        if (fs.existsSync(target)) {
          record = JSON.parse(fs.readFileSync(target, "utf8"));
        }
      }
      if (!record) return null;
      return {
        buffer: record.bufferBase64 ? Buffer.from(record.bufferBase64, "base64") : null,
        contentText: record.contentText || "",
        pages: record.pages || null,
        simulateFailure: Boolean(record.simulateFailure),
      };
    },
  };
}

module.exports = { createFileStorageAdapter };
