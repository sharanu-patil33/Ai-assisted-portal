// server/src/modules/courses/courseRoutes.js
// Layer 2: Courses & Enrolment API routes

const express = require("express");
const courseService = require("./courseService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function createCourseRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const courses = await courseService.listCoursesForUser(req.user, adapters.repos);
      res.json({ courses });
    })
  );

  router.get(
    "/:courseId",
    asyncHandler(async (req, res) => {
      const course = await courseService.getCourseById(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ course });
    })
  );

  router.post(
    "/",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const course = await courseService.createCourse(
        req.body || {},
        req.user,
        adapters.repos
      );
      res.status(201).json({ course });
    })
  );

  router.post(
    "/:courseId/topics",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const result = await courseService.addTopicToCourse(
        req.params.courseId,
        req.body || {},
        req.user,
        adapters.repos
      );
      res.status(201).json(result);
    })
  );

  router.patch(
    "/:courseId/topics/:topicId/prerequisites",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const result = await courseService.updateTopicPrerequisites(
        req.params.courseId,
        req.params.topicId,
        req.body || {},
        req.user,
        adapters.repos
      );
      res.json(result);
    })
  );

  router.post(
    "/enrol",
    authMiddleware.requireRole("Student"),
    asyncHandler(async (req, res) => {
      const result = await courseService.enrolStudent(
        req.body || {},
        req.user,
        adapters.repos
      );
      res.status(result.alreadyEnrolled ? 200 : 201).json(result);
    })
  );

  return router;
}

module.exports = { createCourseRoutes };
