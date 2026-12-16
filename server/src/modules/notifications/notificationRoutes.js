// server/src/modules/notifications/notificationRoutes.js
// Layer 2: Notifications & revision reminders routes

const express = require("express");
const notificationService = require("./notificationService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createNotificationRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const notifications = await notificationService.listNotificationsForUser(
        req.user,
        adapters.repos
      );
      res.json({ notifications });
    })
  );

  router.patch(
    "/read-all",
    asyncHandler(async (req, res) => {
      const result = await notificationService.markAllAsRead(req.user, adapters.repos);
      res.json(result);
    })
  );

  router.patch(
    "/:notificationId/read",
    asyncHandler(async (req, res) => {
      const notification = await notificationService.markAsRead(
        req.params.notificationId,
        req.user,
        adapters.repos
      );
      res.json({ notification });
    })
  );

  return router;
}

module.exports = { createNotificationRoutes };
