// server/src/config/adapters/fileValidation.js
// Layer 4: File extension, MIME type, filename sanitization & magic-byte validation (SEC-03, TC-AI-SEC-06)

const path = require("path");
const { ValidationError } = require("../../models/domainErrors");

const EXT_TO_MIME = {
  PDF: new Set(["application/pdf"]),
  DOCX: new Set([
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ]),
  PPTX: new Set([
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ]),
  TXT: new Set(["text/plain"]),
};

function sanitizeUploadFileName(rawName) {
  const base = path.basename(String(rawName || "").replace(/\\/g, "/"));
  const cleaned = base.replace(/[\x00-\x1F\x7F]/g, "").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    throw new ValidationError("A valid fileName is required");
  }
  return cleaned;
}

function validateFileSignature({ fileType, mimeType = null, buffer = null }) {
  const type = String(fileType || "").toUpperCase();
  const allowedMimes = EXT_TO_MIME[type];
  if (!allowedMimes) {
    throw new ValidationError(
      "This file format is not supported. Allowed formats: PDF, DOCX, PPTX, TXT.",
      null,
      "UNSUPPORTED_FILE_TYPE"
    );
  }

  if (mimeType) {
    const normalizedMime = String(mimeType).split(";")[0].trim().toLowerCase();
    if (!allowedMimes.has(normalizedMime)) {
      throw new ValidationError(
        `This file does not match the expected ${type} document format.`,
        null,
        "UNSUPPORTED_FILE_TYPE"
      );
    }
  }

  if (!buffer) return true;
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length === 0) {
    throw new ValidationError("The uploaded file is empty.", null, "INVALID_FILE_FORMAT");
  }

  // Reject Windows PE executables (.exe/.dll MZ header) regardless of filename
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) {
    throw new ValidationError(
      "This file type cannot be uploaded for security reasons.",
      null,
      "UNSUPPORTED_FILE_TYPE"
    );
  }

  if (type === "PDF") {
    const header = buf.subarray(0, 16).toString("latin1");
    if (!header.includes("%PDF-")) {
      throw new ValidationError(
        "The uploaded file is not a valid PDF document.",
        null,
        "INVALID_FILE_FORMAT"
      );
    }
  } else if (type === "DOCX" || type === "PPTX") {
    const isZip =
      buf.length >= 4 &&
      buf[0] === 0x50 &&
      buf[1] === 0x4b &&
      (buf[2] === 0x03 || buf[2] === 0x05) &&
      (buf[3] === 0x04 || buf[3] === 0x06);
    if (!isZip) {
      throw new ValidationError(
        `The uploaded file is not a valid ${type} document.`,
        null,
        "INVALID_FILE_FORMAT"
      );
    }
  } else if (type === "TXT") {
    for (let i = 0; i < Math.min(buf.length, 4096); i++) {
      const byte = buf[i];
      if (byte === 0x00 || (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d)) {
        throw new ValidationError(
          "The uploaded text file contains unsupported binary content.",
          null,
          "INVALID_FILE_FORMAT"
        );
      }
    }
  }

  return true;
}

module.exports = {
  EXT_TO_MIME,
  sanitizeUploadFileName,
  validateFileSignature,
};
