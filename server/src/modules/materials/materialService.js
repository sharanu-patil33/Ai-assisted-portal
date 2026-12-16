// server/src/modules/materials/materialService.js
// Layer 3: Material Management domain service (FR-05, FR-06, ADR-002)

const crypto = require("crypto");
const {
  ValidationError,
  NotFoundError,
} = require("../../models/domainErrors");
const { assertCourseAccess, findTopicInCourse } = require("../courses/courseService");
const analyticsService = require("../analytics/analyticsService");
const {
  sanitizeUploadFileName,
  validateFileSignature,
} = require("../../config/adapters/fileValidation");

const DEFAULT_READ_COOLDOWN_MS = Number(process.env.MATERIAL_READ_COOLDOWN_MS) || 30 * 60 * 1000;

const SUPPORTED_EXTENSIONS = new Set(["PDF", "DOCX", "PPTX", "TXT"]);

const EXT_DEFAULT_MIME = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  PPTX: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  TXT: "text/plain",
};

function inferFileType(fileName, explicitType) {
  if (explicitType && SUPPORTED_EXTENSIONS.has(String(explicitType).toUpperCase())) {
    return String(explicitType).toUpperCase();
  }
  const ext = String(fileName || "").split(".").pop().toUpperCase();
  return ext;
}

async function listMaterials(courseId, user, repos) {
  await assertCourseAccess(courseId, user, repos);
  const includeHidden = user.role === "Teacher" || user.role === "Admin";
  const materials = await repos.materials.listByCourse(courseId, { includeHidden });
  const jobs = await repos.jobs.listByCourse(courseId);

  return materials.map((mat) => {
    const matVer = Number(mat.currentVersion ?? mat.version ?? 1);
    const latestJob = [...jobs]
      .reverse()
      .find((j) => j.materialId === mat.id && Number(j.version) === matVer);
    return {
      ...mat,
      version: matVer,
      job: latestJob || null,
    };
  });
}

async function createOrUpdateMaterial(
  {
    courseId,
    topicId,
    fileName,
    fileType,
    mimeType = null,
    isScanned = false,
    contentText = "",
    buffer = null,
    pages = null,
    materialId = null,
    simulateFailure = false,
  },
  user,
  repos,
  fileStorageAdapter = null
) {
  const course = await assertCourseAccess(courseId, user, repos, {
    requireTeacherOwnership: true,
  });
  if (!topicId || !findTopicInCourse(course, topicId)) {
    throw new ValidationError("A valid topicId belonging to this course is required");
  }
  const safeFileName = sanitizeUploadFileName(fileName);
  const resolvedType = inferFileType(safeFileName, fileType);
  if (!SUPPORTED_EXTENSIONS.has(resolvedType)) {
    throw new ValidationError("Unsupported file type. Allowed formats: PDF, DOCX, PPTX, TXT");
  }
  validateFileSignature({ fileType: resolvedType, mimeType, buffer });

  const resolvedMime = mimeType
    ? String(mimeType).split(";")[0].trim().toLowerCase()
    : EXT_DEFAULT_MIME[resolvedType];
  const generatedKey = crypto.randomUUID();
  const storedPayloadMeta = fileStorageAdapter
    ? await fileStorageAdapter.saveMaterialPayload({
        storageKey: generatedKey,
        buffer,
        contentText,
        pages,
        simulateFailure,
      })
    : {
        storageKey: generatedKey,
        checksumSha256: crypto
          .createHash("sha256")
          .update(
            buffer
              ? Buffer.isBuffer(buffer)
                ? buffer
                : Buffer.from(buffer)
              : Buffer.from(String(contentText || ""), "utf8")
          )
          .digest("hex"),
        sizeBytes: Math.max(
          1,
          buffer
            ? Buffer.byteLength(buffer)
            : Buffer.byteLength(String(contentText || ""), "utf8")
        ),
      };

  const now = new Date().toISOString();
  let material;

  if (materialId) {
    const existing = await repos.materials.findById(materialId, courseId);
    if (!existing) {
      throw new NotFoundError("Material to update not found in this course");
    }
    const nextVersion = (Number(existing.currentVersion ?? existing.version) || 1) + 1;
    const versions = Array.isArray(existing.versions)
      ? [
          ...existing.versions,
          { version: nextVersion, fileName: safeFileName, status: "PENDING", createdAt: now },
        ]
      : undefined;
    material = await repos.materials.update(materialId, courseId, {
      topicId,
      fileName: safeFileName,
      fileType: resolvedType,
      isScanned: Boolean(isScanned),
      ...(repos.driver === "mongo" ? { currentVersion: nextVersion } : { version: nextVersion }),
      status: "PENDING",
      active: true,
      approved: true,
      errorReason: null,
      updatedAt: now,
      ...(versions ? { versions } : {}),
    });
  } else {
    material = await repos.materials.create({
      ...(repos.driver === "mongo" ? {} : { id: `mat-${crypto.randomUUID().slice(0, 12)}` }),
      courseId,
      topicId,
      fileName: safeFileName,
      fileType: resolvedType,
      isScanned: Boolean(isScanned),
      version: 1,
      currentVersion: 1,
      status: "PENDING",
      active: true,
      approved: true,
      chunkCount: 0,
      errorReason: null,
      uploadedBy: user.id,
      createdAt: now,
      updatedAt: now,
      versions: [{ version: 1, fileName: fileName.trim(), status: "PENDING", createdAt: now }],
    });
  }

  const resolvedVersion = Number(material.currentVersion ?? material.version ?? 1);
  if (repos.materialVersions) {
    await repos.materialVersions.create({
      materialId: material.id,
      courseId,
      version: resolvedVersion,
      fileName: material.fileName,
      sourceKind: "upload",
      storageStatus: "available",
      mimeType: resolvedMime,
      sizeBytes: storedPayloadMeta.sizeBytes,
      storageKey: storedPayloadMeta.storageKey,
      checksumSha256: storedPayloadMeta.checksumSha256,
      status: "PENDING",
      errorReason: null,
      uploadedBy: user.id,
      createdAt: now,
    });
  }

  const job = await repos.jobs.create({
    ...(repos.driver === "mongo" ? {} : { id: `job-${crypto.randomUUID().slice(0, 12)}` }),
    courseId,
    materialId: material.id,
    version: resolvedVersion,
    status: "PENDING",
    attempts: 0,
    maxRetries: 3,
    storageKey: storedPayloadMeta.storageKey,
    isScanned: Boolean(material.isScanned),
    fileType: material.fileType,
    nextRunAt: now,
    lockedAt: null,
    errorReason: null,
    payload: {
      materialId: material.id,
      courseId: material.courseId,
      topicId: material.topicId,
      fileName: material.fileName,
      fileType: material.fileType,
      isScanned: material.isScanned,
      version: resolvedVersion,
      contentText,
      buffer,
      pages,
      simulateFailure: Boolean(simulateFailure),
    },
    createdAt: now,
    updatedAt: now,
  });

  await repos.auditLogs.create({
    ...(repos.driver === "mongo" ? {} : { id: `aud-${crypto.randomUUID()}` }),
    action: materialId ? "MATERIAL_VERSION_UPLOADED" : "MATERIAL_UPLOADED",
    actorId: user.id,
    targetId: material.id,
    details: { courseId, topicId, version: resolvedVersion, fileType: resolvedType },
    createdAt: now,
  });

  return { material, job };
}

