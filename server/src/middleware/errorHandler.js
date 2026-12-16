// server/src/middleware/errorHandler.js
// Layer 2: Centralized mapping of Domain, Infrastructure, JSON Parse, and Upload errors (ADR-003, ADR-016)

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
  if (err instanceof TypeError) return 400;
  if (err && err.name === "MulterError") return 400;
  return 500;
}

function mapErrorCode(err) {
  if (err instanceof DomainError) return err.code;
  if (isJsonSyntaxError(err)) return "INVALID_JSON";
  if (err instanceof TypeError) return "INVALID_INPUT";
  if (err && err.name === "MulterError") return "FILE_UPLOAD_ERROR";
  return "INTERNAL_ERROR";
}

function errorHandler(err, req, res, _next) {
  const status = mapStatusCode(err);
  const code = mapErrorCode(err);
  const isProd = process.env.NODE_ENV === "production";

  if (status >= 500) {
    console.error(`[API Error ${status}] ${code}:`, err && err.message ? err.message : err);
  }

  // Never leak stack traces, file paths, or driver details on 5xx responses outside dev/test
  const safeMessage =
    status >= 500 && isProd
      ? status === 504
        ? "Upstream service timed out. Please try again shortly."
        : status === 503
        ? "A required service is temporarily unavailable."
        : "An unexpected server error occurred"
      : isJsonSyntaxError(err)
      ? "Malformed JSON request body"
      : err && err.message
      ? err.message
      : "Unexpected error";

  res.status(status).json({
    error: {
      code,
      message: safeMessage,
      details: status >= 500 && isProd ? null : err && err.details ? err.details : null,
    },
  });
}

module.exports = { errorHandler, mapStatusCode, mapErrorCode };
