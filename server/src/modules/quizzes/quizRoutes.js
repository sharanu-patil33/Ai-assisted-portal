// server/src/modules/quizzes/quizRoutes.js
// Layer 2: Thin HTTP routes delegating quiz generation, review & adaptive assembly to quizService (ADR-001)

const express = require("express");
const quizService = require("./quizService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createQuizRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.post(
    "/course/:courseId/generate",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const { topicId, materialId = null, count, difficulty } = req.body || {};
      const questions = await quizService.generateMcqsForTopic(
        {
          courseId: req.params.courseId,
          topicId,
          materialId: materialId || null,
          count,
          difficulty,
        },
        req.user,
        adapters
      );
      res.status(201).json({ questions });
    })
  );

  router.get(
    "/course/:courseId/questions",
    asyncHandler(async (req, res) => {
      const questions = await quizService.listQuestions(
        {
          courseId: req.params.courseId,
          topicId: req.query.topicId || null,
          status: req.query.status || null,
        },
        req.user,
        adapters.repos
      );
      res.json({ questions });
    })
  );

  router.patch(
    "/course/:courseId/questions/:questionId/review",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const { decision, edits } = req.body || {};
      const question = await quizService.reviewQuestion(
        {
          courseId: req.params.courseId,
          questionId: req.params.questionId,
          decision,
          edits,
        },
        req.user,
        adapters.repos
      );
      res.json({ question });
    })
  );

  router.post(
    "/course/:courseId/build",
    asyncHandler(async (req, res) => {
      const { courseId } = req.params;
      const { topicId = null, count = 5, difficulty = null, retryMissedOnly = false } =
        req.body || {};

      const built = await quizService.buildAdaptiveQuizForStudent(
        {
          courseId,
          topicId,
          count,
          difficulty,
          retryMissedOnly: Boolean(retryMissedOnly),
        },
        req.user,
        adapters.repos
      );

      res.json(built);
    })
  );

  return router;
}

module.exports = { createQuizRoutes };