async function uploadAndDispatchMaterial(
  { syncProcess = false, ...input },
  user,
  adapters
) {
  const { material, job } = await createOrUpdateMaterial(
    input,
    user,
    adapters.repos,
    adapters.fileStorageAdapter
  );

  if (syncProcess) {
    await adapters.jobQueueAdapter.processSync(job.id);
  } else {
    adapters.jobQueueAdapter.enqueue(job.id);
  }

  const latestMaterial = await adapters.repos.materials.findById(
    material.id,
    input.courseId
  );
  return {
    material: latestMaterial || material,
    jobId: job.id,
  };
}

async function setMaterialVisibility({ courseId, materialId, active }, user, repos, indexAdapter) {
  await assertCourseAccess(courseId, user, repos, { requireTeacherOwnership: true });
  const material = await repos.materials.findById(materialId, courseId);
  if (!material) {
    throw new NotFoundError("Material not found in this course");
  }

  const nextActive = Boolean(active);
  const updated = await repos.materials.update(materialId, courseId, {
    active: nextActive,
    updatedAt: new Date().toISOString(),
  });

  if (!nextActive && indexAdapter && typeof indexAdapter.deactivateMaterialChunks === "function") {
    await indexAdapter.deactivateMaterialChunks({ materialId, courseId });
  }

  await repos.auditLogs.create({
    ...(repos.driver === "mongo" ? {} : { id: `aud-${Date.now()}` }),
    action: nextActive ? "MATERIAL_RESTORED" : "MATERIAL_HIDDEN",
    actorId: user.id,
    targetId: materialId,
    details: { courseId, active: nextActive },
    createdAt: new Date().toISOString(),
  });

  return updated;
}

async function recordMaterialRead(
  { courseId, topicId, materialId = null, cooldownMs = DEFAULT_READ_COOLDOWN_MS },
  user,
  repos
) {
  const course = await assertCourseAccess(courseId, user, repos);
  if (!topicId || !findTopicInCourse(course, topicId)) {
    throw new ValidationError("Invalid topicId for course");
  }
  let resolvedMaterialId = null;
  if (materialId) {
    const material = await repos.materials.findById(materialId, courseId);
    if (!material) {
      throw new NotFoundError("Material not found in this course");
    }
    resolvedMaterialId = material.id;
  }

  const effectiveCooldown = Math.max(0, Number(cooldownMs) || 0);
  if (
    effectiveCooldown > 0 &&
    typeof repos.activities.findRecentRead === "function"
  ) {
    const sinceDate = new Date(Date.now() - effectiveCooldown);
    const recent = await repos.activities.findRecentRead({
      studentId: user.id,
      courseId,
      topicId,
      materialId: resolvedMaterialId,
      sinceDate,
    });
    if (recent) {
      return {
        ...recent,
        deduplicated: true,
      };
    }
  }

  const created = await repos.activities.create({
    ...(repos.driver === "mongo" ? {} : { id: `act-${crypto.randomUUID()}` }),
    studentId: user.id,
    courseId,
    topicId,
    ...(resolvedMaterialId ? { materialId: resolvedMaterialId } : {}),
    type: "MATERIAL_READ",
    createdAt: new Date().toISOString(),
  });

  if (user && user.role === "Student") {
    await analyticsService.syncTopicMastery(course, user.id, topicId, repos);
  }

  return {
    ...created,
    deduplicated: false,
  };
}

module.exports = {
  listMaterials,
  createOrUpdateMaterial,
  uploadAndDispatchMaterial,
  setMaterialVisibility,
  recordMaterialRead,
};

