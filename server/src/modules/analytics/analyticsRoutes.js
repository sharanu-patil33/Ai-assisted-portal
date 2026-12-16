// server/src/modules/analytics/analyticsRoutes.js
// Layer 2: Student & Teacher dashboard analytics + safe CSV export routes

const express = require("express");
const analyticsService = require("./analyticsService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function sanitizeFileNameSlug(raw) {
  const cleaned = String(raw || "course").replace(/[^A-Za-z0-9_-]/g, "");
  return cleaned || "course";
}

function createAnalyticsRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/course/:courseId/student-dashboard",
    asyncHandler(async (req, res) => {
      const dashboard = await analyticsService.getStudentDashboard(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ dashboard });
    })
  );

  router.get(
    "/course/:courseId/activities",
    asyncHandler(async (req, res) => {
      const result = await analyticsService.listStudentActivities(
        req.params.courseId,
        {
          topicId: req.query.topicId || null,
          type: req.query.type || null,
          limit: req.query.limit,
          offset: req.query.offset,
          studentId: req.query.studentId || null,
        },
        req.user,
        adapters.repos
      );
      res.json(result);
    })
  );

  router.get(
    "/course/:courseId/teacher-dashboard",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const dashboard = await analyticsService.getTeacherDashboard(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ dashboard });
    })
  );

  router.get(
    "/course/:courseId/teacher-export",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const dashboard = await analyticsService.getTeacherDashboard(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      const csv = analyticsService.buildTeacherCsvExport(dashboard);
      const safeCode = sanitizeFileNameSlug(dashboard.courseCode);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeCode}_analytics.csv"`
      );
      res.send(csv);
    })
  );

  return router;
}

module.exports = { createAnalyticsRoutes };
