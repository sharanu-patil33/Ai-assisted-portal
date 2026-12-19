// server/src/modules/analytics/analyticsRoutes.js
// Layer 2: Student & Teacher dashboard analytics + safe CSV export routes

const express = require("express");
const analyticsService = require("./analyticsService");
const { asyncHandler } = require("../../middleware/asyncHandler");

function sanitizeFileNameSlug(raw) {
  const cleaned = String(raw || "course").replace(/[^A-Za-z0-9_-]/g, "");
  return cleaned || "course";
}

function extractCourseFilters(query = {}) {
  return {
    topicId: query.topicId || null,
    studentId: query.studentId || null,
    fromDate: query.fromDate || null,
    toDate: query.toDate || null,
  };
}

function createAnalyticsRoutes(adapters, authMiddleware) {
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/student/overview",
    authMiddleware.requireRole("Student"),
    asyncHandler(async (req, res) => {
      const overview = await analyticsService.getStudentOverview(req.user, adapters.repos);
      res.json({ overview });
    })
  );

  router.get(
    "/course/:courseId/student-dashboard",
    asyncHandler(async (req, res) => {
      const dashboard = await analyticsService.getStudentDashboard(
        req.params.courseId,
        req.user,
        adapters.repos,
        extractCourseFilters(req.query)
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
          ...extractCourseFilters(req.query),
          type: req.query.type || null,
          limit: req.query.limit,
          offset: req.query.offset,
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
        adapters.repos,
        extractCourseFilters(req.query)
      );
      res.json({ dashboard });
    })
  );

  router.get(
    "/course/:courseId/teacher-export",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const section = req.query.section === "students" ? "students" : "topics";
      const dashboard = await analyticsService.getTeacherDashboard(
        req.params.courseId,
        req.user,
        adapters.repos,
        extractCourseFilters(req.query)
      );
      const csv = analyticsService.buildTeacherCsvExport(dashboard, section);
      const safeCode = sanitizeFileNameSlug(dashboard.courseCode);
      const fileSuffix = section === "students" ? "_students_analytics.csv" : "_analytics.csv";
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeCode}${fileSuffix}"`
      );
      res.send(csv);
    })
  );

  return router;
}

module.exports = { createAnalyticsRoutes };
