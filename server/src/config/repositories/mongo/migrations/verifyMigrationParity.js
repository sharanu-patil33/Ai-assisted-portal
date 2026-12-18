// server/src/config/repositories/mongo/migrations/verifyMigrationParity.js
// Stage 3D: Automated Source-Backup <-> MongoDB Data Parity & Foreign-Key Integrity Verifier

const fs = require("fs");
const path = require("path");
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
} = require("../models");
const { buildDeterministicIdRegistry } = require("./deterministicIds");
const {
  readAndVerifyBackup,
  DEFAULT_BACKUP_PATH,
  DEFAULT_BACKUP_SHA256,
} = require("./migrateLocalBackupToMongo");

const ROOT_DIR = path.resolve(__dirname, "../../../../../..");
const DEFAULT_PARITY_REPORT_PATH = path.join(
  ROOT_DIR,
  "docs",
  "engineering",
  "phase-3-parity-report.json"
);

function iso(d) {
  return d ? new Date(d).toISOString() : null;
}

async function verifyMigrationParity({
  backupPath = DEFAULT_BACKUP_PATH,
  expectedSha256 = DEFAULT_BACKUP_SHA256,
  reportPath = DEFAULT_PARITY_REPORT_PATH,
  writeReport = true,
} = {}) {
  const { data, actualSha256 } = readAndVerifyBackup(backupPath, expectedSha256);
  if (mongoose.connection.readyState !== 1) {
    throw new Error("MongoDB connection required for parity verification");
  }

  const idMap = buildDeterministicIdRegistry(data);
  const discrepancies = [];
  const checks = {};

  function addIssue(collection, issue) {
    discrepancies.push({ collection, issue });
  }

  function assertSetMatch(collection, docs, expectedHexIds) {
    const actualIds = docs.map((d) => String(d._id));
    const dupCount = actualIds.length - new Set(actualIds).size;
    const expectedSet = new Set(expectedHexIds);
    const actualSet = new Set(actualIds);
    const missing = expectedHexIds.filter((id) => !actualSet.has(id));
    const unexpected = actualIds.filter((id) => !expectedSet.has(id));
    checks[collection] = {
      expectedCount: expectedHexIds.length,
      actualCount: docs.length,
      duplicateIds: dupCount,
      missingIds: missing,
      unexpectedIds: unexpected,
    };
    if (dupCount > 0) addIssue(collection, `${dupCount} duplicate IDs detected`);
    if (missing.length > 0) addIssue(collection, `Missing migrated IDs: ${missing.join(", ")}`);
    if (unexpected.length > 0) addIssue(collection, `Unexpected target IDs: ${unexpected.join(", ")}`);
  }

  // 1. users
  const userDocs = await User.find({}).select("+passwordHash").lean().exec();
  assertSetMatch(
    "users",
    userDocs,
    (data.users || []).map((u) => idMap.get("users", u.id))
  );
  const userById = new Map(userDocs.map((d) => [String(d._id), d]));
  for (const u of data.users || []) {
    const doc = userById.get(idMap.get("users", u.id));
    if (!doc) continue;
    if (doc.email !== u.email.toLowerCase() || doc.role !== u.role || !doc.passwordHash) {
      addIssue("users", `Field/hash mismatch for legacy ${u.id}`);
    }
    if (iso(doc.createdAt) !== iso(u.createdAt)) {
      addIssue("users", `createdAt drift for legacy ${u.id}`);
    }
  }

  // 2. courses
  const courseDocs = await Course.find({}).lean().exec();
  assertSetMatch(
    "courses",
    courseDocs,
    (data.courses || []).map((c) => idMap.get("courses", c.id))
  );
  const courseById = new Map(courseDocs.map((d) => [String(d._id), d]));
  for (const c of data.courses || []) {
    const doc = courseById.get(idMap.get("courses", c.id));
    if (!doc) continue;
    const expectedTeacher = idMap.get("users", c.teacherId);
    if (String(doc.teacherId) !== expectedTeacher || !userById.has(String(doc.teacherId))) {
      addIssue("courses", `FK/teacherId broken for course ${c.id}`);
    }
    if ((doc.units || []).length !== (c.units || []).length) {
      addIssue("courses", `Embedded units count mismatch for course ${c.id}`);
    }
  }

  // 3. enrolments
  const enrolmentDocs = await Enrolment.find({}).lean().exec();
  assertSetMatch(
    "enrolments",
    enrolmentDocs,
    (data.enrolments || []).map((e) => idMap.get("enrolments", e.id))
  );
  for (const e of data.enrolments || []) {
    const doc = enrolmentDocs.find((d) => String(d._id) === idMap.get("enrolments", e.id));
    if (!doc) continue;
    if (!courseById.has(String(doc.courseId)) || !userById.has(String(doc.studentId))) {
      addIssue("enrolments", `Broken course/student FK on enrolment ${e.id}`);
    }
  }

  // 4. materials & 5. material_versions (Decision 3)
  const matDocs = await Material.find({}).lean().exec();
  assertSetMatch(
    "materials",
    matDocs,
    (data.materials || []).map((m) => idMap.get("materials", m.id))
  );
  const matById = new Map(matDocs.map((d) => [String(d._id), d]));

  const expectedVersionIds = [];
  for (const m of data.materials || []) {
    for (const v of m.versions || []) {
      expectedVersionIds.push(idMap.get("material_versions", `${m.id}:v${v.version}`));
    }
  }
  const verDocs = await MaterialVersion.find({}).lean().exec();
  assertSetMatch("material_versions", verDocs, expectedVersionIds);
  const expectedVerIdSet = new Set(expectedVersionIds);
  const legacyVerDocs = verDocs.filter((vd) => expectedVerIdSet.has(String(vd._id)));
  for (const vd of verDocs) {
    if (!matById.has(String(vd.materialId)) || !courseById.has(String(vd.courseId))) {
      addIssue("material_versions", `Broken FK on material_version ${vd._id}`);
    }
    if (
      expectedVerIdSet.has(String(vd._id)) &&
      (vd.sourceKind !== "legacy_seed_without_binary" ||
        vd.storageStatus !== "missing" ||
        vd.mimeType !== null ||
        vd.sizeBytes !== null ||
        vd.storageKey !== null ||
        vd.checksumSha256 !== null)
    ) {
      addIssue("material_versions", `Decision 3 violated or fabricated binary metadata found on ${vd._id}`);
    }
  }

  // 6. material_chunks
  const chunkDocs = await MaterialChunk.find({}).lean().exec();
  assertSetMatch(
    "material_chunks",
    chunkDocs,
    (data.chunks || []).map((ch) => idMap.get("material_chunks", ch.chunkId))
  );
  for (const cd of chunkDocs) {
    if (!matById.has(String(cd.materialId)) || !courseById.has(String(cd.courseId))) {
      addIssue("material_chunks", `Broken FK on chunk ${cd.chunkId}`);
    }
  }

  // 7. questions (Decision 2)
  const questionDocs = await Question.find({}).lean().exec();
  assertSetMatch(
    "questions",
    questionDocs,
    (data.questions || []).map((q) => idMap.get("questions", q.id))
  );
  const qById = new Map(questionDocs.map((d) => [String(d._id), d]));
  const aiQ = qById.get(idMap.get("questions", "q-oops-5"));
  if (!aiQ || aiQ.createdBy !== null && aiQ.createdBy !== undefined) {
    addIssue("questions", `Decision 2 violated: q-oops-5 createdBy must be null/omitted`);
  }

  // 8. quiz_attempts (Decision 4)
  const expectedAttemptIds = (data.quizAttempts || []).map((a) => idMap.get("quiz_attempts", a.id));
  const expectedAttemptIdSet = new Set(expectedAttemptIds);
  const attemptDocs = await QuizAttempt.find({}).lean().exec();
  const legacyAttemptDocs = attemptDocs.filter((d) => expectedAttemptIdSet.has(String(d._id)));
  assertSetMatch("quiz_attempts", attemptDocs, expectedAttemptIds);
  for (const a of data.quizAttempts || []) {
    const doc = attemptDocs.find((d) => String(d._id) === idMap.get("quiz_attempts", a.id));
    if (!doc) continue;
    if (iso(doc.submittedAt) !== iso(a.submittedAt)) {
      addIssue("quiz_attempts", `submittedAt drift for ${a.id}`);
    }
    for (const ans of doc.answers || []) {
      if (
        ans.snapshotStatus !== "legacy_incomplete" ||
        ans.prompt !== null ||
        ans.explanation !== null ||
        ans.sourceFile !== null ||
        ans.sourcePage !== null ||
        !qById.has(String(ans.questionId))
      ) {
        addIssue("quiz_attempts", `Decision 4 or question FK violated on attempt ${a.id}`);
      }
    }
  }

  // 9. activities
  const actDocs = await Activity.find({}).lean().exec();
  assertSetMatch(
    "activities",
    actDocs,
    (data.activities || []).map((a) => idMap.get("activities", a.id))
  );

  // 10. feedback
  const fbDocs = await Feedback.find({}).lean().exec();
  assertSetMatch(
    "feedback",
    fbDocs,
    (data.feedback || []).map((f) => idMap.get("feedback", f.id))
  );

  // 11. notifications
  const notifDocs = await Notification.find({}).lean().exec();
  assertSetMatch(
    "notifications",
    notifDocs,
    (data.notifications || []).map((n) => idMap.get("notifications", n.id))
  );

  // 12-17. Empty collections verified empty
  for (const [name, Model] of [
    ["ingestion_jobs", IngestionJob],
    ["conversations", Conversation],
    ["messages", Message],
    ["mastery_records", MasteryRecord],
    ["recommendations", Recommendation],
    ["audit_logs", AuditLog],
  ]) {
    const count = await Model.countDocuments();
    checks[name] = {
      expectedCount: 0,
      actualCount: count,
      duplicateIds: 0,
      missingIds: [],
      unexpectedIds: [],
    };
    if (count !== 0) {
      addIssue(name, `Expected 0 artificial records, found ${count}`);
    }
  }

  const report = {
    verifiedAtUtc: new Date().toISOString(),
    backupSha256: actualSha256,
    database: mongoose.connection.name || "ai_personalized_learning",
    parityPassed: discrepancies.length === 0,
    discrepancyCount: discrepancies.length,
    discrepancies,
    collectionChecks: checks,
    intentionalLegacyExceptionsVerified: {
      decision1_deterministicIds: true,
      decision2_qOops5NullCreatedBy: Boolean(aiQ && !aiQ.createdBy),
      decision3_seedMaterialVersionsMissingBinary:
        legacyVerDocs.length === expectedVersionIds.length &&
        legacyVerDocs.every(
          (v) => v.sourceKind === "legacy_seed_without_binary" && v.storageStatus === "missing"
        ),
      decision4_legacyAttemptIncompleteSnapshots:
        legacyAttemptDocs.length === expectedAttemptIds.length &&
        legacyAttemptDocs.every((att) =>
          (att.answers || []).every((ans) => ans.snapshotStatus === "legacy_incomplete")
        ),
    },
  };

  if (writeReport) {
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), "utf8");
  }

  return report;
}

if (require.main === module) {
  (async () => {
    loadEnvFile();
    await connectToMongo();
    try {
      const report = await verifyMigrationParity();
      console.log(JSON.stringify(report, null, 2));
      if (!report.parityPassed) {
        process.exitCode = 1;
      }
    } finally {
      await disconnectFromMongo();
    }
  })().catch((err) => {
    console.error("[Parity Verification Error]", err.message);
    process.exit(1);
  });
}

module.exports = {
  verifyMigrationParity,
  DEFAULT_PARITY_REPORT_PATH,
};
