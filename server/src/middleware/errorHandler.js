// server/src/middleware/errorHandler.js
// Layer 2: Centralized mapping, technical log preservation & safe user-facing formatting (ADR-003, ADR-016)

const crypto = require("crypto");
const {
  DomainError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  OutOfScopeError,
  InfrastructureError,
} = require("../models/domainErrors");

const TECHNICAL_LEAK_RE =
  /MongoServerError|Mongoose|CastError|MongoNetwork|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|TypeError|ReferenceError|SyntaxError|RangeError|GEMINI_API_KEY|AUTH_SECRET|MONGODB_URI|MONGO_URI|at\s+\S+\s+\(|[A-Za-z]:\\|\/src\/|\/node_modules\/|stack|collection|topology/i;

function isJsonSyntaxError(err) {
  return (
    err instanceof SyntaxError &&
    (err.type === "entity.parse.failed" || err.status === 400 || "body" in err)
  );
}

function mapStatusCode(err) {
  if (err instanceof InfrastructureError) return err.statusCode === 504 ? 504 : 503;
  if (err instanceof ValidationError) return 400;
  if (err instanceof AuthenticationError) return 401;
  if (err instanceof AuthorizationError) return 403;
  if (err instanceof NotFoundError) return 404;
  if (err instanceof ConflictError) return 409;
  if (err instanceof OutOfScopeError) return 422;
  if (isJsonSyntaxError(err)) return 400;
  if (err && err.name === "MulterError") return 400;
  return 500;
}

function mapErrorCode(err) {
  if (err instanceof DomainError) return err.code;
  if (isJsonSyntaxError(err)) return "INVALID_JSON";
  if (err && err.name === "MulterError") return "FILE_UPLOAD_ERROR";
  return "INTERNAL_ERROR";
}

function mapReasonCode(err, canonicalCode) {
  if (err && err.name === "MulterError") {
    return err.code === "LIMIT_FILE_SIZE" ? "FILE_TOO_LARGE" : "FILE_UPLOAD_FAILED";
  }
  if (err instanceof DomainError && err.reasonCode) {
    return err.reasonCode;
  }
  return canonicalCode;
}

function sanitizeMessageForLog(raw) {
  return String(raw || "")
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "mongodb://***:***@***")
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer ***")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "***API_KEY***");
}

function resolveUserFriendlyMessage(err, status, reasonCode) {
  if (isJsonSyntaxError(err)) {
    return "Invalid request format. Please check the submitted data and try again.";
  }

  if (err && err.name === "MulterError") {
    if (err.code === "LIMIT_FILE_SIZE") {
      return "The uploaded file exceeds the allowed size limit.";
    }
    return "We couldn't upload your file. Please check the file and try again.";
  }

  if (status === 504) {
    if (reasonCode === "AI_TIMEOUT") {
      return "The AI request took too long. Please try again.";
    }
    return "The request timed out. Please try again later.";
  }

  if (status === 503) {
    if (reasonCode === "AI_SERVICE_UNAVAILABLE") {
      return "AI service is temporarily unavailable. Please try again later.";
    }
    if (reasonCode === "DATABASE_UNAVAILABLE" || reasonCode === "DATABASE_TIMEOUT") {
      return "We're temporarily unable to access the application data. Please try again shortly.";
    }
    return "The service is temporarily unavailable. Please try again later.";
  }

  if (status >= 500) {
    return "Something went wrong on our side. Please try again later.";
  }

  const rawMsg = err && err.message ? String(err.message).trim() : "";
  if (!rawMsg || TECHNICAL_LEAK_RE.test(rawMsg)) {
    if (status === 401) return "Your session has expired or is invalid. Please log in again.";
    if (status === 403) return "You don't have permission to perform this action.";
    if (status === 404) return "The requested resource could not be found.";
    if (status === 409) return "This record already exists. Please check for duplicates.";
    if (status === 422) return "No relevant course content was found for this request.";
    return "Please check your input and try again.";
  }

  return rawMsg;
}

function errorHandler(err, req, res, _next) {
  const status = mapStatusCode(err);
  const canonicalCode = mapErrorCode(err);
  const reasonCode = mapReasonCode(err, canonicalCode);
  const isProd = process.env.NODE_ENV === "production";
  const requestId =
    (req && req.requestId) ||
    (res && typeof res.getHeader === "function" && res.getHeader("X-Request-Id")) ||
    crypto.randomUUID();

  // Always preserve structured diagnostic technical logs on backend for developers
  if (status >= 500 || (err && err.internalCause)) {
    const logPayload = {
      timestamp: new Date().toISOString(),
      requestId,
      method: req ? req.method : null,
      path: req ? req.originalUrl || req.path : null,
      userId: req && req.user ? req.user.id : null,
      status,
      code: canonicalCode,
      reasonCode,
      message: sanitizeMessageForLog(err && err.message ? err.message : err),
      internalCause: err && err.internalCause ? err.internalCause : undefined,
      ...(!isProd && err && err.stack
        ? { stack: sanitizeMessageForLog(err.stack).split("\n").slice(0, 6) }
        : {}),
    };
    console.error(`[API Error ${status}] ${canonicalCode}:`, logPayload.message, logPayload);
  } else if (!isProd && status >= 400) {
    console.warn(`[API ${status}] ${reasonCode} req=${requestId}:`, sanitizeMessageForLog(err && err.message));
  }

  const safeMessage = resolveUserFriendlyMessage(err, status, reasonCode);
  const safeDetails = status >= 500 ? null : err && err.details ? err.details : null;

  if (res && typeof res.setHeader === "function" && !res.headersSent) {
    res.setHeader("X-Request-Id", String(requestId));
  }

  res.status(status).json(
    formatErrorEnvelope({
      reasonCode,
      canonicalCode,
      message: safeMessage,
      details: safeDetails,
      requestId,
    })
  );
}

function formatErrorEnvelope({
  reasonCode,
  canonicalCode = reasonCode,
  message,
  details,
  requestId = null,
}) {
  return {
    success: false,
    code: reasonCode,
    message,
    ...(requestId ? { requestId } : {}),
    error: {
      code: canonicalCode,
      reasonCode,
      message,
      ...(details !== undefined ? { details } : {}),
      ...(requestId ? { requestId } : {}),
    },
  };
}

module.exports = {
  errorHandler,
  formatErrorEnvelope,
  mapStatusCode,
  mapErrorCode,
  mapReasonCode,
  resolveUserFriendlyMessage,
};
