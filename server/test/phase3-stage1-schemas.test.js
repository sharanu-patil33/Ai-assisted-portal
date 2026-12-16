const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { loadEnvFile } = require("../src/config/env");
const { connectToMongo, disconnectFromMongo } = require("../src/config/mongoConnection");
const { compileModel } = require("../src/config/repositories/mongo/models/modelHelper");
const models = require("../src/config/repositories/mongo/models");

const {
  ALL_MODELS,
  APPROVED_NON_TTL_INDEX_COUNT,
  ensureApprovedIndexes,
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
} = models;

test("Phase 3 Stage 1: Exact 17 physical collections, 31 approved non-TTL indexes, zero TTL, and overwrite guard", () => {
  const expectedCollections = [
    "users",
    "courses",
    "enrolments",
    "materials",
    "material_versions",
    "material_chunks",
    "ingestion_jobs",
    "conversations",
    "messages",
    "questions",
    "quiz_attempts",
    "activities",
    "mastery_records",
    "recommendations",
    "notifications",
    "feedback",
    "audit_logs",
  ];

  assert.equal(ALL_MODELS.length, 17);
  assert.deepEqual(
    ALL_MODELS.map((m) => m.collection.name),
    expectedCollections
  );

  // Duplicate model compilation guard returns exact existing model
  const recompiledUser = compileModel("User", User.schema);
  assert.equal(recompiledUser, User);

  // Count declared schema indexes and confirm zero expireAfterSeconds (TTL disabled)
  let totalDeclaredIndexes = 0;
  for (const Model of ALL_MODELS) {
    const idxList = Model.schema.indexes();
    totalDeclaredIndexes += idxList.length;
    for (const [_spec, opts] of idxList) {
      assert.equal(
        opts.expireAfterSeconds,
        undefined,
        `TTL expireAfterSeconds must NOT be active on ${Model.collection.name}`
      );
    }
  }
  assert.equal(totalDeclaredIndexes, APPROVED_NON_TTL_INDEX_COUNT);
});

test("Phase 3 Stage 1: Schema validation, defaults, embedded structures, security serialization & SG-03 deferral", async () => {
  // 1. User defaults & passwordHash stripping in serialization
  const userDoc = new User({
    name: "Aarav",
    email: "  AARAV@EDU.LOCAL ",
    role: "Student",
    passwordHash: "salt123:hash456",
  });
  await userDoc.validate();
  assert.equal(userDoc.email, "aarav@edu.local");
  assert.equal(userDoc.active, true);
  assert.equal(userDoc.tokenVersion, 1);
  assert.equal(userDoc.toJSON().passwordHash, undefined);
  assert.equal(userDoc.toObject().passwordHash, undefined);

  // Invalid role enum rejected
  const badRoleUser = new User({
    name: "Bad",
    email: "bad@edu.local",
    role: "SuperAdmin",
    passwordHash: "x:y",
  });
  await assert.rejects(() => badRoleUser.validate());

  // 2. Course embeds units[].topics[] with _id: false, canonical unitId/topicId, and duplicate topicId check
  const courseId = new mongoose.Types.ObjectId();
  const teacherId = new mongoose.Types.ObjectId();
  const validCourse = new Course({
    _id: courseId,
    code: "cs201",
    title: "Object-Oriented Programming",
    teacherId,
    units: [
      {
        unitId: "u-1",
        title: "Unit 1",
        order: 1,
        topics: [
          { topicId: "t-1", title: "Classes", order: 1 },
          { topicId: "t-2", title: "Interfaces", order: 2, prerequisiteTopicIds: ["t-1"] },
        ],
      },
    ],
  });
  await validCourse.validate();
  assert.equal(validCourse.code, "CS201");
  assert.equal(validCourse.units[0].toObject()._id, undefined);
  assert.equal(validCourse.units[0].topics[0].toObject()._id, undefined);

  const dupTopicCourse = new Course({
    code: "CS202",
    title: "Duplicate Topic Check",
    teacherId,
    units: [
      { unitId: "u-1", title: "U1", order: 1, topics: [{ topicId: "t-dup", title: "A", order: 1 }] },
      { unitId: "u-2", title: "U2", order: 2, topics: [{ topicId: "t-dup", title: "B", order: 1 }] },
    ],
  });
  await assert.rejects(() => dupTopicCourse.validate());

  // 3. Question options count (4) & integer correctIndex (0..3)
  const badQuestion = new Question({
    courseId,
    topicId: "t-1",
    prompt: "What is OOP?",
    options: ["Only two", "options"],
    correctIndex: 0,
    explanation: "Exp",
    difficulty: "easy",
    sourceFile: "notes.pdf",
    sourcePage: 1,
  });
  await assert.rejects(() => badQuestion.validate());

  // 4. MaterialVersion does NOT hardcode unresolved SG-03 15MB/20MB cap
  const mvLarge = new MaterialVersion({
    materialId: new mongoose.Types.ObjectId(),
    courseId,
    version: 1,
    fileName: "large.pdf",
    mimeType: "application/pdf",
    sizeBytes: 25 * 1024 * 1024,
    storageKey: "uuid-key-1",
    checksumSha256: "abc123",
    uploadedBy: teacherId,
  });
  await mvLarge.validate();

  // 5. QuizAttempt embeds answers[] without _id
  const attempt = new QuizAttempt({
    courseId,
    studentId: new mongoose.Types.ObjectId(),
    difficulty: "medium",
    totalQuestions: 1,
    correctCount: 1,
    scorePercent: 100,
    answers: [
      {
        questionId: new mongoose.Types.ObjectId(),
        topicId: "t-1",
        prompt: "Q?",
        options: ["A", "B", "C", "D"],
        selectedIndex: 0,
        correctIndex: 0,
        isCorrect: true,
        explanation: "Because A.",
        sourceFile: "notes.pdf",
        sourcePage: 2,
        materialVersion: 1,
      },
    ],
  });
  await attempt.validate();
  assert.equal(attempt.answers[0].toObject()._id, undefined);
});

