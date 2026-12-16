// server/src/modules/ai-assistant/assistantRoutes.js
// Layer 2: Thin HTTP routes delegating to Layer 3 assistantWorkflowService (FR-08 to FR-12, ADR-001)

const express = require("express");
const assistantWorkflowService = require("./assistantWorkflowService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createAssistantRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/course/:courseId/history",
    asyncHandler(async (req, res) => {
      const history = await assistantWorkflowService.getCourseHistory(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ history });
    })
  );

  router.post(
    "/course/:courseId/ask",
    asyncHandler(async (req, res) => {
      const { courseId } = req.params;
      const { question, explanationLevel = "standard", minRelevanceScore = null } =
        req.body || {};

      const response = await assistantWorkflowService.askCourseAssistant(
        {
          courseId,
          question,
          explanationLevel,
          minRelevanceScore,
        },
        req.user,
        adapters
      );
      res.json(response);
    })
  );

  router.post(
    "/course/:courseId/follow-up",
    asyncHandler(async (req, res) => {
      const { courseId } = req.params;
      const { mode, message = "" } = req.body || {};

      const response = await assistantWorkflowService.followUpCourseAssistant(
        {
          courseId,
          mode,
          message,
        },
        req.user,
        adapters
      );
      res.json(response);
    })
  );

  router.delete(
    "/course/:courseId/history",
    asyncHandler(async (req, res) => {
      const result = await assistantWorkflowService.clearCourseHistory(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json(result);
    })
  );

  return router;
}

module.exports = { createAssistantRoutes };
