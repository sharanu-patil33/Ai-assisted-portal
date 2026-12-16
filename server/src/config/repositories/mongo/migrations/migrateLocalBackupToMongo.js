// server/src/config/repositories/mongo/migrations/migrateLocalBackupToMongo.js
// Stage 3C: Repeatable, Idempotent LocalStore Backup -> MongoDB Migration Utility
// Strictly preserves approved Decisions 1-4 (deterministic IDs, AI_GENERATOR -> null,
// metadata-only material_versions, incomplete quiz_attempts answer snapshots).

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");

const { loadEnvFile } = require("../../../env");
const { connectToMongo, disconnectFromMongo } = require("../../../mongoConnection");
const {
  User,
  Course,
  Enrolment,
  Material,
  MaterialVersion,
  MaterialChunk,
  IngestionJob,
  Conversation,
  Message,
  Question,
  QuizAttempt,
  Activity,
  MasteryRecord,
  Recommendation,
  Notification,
  Feedback,
  AuditLog,
  ensureApprovedIndexes,
} = require("../models");
const { createMongoRepositories } = require("../index");
const { buildDeterministicIdRegistry } = require("./deterministicIds");
const {
  ValidationError,
  ConflictError,
  InfrastructureError,
} = require("../../../../models/domainErrors");

const ROOT_DIR = path.resolve(__dirname, "../../../../../..");
const DEFAULT_BACKUP_PATH = path.join(
  ROOT_DIR,
  "server",
  "backups",
  "store-data.2026-12-16T09-21-44-923Z.bak.json"
);
const DEFAULT_BACKUP_SHA256 =
  "a0e098bc80763a60e766dc7ef2b9df08749bdae28bba71eb1e329adf4ab14a59";
const DEFAULT_MANIFEST_PATH = path.join(
  ROOT_DIR,
  "docs",
  "engineering",
  "phase-3-migration-manifest.json"
);
const DEFAULT_ID_MAP_PATH = path.join(
  ROOT_DIR,
  "docs",
  "engineering",
  "phase-3-id-mapping.json"
);

const BATCH_SIZE = 50;

function readAndVerifyBackup(backupPath = DEFAULT_BACKUP_PATH, expectedSha256 = DEFAULT_BACKUP_SHA256) {
  if (!fs.existsSync(backupPath)) {
    throw new InfrastructureError(`Verified backup file missing: ${backupPath}`, null, 503);
  }
  const rawBuffer = fs.readFileSync(backupPath);
  const actualSha256 = crypto.createHash("sha256").update(rawBuffer).digest("hex");
  if (expectedSha256 && actualSha256 !== expectedSha256) {
    throw new ConflictError(
      `Backup SHA-256 verification failed: expected ${expectedSha256}, got ${actualSha256}`
    );
  }
  const data = JSON.parse(rawBuffer.toString("utf8"));
  if (!data || !Array.isArray(data.users) || !Array.isArray(data.courses)) {
    throw new ValidationError("Backup JSON does not match expected LocalStore structure");
  }
  return { data, actualSha256, sizeBytes: rawBuffer.length };
}

async function processInBatches(items, handler, batchSize = BATCH_SIZE) {
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    for (const item of slice) {
      await handler(item);
    }
  }
}

async function upsertIdempotent({
  collectionName,
  targetId,
  findExisting,
  detectConflict,
  insertRecord,
  stats,
}) {
  const existing = await findExisting();
  if (existing) {
    const conflictReason = detectConflict ? detectConflict(existing) : null;
    if (conflictReason) {
      stats.failed.push({ collectionName, targetId, reason: conflictReason });
      throw new ConflictError(
        `Conflicting target record in "${collectionName}" for ${targetId}: ${conflictReason}`
      );
    }
    stats.skippedExisting += 1;
    return { status: "skipped", doc: existing };
  }
  const created = await insertRecord();
  stats.inserted += 1;
  return { status: "inserted", doc: created };
}

