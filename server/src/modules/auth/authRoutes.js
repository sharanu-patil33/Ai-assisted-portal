// server/src/modules/auth/authRoutes.js
// Layer 2: Auth, Provisioning, Session Revocation & Admin API routes

const express = require("express");
const authService = require("./authService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createAuthRoutes(adapters, authMiddleware) {
  const router = express.Router();

  router.post(
    "/register",
    asyncHandler(async (req, res) => {
      const result = await authService.registerUser(req.body || {}, adapters.repos);
      res.status(201).json(result);
    })
  );

  router.post(
    "/login",
    asyncHandler(async (req, res) => {
      const result = await authService.loginUser(req.body || {}, adapters.repos);
      res.json(result);
    })
  );

  router.post(
    "/logout",
    authMiddleware.authenticate,
    asyncHandler(async (req, res) => {
      const result = await authService.logoutUser(req.user, adapters.repos);
      res.json(result);
    })
  );

  router.get("/me", authMiddleware.authenticate, (req, res) => {
    res.json({ user: req.user });
  });

  router.get(
    "/users",
    authMiddleware.authenticate,
    authMiddleware.requireRole("Admin"),
    asyncHandler(async (req, res) => {
      const users = await authService.listUsers(req.user, adapters.repos);
      res.json({ users });
    })
  );

  router.post(
    "/users",
    authMiddleware.authenticate,
    authMiddleware.requireRole("Admin"),
    asyncHandler(async (req, res) => {
      const user = await authService.createUserByAdmin(
        req.body || {},
        req.user,
        adapters.repos
      );
      res.status(201).json({ user });
    })
  );

  router.patch(
    "/users/:userId",
    authMiddleware.authenticate,
    authMiddleware.requireRole("Admin"),
    asyncHandler(async (req, res) => {
      const user = await authService.updateUserAdmin(
        req.params.userId,
        req.body || {},
        req.user,
        adapters.repos
      );
      res.json({ user });
    })
  );

  router.get(
    "/audit-logs",
    authMiddleware.authenticate,
    authMiddleware.requireRole("Admin"),
    asyncHandler(async (req, res) => {
      const logs = await authService.listAuditLogs(req.user, adapters.repos);
      res.json({ logs });
    })
  );

  return router;
}

module.exports = { createAuthRoutes };
