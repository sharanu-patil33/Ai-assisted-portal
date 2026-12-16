// server/src/config/repositories/mongo/mongoErrors.js
// Layer 4: Consistent MongoDB / Mongoose error translation to Domain & Infrastructure errors
// Never leaks credentials, internal hosts, or raw driver stack traces upward.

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

function formatMongooseValidationError(err) {
  if (!err || !err.errors || typeof err.errors !== "object") {
    return (err && err.message) || "Validation failed";
  }
  const messages = Object.values(err.errors)
    .map((e) => (e && e.message ? e.message : "Invalid value"))
    .filter(Boolean);
  return messages.length > 0 ? messages.join("; ") : "Validation failed";
}

function mapMongoError(err, operation = "database operation") {
  if (!err) {
    return new InfrastructureError(`Unexpected database error during ${operation}`, null, 503);
  }
  if (err instanceof DomainError) {
    return err;
  }

  // Duplicate key error (E11000 / E11001)
  if (err.code === 11000 || err.code === 11001) {
    const fields = err.keyPattern ? Object.keys(err.keyPattern) : [];
    return new ConflictError(
      `Duplicate record conflict during ${operation}`,
      fields.length > 0 ? { duplicateFields: fields } : null
    );
  }

  // Immutability guard (ADR-011)
  if (IMMUTABLE_ERR_RE.test(String(err.message || ""))) {
    return new ConflictError(err.message);
  }

  // Mongoose ValidationError
  if (err.name === "ValidationError") {
    return new ValidationError(formatMongooseValidationError(err));
  }

  // Mongoose CastError (invalid type / ObjectId cast)
  if (err.name === "CastError") {
    return new ValidationError(`Invalid identifier or value for field "${err.path || "id"}"`);
  }

  // Timeout errors -> 504 InfrastructureError
  if (
    err.code === 50 ||
    err.name === "MongoExecutionTimeoutError" ||
    /operation exceeded time limit|timed out/i.test(String(err.message || ""))
  ) {
    return new InfrastructureError(`Database operation timed out during ${operation}`, null, 504);
  }

  // Connection / server selection / network / topology failures -> 503 InfrastructureError
  if (
    err.name === "MongoServerSelectionError" ||
    err.name === "MongoNetworkError" ||
    err.name === "MongoNetworkTimeoutError" ||
    err.name === "MongoNotConnectedError" ||
    /topology is closed|not connected|ECONNREFUSED|not primary/i.test(String(err.message || ""))
  ) {
    return new InfrastructureError(
      `MongoDB persistence is unavailable during ${operation}`,
      null,
      503
    );
  }

  return new InfrastructureError(
    `Persistence operation failed during ${operation}`,
    null,
    503
  );
}

module.exports = {
  mapMongoError,
  isTransientMongoError,
};
