// server/src/modules/materials/materialRoutes.js
// Layer 2: Thin HTTP routes for material upload, versioning, hiding & status (ADR-001, ADR-002)

const express = require("express");
const multer = require("multer");
const materialService = require("./materialService");
const { asyncHandler } = require("../../middleware/asyncHandler");

const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_BYTES) || 15 * 1024 * 1024;

function createMaterialRoutes(adapters, authMiddleware, options = {}) {
  const maxFileSize = Number(options.maxUploadBytes) || MAX_UPLOAD_BYTES;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxFileSize },
  });
  const router = express.Router();
  router.use(authMiddleware.authenticate);

  router.get(
    "/course/:courseId",
    asyncHandler(async (req, res) => {
      const materials = await materialService.listMaterials(
        req.params.courseId,
        req.user,
        adapters.repos
      );
      res.json({ materials });
    })
  );

  router.post(
    "/course/:courseId/upload",
    authMiddleware.requireRole("Teacher", "Admin"),
    upload.single("file"),
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const fileName = req.file ? req.file.originalname : body.fileName;
      const isScanned = body.isScanned === true || body.isScanned === "true";
      const simulateFailure =
        process.env.NODE_ENV !== "production" &&
        (body.simulateFailure === true || body.simulateFailure === "true");
      const syncProcess = body.syncProcess === true || body.syncProcess === "true";

      const { material, jobId } = await materialService.uploadAndDispatchMaterial(
        {
          courseId: req.params.courseId,
          topicId: body.topicId,
          fileName,
          fileType: body.fileType,
          mimeType: req.file ? req.file.mimetype : body.mimeType || null,
          isScanned,
          contentText: body.contentText || "",
          buffer: req.file ? req.file.buffer : null,
          pages: Array.isArray(body.pages) ? body.pages : null,
          materialId: body.materialId || null,
          simulateFailure,
          syncProcess,
        },
        req.user,
        adapters
      );

      res.status(202).json({
        material,
        jobId,
      });
    })
  );

  router.patch(
    "/course/:courseId/:materialId/visibility",
    authMiddleware.requireRole("Teacher", "Admin"),
    asyncHandler(async (req, res) => {
      const { active } = req.body || {};
      const updated = await materialService.setMaterialVisibility(
        {
          courseId: req.params.courseId,
          materialId: req.params.materialId,
          active: Boolean(active),
        },
        req.user,
        adapters.repos,
        adapters.indexAdapter
      );
      res.json({ material: updated });
    })
  );

  router.post(
    "/course/:courseId/read",
    asyncHandler(async (req, res) => {
      const body = req.body || {};
      const activity = await materialService.recordMaterialRead(
        {
          courseId: req.params.courseId,
          topicId: body.topicId,
          materialId: body.materialId || null,
        },
        req.user,
        adapters.repos
      );
      res.status(201).json({
        activity,
        deduplicated: Boolean(activity.deduplicated),
      });
    })
  );

  return router;
}

module.exports = { createMaterialRoutes };