async function migrateFromBackup({
  backupPath = DEFAULT_BACKUP_PATH,
  expectedSha256 = DEFAULT_BACKUP_SHA256,
  manifestPath = DEFAULT_MANIFEST_PATH,
  idMapPath = DEFAULT_ID_MAP_PATH,
  writeReports = true,
} = {}) {
  const startTimeUtc = new Date().toISOString();
  const { data, actualSha256, sizeBytes } = readAndVerifyBackup(backupPath, expectedSha256);

  if (mongoose.connection.readyState !== 1) {
    throw new InfrastructureError("MongoDB must be connected before running migration", null, 503);
  }

  await ensureApprovedIndexes();
  const idMap = buildDeterministicIdRegistry(data);
  const repos = createMongoRepositories();

  const perCollectionStatus = {};
  const failedRecords = [];
  const auditNotes = [];

  function initStat(collectionName, expectedSourceCount) {
    perCollectionStatus[collectionName] = {
      expectedSourceCount,
      inserted: 0,
      skippedExisting: 0,
      failed: [],
      status: "IN_PROGRESS",
    };
    return perCollectionStatus[collectionName];
  }

  // 1. users
  {
    const src = data.users || [];
    const st = initStat("users", src.length);
    await processInBatches(src, async (u) => {
      const targetId = idMap.get("users", u.id);
      await upsertIdempotent({
        collectionName: "users",
        targetId,
        stats: st,
        findExisting: () => User.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          ex.email !== String(u.email).trim().toLowerCase()
            ? `Email mismatch (${ex.email} vs ${u.email})`
            : null,
        insertRecord: () =>
          repos.users.create({
            id: targetId,
            name: u.name,
            email: u.email,
            role: u.role,
            passwordHash: u.passwordHash,
            active: u.active,
            tokenVersion: u.tokenVersion,
            createdAt: u.createdAt,
            updatedAt: u.createdAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 2. courses (embedded units[].topics[] normalized cleanly)
  {
    const src = data.courses || [];
    const st = initStat("courses", src.length);
    await processInBatches(src, async (c) => {
      const targetId = idMap.get("courses", c.id);
      const teacherId = idMap.get("users", c.teacherId);
      await upsertIdempotent({
        collectionName: "courses",
        targetId,
        stats: st,
        findExisting: () => Course.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          ex.code !== String(c.code).trim().toUpperCase()
            ? `Code mismatch (${ex.code} vs ${c.code})`
            : null,
        insertRecord: () =>
          repos.courses.create({
            id: targetId,
            code: c.code,
            title: c.title,
            description: c.description || "",
            teacherId,
            units: c.units || [],
            createdAt: c.createdAt,
            updatedAt: c.createdAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 3. enrolments
  {
    const src = data.enrolments || [];
    const st = initStat("enrolments", src.length);
    await processInBatches(src, async (e) => {
      const targetId = idMap.get("enrolments", e.id);
      const courseId = idMap.get("courses", e.courseId);
      const studentId = idMap.get("users", e.studentId);
      await upsertIdempotent({
        collectionName: "enrolments",
        targetId,
        stats: st,
        findExisting: () => Enrolment.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.courseId) !== courseId || String(ex.studentId) !== studentId
            ? "Course/student mismatch on existing enrolment"
            : null,
        insertRecord: () =>
          repos.enrolments.create({
            id: targetId,
            courseId,
            studentId,
            enrolledAt: e.enrolledAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 4. materials
  {
    const src = data.materials || [];
    const st = initStat("materials", src.length);
    await processInBatches(src, async (m) => {
      const targetId = idMap.get("materials", m.id);
      const courseId = idMap.get("courses", m.courseId);
      const uploadedBy = idMap.get("users", m.uploadedBy);
      await upsertIdempotent({
        collectionName: "materials",
        targetId,
        stats: st,
        findExisting: () => Material.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.courseId) !== courseId || ex.fileName !== m.fileName
            ? "Existing material metadata conflicts with backup"
            : null,
        insertRecord: () =>
          repos.materials.create({
            id: targetId,
            courseId,
            topicId: m.topicId,
            fileName: m.fileName,
            fileType: m.fileType,
            isScanned: Boolean(m.isScanned),
            currentVersion: Number(m.version || 1),
            status: m.status || "INDEXED",
            active: m.active !== false,
            approved: m.approved !== false,
            chunkCount: Number(m.chunkCount || 0),
            errorReason: m.errorReason || null,
            uploadedBy,
            createdAt: m.createdAt,
            updatedAt: m.updatedAt || m.createdAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 5. material_versions (Decision 3: legacy_seed_without_binary + storageStatus="missing", zero fabricated binary fields)
  {
    const versionRows = [];
    for (const m of data.materials || []) {
      for (const v of m.versions || []) {
        versionRows.push({ parent: m, ver: v });
      }
    }
    const st = initStat("material_versions", versionRows.length);
    await processInBatches(versionRows, async ({ parent, ver }) => {
      const targetId = idMap.get("material_versions", `${parent.id}:v${ver.version}`);
      const materialId = idMap.get("materials", parent.id);
      const courseId = idMap.get("courses", parent.courseId);
      const uploadedBy = idMap.get("users", parent.uploadedBy);
      await upsertIdempotent({
        collectionName: "material_versions",
        targetId,
        stats: st,
        findExisting: () => MaterialVersion.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.materialId) !== materialId ||
          Number(ex.version) !== Number(ver.version) ||
          ex.sourceKind !== "legacy_seed_without_binary"
            ? "Conflicting material_version record found"
            : null,
        insertRecord: () =>
          repos.materialVersions.create({
            id: targetId,
            materialId,
            courseId,
            version: Number(ver.version),
            fileName: ver.fileName || parent.fileName,
            sourceKind: "legacy_seed_without_binary",
            storageStatus: "missing",
            mimeType: null,
            sizeBytes: null,
            storageKey: null,
            checksumSha256: null,
            status: ver.status || parent.status || "INDEXED",
            errorReason: null,
            uploadedBy,
            createdAt: ver.createdAt || parent.createdAt,
          }),
      });
    });
    auditNotes.push(
      `Decision 3: Migrated ${versionRows.length} seed material_versions as sourceKind='legacy_seed_without_binary', storageStatus='missing' with null binary fields.`
    );
    st.status = "SUCCESS";
  }

  // 6. material_chunks
  {
    const src = data.chunks || [];
    const st = initStat("material_chunks", src.length);
    await processInBatches(src, async (ch) => {
      const targetId = idMap.get("material_chunks", ch.chunkId);
      const courseId = idMap.get("courses", ch.courseId);
      const materialId = idMap.get("materials", ch.materialId);
      await upsertIdempotent({
        collectionName: "material_chunks",
        targetId,
        stats: st,
        findExisting: () =>
          MaterialChunk.findOne({ $or: [{ _id: targetId }, { chunkId: ch.chunkId }] })
            .lean()
            .exec(),
        detectConflict: (ex) =>
          String(ex._id) !== targetId || String(ex.courseId) !== courseId
            ? "Conflicting material_chunk identity/courseId found"
            : null,
        insertRecord: async () => {
          const [created] = await MaterialChunk.create([
            {
              _id: new mongoose.Types.ObjectId(targetId),
              chunkId: ch.chunkId,
              courseId: new mongoose.Types.ObjectId(courseId),
              topicId: ch.topicId,
              materialId: new mongoose.Types.ObjectId(materialId),
              fileName: ch.fileName,
              version: Number(ch.version),
              pageNumber: Number(ch.pageNumber),
              active: ch.active !== false,
              approved: ch.approved !== false,
              text: ch.text,
            },
          ]);
          return created;
        },
      });
    });
    st.status = "SUCCESS";
  }

  // 7. questions (Decision 2: AI_GENERATOR -> createdBy null/omitted)
  {
    const src = data.questions || [];
    const st = initStat("questions", src.length);
    await processInBatches(src, async (q) => {
      const targetId = idMap.get("questions", q.id);
      const courseId = idMap.get("courses", q.courseId);
      let resolvedCreatedBy = null;
      if (q.createdBy === "AI_GENERATOR") {
        auditNotes.push(
          `Decision 2: Preserved legacy question "${q.id}" without false attribution (source createdBy="AI_GENERATOR" -> omitted/null).`
        );
      } else if (q.createdBy) {
        resolvedCreatedBy = idMap.get("users", q.createdBy);
      }

      await upsertIdempotent({
        collectionName: "questions",
        targetId,
        stats: st,
        findExisting: () => Question.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.courseId) !== courseId || ex.prompt !== q.prompt
            ? "Question prompt/course conflict"
            : null,
        insertRecord: () =>
          repos.questions.create({
            id: targetId,
            courseId,
            topicId: q.topicId,
            prompt: q.prompt,
            options: q.options,
            correctIndex: Number(q.correctIndex),
            explanation: q.explanation,
            difficulty: q.difficulty,
            status: q.status,
            sourceFile: q.sourceFile,
            sourcePage: Number(q.sourcePage),
            createdBy: resolvedCreatedBy,
            reviewedBy: q.reviewedBy ? idMap.get("users", q.reviewedBy) : null,
            reviewedAt: q.reviewedAt || null,
            createdAt: q.createdAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 8. quiz_attempts (Decision 4: legacy_incomplete answer snapshots without reconstructing missing fields)
  {
    const src = data.quizAttempts || [];
    const st = initStat("quiz_attempts", src.length);
    await processInBatches(src, async (att) => {
      const targetId = idMap.get("quiz_attempts", att.id);
      const courseId = idMap.get("courses", att.courseId);
      const studentId = idMap.get("users", att.studentId);
      const mappedAnswers = (att.answers || []).map((a) => ({
        questionId: idMap.get("questions", a.questionId),
        snapshotStatus: "legacy_incomplete",
        selectedIndex: Number(a.selectedIndex),
        correctIndex: Number(a.correctIndex),
        isCorrect: Boolean(a.isCorrect),
      }));

      await upsertIdempotent({
        collectionName: "quiz_attempts",
        targetId,
        stats: st,
        findExisting: () => QuizAttempt.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.courseId) !== courseId || String(ex.studentId) !== studentId
            ? "Quiz attempt course/student mismatch"
            : null,
        insertRecord: () =>
          repos.attempts.create({
            id: targetId,
            clientAttemptId: att.clientAttemptId || null,
            courseId,
            topicId: att.topicId || null,
            studentId,
            difficulty: att.difficulty,
            totalQuestions: Number(att.totalQuestions),
            correctCount: Number(att.correctCount),
            scorePercent: Number(att.scorePercent),
            timeTakenSec: Number(att.timeTakenSec || 0),
            answers: mappedAnswers,
            submittedAt: att.submittedAt,
          }),
      });
    });
    auditNotes.push(
      `Decision 4: Migrated ${src.length} legacy quiz_attempts with answers[].snapshotStatus='legacy_incomplete' without reconstructing unavailable prompt/options/explanation/sourcePage.`
    );
    st.status = "SUCCESS";
  }

  // 9. activities
  {
    const src = data.activities || [];
    const st = initStat("activities", src.length);
    await processInBatches(src, async (act) => {
      const targetId = idMap.get("activities", act.id);
      const studentId = idMap.get("users", act.studentId);
      const courseId = idMap.get("courses", act.courseId);
      await upsertIdempotent({
        collectionName: "activities",
        targetId,
        stats: st,
        findExisting: () => Activity.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.studentId) !== studentId || ex.type !== act.type
            ? "Activity student/type mismatch"
            : null,
        insertRecord: () =>
          repos.activities.create({
            id: targetId,
            studentId,
            courseId,
            topicId: act.topicId,
            type: act.type,
            scorePercent: act.scorePercent,
            question: act.question,
            createdAt: act.createdAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 10. feedback
  {
    const src = data.feedback || [];
    const st = initStat("feedback", src.length);
    await processInBatches(src, async (fb) => {
      const targetId = idMap.get("feedback", fb.id);
      const courseId = idMap.get("courses", fb.courseId);
      const studentId = idMap.get("users", fb.studentId);
      await upsertIdempotent({
        collectionName: "feedback",
        targetId,
        stats: st,
        findExisting: () => Feedback.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.courseId) !== courseId || ex.targetId !== fb.targetId
            ? "Feedback course/target mismatch"
            : null,
        insertRecord: () =>
          repos.feedback.create({
            id: targetId,
            courseId,
            targetType: fb.targetType,
            targetId: fb.targetId,
            studentId,
            rating: fb.rating,
            reason: fb.reason || "",
            excerpt: fb.excerpt || "",
            status: fb.status,
            teacherNote: fb.teacherNote || "",
            reviewedBy: fb.reviewedBy ? idMap.get("users", fb.reviewedBy) : null,
            createdAt: fb.createdAt,
            reviewedAt: fb.reviewedAt || null,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // 11. notifications
  {
    const src = data.notifications || [];
    const st = initStat("notifications", src.length);
    await processInBatches(src, async (n) => {
      const targetId = idMap.get("notifications", n.id);
      const userId = idMap.get("users", n.userId);
      const courseId = idMap.get("courses", n.courseId);
      await upsertIdempotent({
        collectionName: "notifications",
        targetId,
        stats: st,
        findExisting: () => Notification.findById(targetId).lean().exec(),
        detectConflict: (ex) =>
          String(ex.userId) !== userId || ex.title !== n.title
            ? "Notification user/title mismatch"
            : null,
        insertRecord: () =>
          repos.notifications.create({
            id: targetId,
            userId,
            courseId,
            topicId: n.topicId || undefined,
            type: n.type,
            title: n.title,
            message: n.message,
            read: Boolean(n.read),
            createdAt: n.createdAt,
          }),
      });
    });
    st.status = "SUCCESS";
  }

  // Empty source / Mongo-only collections (zero artificial records created)
  for (const [emptyCol, model] of [
    ["ingestion_jobs", IngestionJob],
    ["conversations", Conversation],
    ["messages", Message],
    ["mastery_records", MasteryRecord],
    ["recommendations", Recommendation],
    ["audit_logs", AuditLog],
  ]) {
    const existingCount = await model.countDocuments();
    perCollectionStatus[emptyCol] = {
      expectedSourceCount: 0,
      inserted: 0,
      skippedExisting: existingCount,
      failed: [],
      status: existingCount === 0 ? "SUCCESS" : "EXISTING_DATA_DETECTED",
    };
  }

  const endTimeUtc = new Date().toISOString();
  const idMapPayload = idMap.toJSON();
  const manifestPayload = {
    migrationId: "mig-20261216T092144Z-local-to-mongo",
    status: failedRecords.length === 0 ? "MIGRATED_AWAITING_PARITY" : "FAILED",
    source: {
      driver: "local",
      filePath: "server/src/config/store-data.json",
    },
    backup: {
      filePath: path.relative(ROOT_DIR, backupPath).replace(/\\/g, "/"),
      sizeBytes,
      sha256: actualSha256,
      checksumMatch: true,
      gitignored: true,
    },
    target: {
      driver: "mongo",
      database: mongoose.connection.name || "ai_personalized_learning",
      host: `${mongoose.connection.host}:${mongoose.connection.port}`,
      replicaSet: "rs0",
    },
    startTimeUtc,
    endTimeUtc,
    perCollectionStatus,
    legacyDecisionsApplied: auditNotes,
    failedRecords,
  };

  if (writeReports) {
    fs.writeFileSync(idMapPath, JSON.stringify(idMapPayload, null, 2), "utf8");
    fs.writeFileSync(manifestPath, JSON.stringify(manifestPayload, null, 2), "utf8");
  }

  return { manifest: manifestPayload, idMapping: idMapPayload };
}

if (require.main === module) {
  (async () => {
    loadEnvFile();
    await connectToMongo();
    try {
      const { manifest } = await migrateFromBackup();
      console.log(
        JSON.stringify(
          {
            migrationId: manifest.migrationId,
            status: manifest.status,
            perCollectionStatus: manifest.perCollectionStatus,
          },
          null,
          2
        )
      );
    } finally {
      await disconnectFromMongo();
    }
  })().catch((err) => {
    console.error("[Migration Error]", err.message);
    process.exit(1);
  });
}

module.exports = {
  readAndVerifyBackup,
  migrateFromBackup,
  DEFAULT_BACKUP_PATH,
  DEFAULT_BACKUP_SHA256,
  DEFAULT_MANIFEST_PATH,
  DEFAULT_ID_MAP_PATH,
};
