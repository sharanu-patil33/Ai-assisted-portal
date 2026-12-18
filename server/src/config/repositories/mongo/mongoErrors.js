// server/src/config/repositories/mongo/mongoErrors.js
// Layer 4: Consistent MongoDB / Mongoose error translation to Domain & Infrastructure errors
// Never leaks credentials, internal hosts, collection names, or raw driver stack traces upward.

const {
  DomainError,
  ValidationError,
  ConflictError,
  InfrastructureError,
} = require("../../../models/domainErrors");

const IMMUTABLE_ERR_RE = /immutable and cannot be (modified|deleted)/i;
const TRANSIENT_LABELS = new Set([
  "TransientTransactionError",
  "UnknownTransactionCommitResult",
]);
const TRANSIENT_CODES = new Set([112, 251, 91, 189, 10107, 11600, 11602, 13435, 13436]);

function isTransientMongoError(err) {
  if (!err || err instanceof DomainError) return false;
  if (typeof err.hasErrorLabel === "function") {
    for (const label of TRANSIENT_LABELS) {
      if (err.hasErrorLabel(label)) return true;
    }
  }
  if (Array.isArray(err.errorLabels)) {
    if (err.errorLabels.some((l) => TRANSIENT_LABELS.has(l))) return true;
  }
  if (TRANSIENT_CODES.has(err.code)) return true;
  return /WriteConflict|TransientTransactionError/i.test(String(err.message || ""));
}

function attachInternalCause(mapped, err, operation) {
  if (mapped && typeof mapped === "object") {
    mapped.internalCause = {
      operation,
      rawName: err && err.name ? err.name : null,
      rawCode: err && err.code ? err.code : null,
      rawMessage: err && err.message ? err.message : null,
    };
  }
  return mapped;
}

function formatDuplicateMessage(fields = []) {
  if (fields.includes("email")) {
    return "An account with this email already exists.";
  }
  if (fields.includes("code")) {
    return "A course with this code already exists.";
  }
  if (fields.includes("dedupKey")) {
    return "This notification has already been recorded.";
  }
  return "This record already exists. Please check for duplicates.";
}

function formatMongooseValidationError(err) {
  if (!err || !err.errors || typeof err.errors !== "object") {
    return "Please check the submitted information and try again.";
  }
  const messages = Object.values(err.errors)
    .map((e) => {
      if (!e || !e.message) return null;
      const msg = String(e.message);
      if (/Cast to|Path `/i.test(msg)) return "One or more submitted fields have an invalid format.";
      return msg;
    })
    .filter(Boolean);
  return messages.length > 0
    ? [...new Set(messages)].join("; ")
    : "Please check the submitted information and try again.";
}

function mapMongoError(err, operation = "database operation") {
  if (!err) {
    return new InfrastructureError(
      "We're temporarily unable to access the application data. Please try again shortly.",
      null,
      503,
      "DATABASE_UNAVAILABLE"
    );
  }
  if (err instanceof DomainError) {
    return err;
  }

  // Duplicate key error (E11000 / E11001)
  if (err.code === 11000 || err.code === 11001) {
    const fields = err.keyPattern ? Object.keys(err.keyPattern) : [];
    return attachInternalCause(
      new ConflictError(
        formatDuplicateMessage(fields),
        fields.length > 0 ? { duplicateFields: fields } : null,
        "DUPLICATE_RECORD"
      ),
      err,
      operation
    );
  }

  // Immutability guard (ADR-011)
  if (IMMUTABLE_ERR_RE.test(String(err.message || ""))) {
    return attachInternalCause(
      new ConflictError(
        "Historical learning material versions cannot be modified once recorded.",
        null,
        "IMMUTABLE_RECORD"
      ),
      err,
      operation
    );
  }

  // Mongoose ValidationError
  if (err.name === "ValidationError") {
    return attachInternalCause(
      new ValidationError(formatMongooseValidationError(err), null, "VALIDATION_ERROR"),
      err,
      operation
    );
  }

  // Mongoose CastError (invalid type / ObjectId cast)
  if (err.name === "CastError") {
    return attachInternalCause(
      new ValidationError(
        "The provided identifier is invalid. Please check your selection and try again.",
        null,
        "INVALID_IDENTIFIER"
      ),
      err,
      operation
    );
  }

  // Connection / server selection / network / topology failures -> 503 InfrastructureError
  // Must run before generic "timed out" check because MongoServerSelectionError includes "Server selection timed out"
  if (
    err.name === "MongoServerSelectionError" ||
    err.name === "MongoNetworkError" ||
    err.name === "MongoNetworkTimeoutError" ||
    err.name === "MongoNotConnectedError" ||
    /topology is closed|not connected|ECONNREFUSED|not primary/i.test(String(err.message || ""))
  ) {
    return attachInternalCause(
      new InfrastructureError(
        "We're temporarily unable to access the application data. Please try again shortly.",
        null,
        503,
        "DATABASE_UNAVAILABLE"
      ),
      err,
      operation
    );
  }

  // Timeout errors -> 504 InfrastructureError
  if (
    err.code === 50 ||
    err.name === "MongoExecutionTimeoutError" ||
    /operation exceeded time limit|timed out/i.test(String(err.message || ""))
  ) {
    return attachInternalCause(
      new InfrastructureError(
        "We're temporarily unable to access the application data. Please try again shortly.",
        null,
        504,
        "DATABASE_TIMEOUT"
      ),
      err,
      operation
    );
  }

  return attachInternalCause(
    new InfrastructureError(
      "We're temporarily unable to access the application data. Please try again shortly.",
      null,
      503,
      "DATABASE_UNAVAILABLE"
    ),
    err,
    operation
  );
}

module.exports = {
  mapMongoError,
  isTransientMongoError,
};
