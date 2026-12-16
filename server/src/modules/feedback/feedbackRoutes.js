// server/src/modules/feedback/feedbackRoutes.js
// Layer 2: Student flagging & Teacher review routes (FR-24)

const express = require("express");
const feedbackService = require("./feedbackService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createFeedbackRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.post(
    "/course/:courseId",
    asyncHandler(async (req, res) => {
      const item = await feedbackService.submitFeedback(
        {
          courseId: req.params.courseId,
          ...(req.body || {}),
        },
        req.user,
        adapters.repos
      );
      res.status(201).json({ feedback: item });
    })
  );

  router.get(
    "/course/:courseId",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const items = await feedbackService.listCourseFeedback(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ feedback: items });
    })
  );

  router.patch(
    "/course/:courseId/:feedbackId",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const updated = await feedbackService.reviewFeedback(
        {
          courseId: req.params.courseId,
          feedbackId: req.params.feedbackId,
          ...(req.body || {}),
        },
        req.user,
        adapters.repos
      );
      res.json({ feedback: updated });
    })
  );

  return router;
}

module.exports = { createFeedbackRoutes };
