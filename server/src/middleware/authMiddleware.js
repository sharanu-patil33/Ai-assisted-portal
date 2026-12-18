// server/src/middleware/authMiddleware.js
// Layer 2: Centralized Authentication & Role-Based Access Control (ADR-001, ADR-003)

const authService = require("../modules/auth/authService");
const { AuthenticationError, AuthorizationError } = require("../models/domainErrors");

function createAuthMiddleware(adapters) {
  async function authenticate(req, _res, next) {
    try {
      const header = req.headers.authorization || "";
      const token = header.startsWith("Bearer ") ? header.slice(7).trim() : null;
      req.user = await authService.authenticateSession(token, adapters.repos);
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireRole(...allowedRoles) {
    return async (req, _res, next) => {
      try {
        if (!req.user) {
          return next(new AuthenticationError("Authentication required"));
        }
        if (!allowedRoles.includes(req.user.role)) {
          await authService.recordAuthorizationDenial(
            {
              actor: req.user,
              path: req.originalUrl || req.path,
              method: req.method,
              requiredRoles: allowedRoles,
            },
            adapters.repos
          );
          return next(
            new AuthorizationError(
              "You don't have permission to perform this action.",
              null,
              "UNAUTHORIZED_ACCESS"
            )
          );
        }
        next();
      } catch (err) {
        next(err);
      }
    };
  }

  return { authenticate, requireRole };
}

module.exports = { createAuthMiddleware };
