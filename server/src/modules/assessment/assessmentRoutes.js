// server/src/modules/assessment/assessmentRoutes.js
// Layer 2: Quiz attempt submission & auto-grading routes

const express = require("express");
const assessmentService = require("./assessmentService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createAssessmentRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.post(
    "/course/:courseId/submit",
    authMiddleware.requireRole("Student"),
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const attempt = await assessmentService.submitQuizAttempt(
        {
          courseId: req.params.courseId,
          topicId: body.topicId || null,
          difficulty: body.difficulty || "medium",
          answers: body.answers,
          timeTakenSec: body.timeTakenSec,
          clientAttemptId: body.clientAttemptId || null,
        },
        req.user,
        adapters.repos
      );
      res.status(201).json({ attempt });
    })
  );

  router.get(
    "/course/:courseId/attempts",
    asyncHandler(async (req, res) => {
      const attempts = await assessmentService.listAttemptsForStudent(
        req.params.courseId,
        req.user,
        adapters.repos,
        {
          topicId: req.query.topicId || null,
          difficulty: req.query.difficulty || null,
          fromDate: req.query.fromDate || null,
          toDate: req.query.toDate || null,
          studentId: req.query.studentId || null,
        }
      );
      res.json({ attempts });
    })
  );

  return router;
}

module.exports = { createAssessmentRoutes };