test("Phase 3 Stage 1 Integration: Live rs0 index creation (idempotent), unique constraints, no TTL, & MaterialVersion immutability", async () => {
  loadEnvFile();
  const uri = process.env.MONGODB_URI;
  assert.ok(uri, "MONGODB_URI must be set in server/.env");

  await connectToMongo({ uri });
  const testTag = `stage1-${Date.now()}`;
  const createdUserIds = [];
  const createdCourseIds = [];
  const createdMaterialIds = [];
  const createdVersionIds = [];
  const createdAttemptIds = [];

  try {
    // Sync partialFilterExpression replacement cleanly if prior sparse index exists on quiz_attempts/notifications
    await QuizAttempt.syncIndexes();
    await Notification.syncIndexes();
    // 1. Idempotent creation of all approved non-TTL indexes across all 17 collections
    await ensureApprovedIndexes();
    await ensureApprovedIndexes();

    const db = mongoose.connection.db;
    for (const Model of ALL_MODELS) {
      const dbIndexes = await db.collection(Model.collection.name).indexes();
      for (const idx of dbIndexes) {
        assert.equal(
          idx.expireAfterSeconds,
          undefined,
          `Live MongoDB index ${idx.name} on ${Model.collection.name} must not have TTL`
        );
      }
    }

    // 2. User unique email, hidden passwordHash projection, & Course/Enrolment refs
    const teacher = await User.create({
      name: "Stage1 Teacher",
      email: `${testTag}-teacher@edu.local`,
      role: "Teacher",
      passwordHash: "salt:secretHash",
    });
    createdUserIds.push(teacher._id);

    const fetchedWithoutHash = await User.findById(teacher._id);
    assert.equal(fetchedWithoutHash.passwordHash, undefined);

    await assert.rejects(
      () =>
        User.create({
          name: "Dup Email",
          email: `${testTag}-teacher@edu.local`,
          role: "Student",
          passwordHash: "salt:other",
        }),
      (err) => err && err.code === 11000
    );

    const course = await Course.create({
      code: `STG${String(Date.now()).slice(-6)}`,
      title: "Stage 1 Schema Verification Course",
      teacherId: teacher._id,
      units: [
        {
          unitId: "u-1",
          title: "Unit 1",
          order: 1,
          topics: [{ topicId: "t-1", title: "Topic 1", order: 1 }],
        },
      ],
    });
    createdCourseIds.push(course._id);

    // 3. MaterialVersion immutability: allow status transition, block immutable field overwrite & deletion
    const mat = await Material.create({
      courseId: course._id,
      topicId: "t-1",
      fileName: "notes.pdf",
      fileType: "PDF",
      isScanned: false,
      uploadedBy: teacher._id,
    });
    createdMaterialIds.push(mat._id);

    const mv = await MaterialVersion.create({
      materialId: mat._id,
      courseId: course._id,
      version: 1,
      fileName: "notes.pdf",
      mimeType: "application/pdf",
      sizeBytes: 1024,
      storageKey: `${testTag}-uuid-1`,
      checksumSha256: "sha256-sample",
      status: "PENDING",
      uploadedBy: teacher._id,
    });
    createdVersionIds.push(mv._id);

    // Allowed lifecycle status update
    await MaterialVersion.updateOne({ _id: mv._id }, { $set: { status: "INDEXED" } });
    const updatedMv = await MaterialVersion.findById(mv._id);
    assert.equal(updatedMv.status, "INDEXED");

    // Forbidden immutable overwrite & deletion
    await assert.rejects(
      () =>
        MaterialVersion.updateOne(
          { _id: mv._id },
          { $set: { storageKey: "tampered-key" } }
        ),
      /immutable/i
    );
    await assert.rejects(
      () => MaterialVersion.deleteOne({ _id: mv._id }),
      /immutable/i
    );

    // 4. Sparse unique index on quiz_attempts (omitted clientAttemptId allowed multiple times; duplicate rejected)
    const student = await User.create({
      name: "Stage1 Student",
      email: `${testTag}-student@edu.local`,
      role: "Student",
      passwordHash: "salt:hash",
    });
    createdUserIds.push(student._id);

    const att1 = await QuizAttempt.create({
      courseId: course._id,
      topicId: "t-1",
      studentId: student._id,
      difficulty: "easy",
      totalQuestions: 1,
      correctCount: 1,
      scorePercent: 100,
    });
    const att2 = await QuizAttempt.create({
      courseId: course._id,
      topicId: "t-1",
      studentId: student._id,
      difficulty: "easy",
      totalQuestions: 1,
      correctCount: 0,
      scorePercent: 0,
    });
    createdAttemptIds.push(att1._id, att2._id);

    const attDedup = await QuizAttempt.create({
      clientAttemptId: `${testTag}-client-1`,
      courseId: course._id,
      topicId: "t-1",
      studentId: student._id,
      difficulty: "easy",
      totalQuestions: 1,
      correctCount: 1,
      scorePercent: 100,
    });
    createdAttemptIds.push(attDedup._id);

    await assert.rejects(
      () =>
        QuizAttempt.create({
          clientAttemptId: `${testTag}-client-1`,
          courseId: course._id,
          topicId: "t-1",
          studentId: student._id,
          difficulty: "easy",
          totalQuestions: 1,
          correctCount: 1,
          scorePercent: 100,
        }),
      (err) => err && err.code === 11000
    );
  } finally {
    // Clean up temporary test docs directly via raw collection handles (leaving indexes & empty collections intact)
    const db = mongoose.connection.db;
    if (db) {
      if (createdAttemptIds.length) {
        await db.collection("quiz_attempts").deleteMany({ _id: { $in: createdAttemptIds } });
      }
      if (createdVersionIds.length) {
        await db.collection("material_versions").deleteMany({ _id: { $in: createdVersionIds } });
      }
      if (createdMaterialIds.length) {
        await db.collection("materials").deleteMany({ _id: { $in: createdMaterialIds } });
      }
      if (createdCourseIds.length) {
        await db.collection("courses").deleteMany({ _id: { $in: createdCourseIds } });
      }
      if (createdUserIds.length) {
        await db.collection("users").deleteMany({ _id: { $in: createdUserIds } });
      }
    }
    await disconnectFromMongo();
  }
});
