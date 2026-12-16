// server/test/phase3-stage2-repositories.test.js
// Layer 4 MongoDB Repository, Factory, Transaction, Error-Translation & Security Verification Suite

const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { loadEnvFile } = require("../src/config/env");
const {
  connectToMongo,
  disconnectFromMongo,
} = require("../src/config/mongoConnection");
const { ALL_MODELS } = require("../src/config/repositories/mongo/models");
const {
  createMongoRepositories,
  runInTransaction,
  mapMongoError,
  UserRepository,
  CourseRepository,
  EnrolmentRepository,
  MaterialRepository,
  MaterialVersionRepository,
  MaterialChunkRepository,
  IngestionJobRepository,
  ConversationRepository,
  MessageRepository,
  QuestionRepository,
  QuizAttemptRepository,
  ActivityRepository,
  MasteryRecordRepository,
  RecommendationRepository,
  NotificationRepository,
  FeedbackRepository,
  AuditLogRepository,
} = require("../src/config/repositories/mongo");
const {
  resolvePersistenceDriver,
  createRepositories,
} = require("../src/config/repositories/repositoryFactory");
const { createAdapters } = require("../src/config/adapters");
const { LocalStore, createInitialData } = require("../src/config/store");
const { createApp } = require("../src/app");
const {
  ValidationError,
  ConflictError,
  InfrastructureError,
} = require("../src/models/domainErrors");

loadEnvFile();

function oid() {
  return new mongoose.Types.ObjectId().toHexString();
}

async function ensureLiveMongoOrSkip(t) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    t.skip("MONGODB_URI not configured");
    return false;
  }
  if (mongoose.connection.readyState !== 1) {
    await connectToMongo({ uri });
  }
  return true;
}

test.after(async () => {
  await disconnectFromMongo();
});

test("Stage 2 Unit: Repository factory selection, fail-fast on disconnected mongo, and error translation", async () => {
  // 1. Default PERSISTENCE_DRIVER resolves to local
  assert.equal(resolvePersistenceDriver({ env: {} }), "local");
  assert.equal(resolvePersistenceDriver({ env: { PERSISTENCE_DRIVER: "LOCAL" } }), "local");
  assert.equal(resolvePersistenceDriver({ env: { PERSISTENCE_DRIVER: "mongo" } }), "mongo");

  assert.throws(
    () => resolvePersistenceDriver({ env: { PERSISTENCE_DRIVER: "postgres" } }),
    ValidationError
  );

  // 2. LocalStore compatibility through repositoryFactory and createAdapters
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());
  const localRepos = createRepositories({ driver: "local", store });
  assert.equal(localRepos.driver, "local");
  assert.equal(typeof localRepos.users.findByEmail, "function");

  const defaultAdapters = createAdapters(store);
  assert.equal(defaultAdapters.repos.driver, "local");

  // 3. Mongo disconnected -> MUST fail fast (503 InfrastructureError) with ZERO silent fallback
  if (mongoose.connection.readyState === 1) {
    await disconnectFromMongo();
  }
  assert.throws(
    () => createRepositories({ driver: "mongo", env: {} }),
    (err) => err instanceof InfrastructureError && /refusing silent fallback/i.test(err.message)
  );

  // 4. allowDisconnectedMongo exposes all 17 named repo instances consistently
  const disconnectedMongoRepos = createRepositories({
    driver: "mongo",
    allowDisconnectedMongo: true,
  });
  assert.equal(disconnectedMongoRepos.driver, "mongo");
  assert.ok(disconnectedMongoRepos.users instanceof UserRepository);
  assert.ok(disconnectedMongoRepos.courses instanceof CourseRepository);
  assert.ok(disconnectedMongoRepos.enrolments instanceof EnrolmentRepository);
  assert.ok(disconnectedMongoRepos.materials instanceof MaterialRepository);
  assert.ok(disconnectedMongoRepos.materialVersions instanceof MaterialVersionRepository);
  assert.ok(disconnectedMongoRepos.chunks instanceof MaterialChunkRepository);
  assert.ok(disconnectedMongoRepos.jobs instanceof IngestionJobRepository);
  assert.ok(disconnectedMongoRepos.conversations instanceof ConversationRepository);
  assert.ok(disconnectedMongoRepos.messages instanceof MessageRepository);
  assert.ok(disconnectedMongoRepos.questions instanceof QuestionRepository);
  assert.ok(disconnectedMongoRepos.attempts instanceof QuizAttemptRepository);
  assert.ok(disconnectedMongoRepos.activities instanceof ActivityRepository);
  assert.ok(disconnectedMongoRepos.masteryRecords instanceof MasteryRecordRepository);
  assert.ok(disconnectedMongoRepos.recommendations instanceof RecommendationRepository);
  assert.ok(disconnectedMongoRepos.notifications instanceof NotificationRepository);
  assert.ok(disconnectedMongoRepos.feedback instanceof FeedbackRepository);
  assert.ok(disconnectedMongoRepos.auditLogs instanceof AuditLogRepository);

  // Calling query while disconnected fails cleanly with InfrastructureError (503)
  await assert.rejects(
    () => disconnectedMongoRepos.users.findById(oid()),
    (err) => err instanceof InfrastructureError && err.statusCode === 503
  );

  // 5. Mongo error translation unit checks
  const dupErr = Object.assign(new Error("E11000 duplicate key"), {
    code: 11000,
    keyPattern: { email: 1 },
  });
  assert.ok(mapMongoError(dupErr, "users.create") instanceof ConflictError);

  const castErr = Object.assign(new Error("Cast to ObjectId failed"), {
    name: "CastError",
    path: "courseId",
  });
  assert.ok(mapMongoError(castErr, "courses.findById") instanceof ValidationError);

  const netErr = Object.assign(new Error("Topology closed"), {
    name: "MongoNetworkError",
  });
  const mappedNet = mapMongoError(netErr, "query");
  assert.ok(mappedNet instanceof InfrastructureError);
  assert.equal(mappedNet.statusCode, 503);

  const timeoutErr = Object.assign(new Error("operation exceeded time limit"), {
    code: 50,
    name: "MongoExecutionTimeoutError",
  });
  const mappedTimeout = mapMongoError(timeoutErr, "query");
  assert.ok(mappedTimeout instanceof InfrastructureError);
  assert.equal(mappedTimeout.statusCode, 504);
});

test("Stage 2 Unit: Transaction manager retries transient errors (<= 2) only and always ends sessions", async (t) => {
  const ready = await ensureLiveMongoOrSkip(t);
  if (!ready) return;

  let sessionsEnded = 0;
  let txAttempts = 0;

  const mockStartSession = async () => ({
    startTransaction() {},
    async commitTransaction() {},
    async abortTransaction() {},
    async endSession() {
      sessionsEnded += 1;
    },
  });

  // 1. Retries transient error up to maxRetries (2) then succeeds
  const res = await runInTransaction(
    async () => {
      txAttempts += 1;
      if (txAttempts < 3) {
        const transientErr = new Error("WriteConflict");
        transientErr.errorLabels = ["TransientTransactionError"];
        throw transientErr;
      }
      return { ok: true };
    },
    { maxRetries: 2, retryDelaysMs: [5, 5], startSessionFn: mockStartSession }
  );
  assert.deepEqual(res, { ok: true });
  assert.equal(txAttempts, 3);
  assert.equal(sessionsEnded, 3);

  // 2. Does NOT retry non-transient ValidationError
  let nonTransientCalls = 0;
  await assert.rejects(
    () =>
      runInTransaction(
        async () => {
          nonTransientCalls += 1;
          throw new ValidationError("Bad payload");
        },
        { maxRetries: 2, retryDelaysMs: [5, 5], startSessionFn: mockStartSession }
      ),
    ValidationError
  );
  assert.equal(nonTransientCalls, 1);
  assert.equal(sessionsEnded, 4);
});

test("Stage 2 Integration: All 17 MongoDB repositories CRUD, isolation, immutability, concurrency & transactions", async (t) => {
  const ready = await ensureLiveMongoOrSkip(t);
  if (!ready) return;

  const repos = createRepositories({ driver: "mongo" });
  assert.equal(repos.driver, "mongo");

  const runTag = oid().slice(-8);
  const teacherId = oid();
  const student1Id = oid();
  const student2Id = oid();
  const course1Id = oid();
  const course2Id = oid();
  const mat1Id = oid();
  const mat2Id = oid();
  const job1Id = oid();
  const q1Id = oid();
  const fb1Id = oid();

  const cleanupIds = {
    users: [teacherId, student1Id, student2Id],
    courses: [course1Id, course2Id],
    materials: [mat1Id, mat2Id],
    jobs: [job1Id],
    questions: [q1Id],
    feedback: [fb1Id],
  };

  try {
    // --- 1. USERS CRUD + PASSWORD HASH PROTECTION + DUPLICATE KEY ---
    const createdTeacher = await repos.users.create({
      id: teacherId,
      name: "Prof. Test",
      email: `teacher.${runTag}@test.local`,
      role: "Teacher",
      passwordHash: "hash:secret-teacher",
    });
    assert.equal(createdTeacher.id, teacherId);
    assert.equal(createdTeacher.passwordHash, undefined);
    assert.equal(createdTeacher._id, undefined);

    await repos.users.create({
      id: student1Id,
      name: "Student One",
      email: `student1.${runTag}@test.local`,
      role: "Student",
      passwordHash: "hash:secret-s1",
    });
    await repos.users.create({
      id: student2Id,
      name: "Student Two",
      email: `student2.${runTag}@test.local`,
      role: "Student",
      passwordHash: "hash:secret-s2",
    });

    // Duplicate email -> ConflictError (409)
    await assert.rejects(
      () =>
        repos.users.create({
          name: "Dup",
          email: `TEACHER.${runTag}@test.local`,
          role: "Student",
          passwordHash: "hash:dup",
        }),
      ConflictError
    );

    // Normal reads NEVER include passwordHash
    const safeByEmail = await repos.users.findByEmail(`teacher.${runTag}@test.local`);
    const safeById = await repos.users.findById(teacherId);
    const listedUsers = await repos.users.listAll({ role: "Student", limit: 2, offset: 0 });
    assert.equal(safeByEmail.passwordHash, undefined);
    assert.equal(safeById.passwordHash, undefined);
    assert.ok(listedUsers.length <= 2 && listedUsers.every((u) => u.passwordHash === undefined));

    // Auth lookup explicitly returns passwordHash
    const authLookup = await repos.users.findForAuthenticationByEmail(`teacher.${runTag}@test.local`);
    assert.equal(authLookup.passwordHash, "hash:secret-teacher");

    const updatedUser = await repos.users.update(student2Id, { tokenVersion: 2 });
    assert.equal(updatedUser.tokenVersion, 2);
    assert.equal(updatedUser.passwordHash, undefined);

    // Missing or malformed ObjectId returns null cleanly
    assert.equal(await repos.users.findById("non-existent-id"), null);
    assert.equal(await repos.users.findById(oid()), null);

    // --- 2. COURSES + ENROLMENTS (IDEMPOTENCY & CONCURRENCY) ---
    const c1 = await repos.courses.create({
      id: course1Id,
      code: `C1_${runTag}`,
      title: "Algorithms Course",
      teacherId,
      units: [
        {
          id: "u-1",
          title: "Unit 1",
          order: 1,
          topics: [
            { id: `t1-${runTag}`, title: "Sorting", order: 1, prerequisiteTopicId: null },
            { id: `t2-${runTag}`, title: "Trees", order: 2, prerequisiteTopicId: `t1-${runTag}` },
          ],
        },
      ],
    });
    assert.equal(c1.units[0].unitId, "u-1");
    assert.equal(c1.units[0].topics[1].topicId, `t2-${runTag}`);
    assert.deepEqual(c1.units[0].topics[1].prerequisiteTopicIds, [`t1-${runTag}`]);

    const foundByTopic = await repos.courses.findByTopicId(`t2-${runTag}`);
    assert.equal(foundByTopic.id, course1Id);

    await repos.courses.create({
      id: course2Id,
      code: `C2_${runTag}`,
      title: "Compilers Course",
      teacherId,
      units: [],
    });

    // Validation error on invalid course code
    await assert.rejects(
      () => repos.courses.create({ code: "BAD CODE!", title: "Bad", teacherId }),
      ValidationError
    );

    // Concurrent idempotent enrolment
    const [enrA, enrB] = await Promise.all([
      repos.enrolments.upsertEnrolment({ courseId: course1Id, studentId: student1Id }),
      repos.enrolments.upsertEnrolment({ courseId: course1Id, studentId: student1Id }),
    ]);
    assert.equal(enrA.enrolment.courseId, course1Id);
    assert.equal(enrB.enrolment.courseId, course1Id);
    assert.equal([enrA.alreadyEnrolled, enrB.alreadyEnrolled].filter(Boolean).length, 1);
    assert.equal(await repos.enrolments.isEnrolled(course1Id, student1Id), true);
    assert.equal(await repos.enrolments.isEnrolled(course2Id, student1Id), false);

    // --- 3. MATERIALS, IMMUTABLE VERSIONS, CHUNKS ($text) & JOBS ---
    // Course isolation guard: missing courseId raises ValidationError
    await assert.rejects(() => repos.materials.findById(mat1Id), /courseId is required/);
    await assert.rejects(() => repos.chunks.listByCourse(""), /courseId is required/);
    await assert.rejects(() => repos.questions.findById(q1Id, null), /courseId is required/);
    await assert.rejects(() => repos.feedback.findById(fb1Id), /courseId is required/);

    await repos.materials.create({
      id: mat1Id,
      courseId: course1Id,
      topicId: `t1-${runTag}`,
      fileName: "Sorting_v1.pdf",
      fileType: "PDF",
      currentVersion: 1,
      status: "PENDING",
      uploadedBy: teacherId,
    });
    await repos.materials.create({
      id: mat2Id,
      courseId: course2Id,
      topicId: "other-topic",
      fileName: "Compilers_Secret.pdf",
      fileType: "PDF",
      currentVersion: 1,
      status: "INDEXED",
      uploadedBy: teacherId,
    });

    // Cross-course findById blocked (cannot read course2 material with course1Id)
    assert.equal(await repos.materials.findById(mat2Id, course1Id), null);

    await repos.materialVersions.create({
      materialId: mat1Id,
      courseId: course1Id,
      version: 1,
      fileName: "Sorting_v1.pdf",
      mimeType: "application/pdf",
      sizeBytes: 2048,
      storageKey: `key-v1-${runTag}`,
      checksumSha256: `sha-v1-${runTag}`,
      status: "PENDING",
      uploadedBy: teacherId,
    });

    // Immutability check: overwriting fileName or deleting throws ConflictError
    await assert.rejects(
      () =>
        repos.materialVersions.update(mat1Id, 1, course1Id, {
          fileName: "Tampered.pdf",
        }),
      ConflictError
    );
    await assert.rejects(
      () => repos.materialVersions.delete(mat1Id, 1, course1Id),
      ConflictError
    );

    // Insert v1 chunks and test atomic v2 activation transaction + rollback
    await repos.chunks.insertManyForVersion([
      {
        chunkId: `${mat1Id}_v1_p1_0`,
        courseId: course1Id,
        topicId: `t1-${runTag}`,
        materialId: mat1Id,
        fileName: "Sorting_v1.pdf",
        version: 1,
        pageNumber: 1,
        text: "Quicksort uses divide and conquer partitioning.",
      },
      {
        chunkId: `${mat2Id}_v1_p1_0`,
        courseId: course2Id,
        topicId: "other-topic",
        materialId: mat2Id,
        fileName: "Compilers_Secret.pdf",
        version: 1,
        pageNumber: 1,
        text: "Quicksort lexical parsing secret.",
      },
    ]);

    // Text search honors courseId isolation
    const searchRes = await repos.chunks.searchByCourseText(course1Id, "Quicksort");
    assert.equal(searchRes.length, 1);
    assert.equal(searchRes[0].courseId, course1Id);

    // Job concurrency: only 1 caller claims the PENDING job
    await repos.jobs.create({
      id: job1Id,
      courseId: course1Id,
      materialId: mat1Id,
      version: 1,
      status: "PENDING",
      storageKey: `key-v1-${runTag}`,
      fileType: "PDF",
      nextRunAt: new Date(Date.now() - 1000),
    });
    const dueBefore = await repos.jobs.listDuePending();
    assert.ok(dueBefore.some((j) => j.id === job1Id));

    const [claim1, claim2] = await Promise.all([
      repos.jobs.claimNextDueJob(),
      repos.jobs.claimNextDueJob(),
    ]);
    assert.equal([claim1, claim2].filter((c) => c && c.id === job1Id).length, 1);

    // Rollback test on activateMaterialVersionTx: invalid chunk rolls back deactivation of v1 chunks
    await repos.materialVersions.create({
      materialId: mat1Id,
      courseId: course1Id,
      version: 2,
      fileName: "Sorting_v2.pdf",
      mimeType: "application/pdf",
      sizeBytes: 4096,
      storageKey: `key-v2-${runTag}`,
      checksumSha256: `sha-v2-${runTag}`,
      status: "PENDING",
      uploadedBy: teacherId,
    });

    await assert.rejects(
      () =>
        repos.transactions.activateMaterialVersionTx({
          courseId: course1Id,
          materialId: mat1Id,
          version: 2,
          jobId: job1Id,
          chunks: [
            {
              chunkId: `${mat1Id}_v2_p1_0`,
              courseId: course1Id,
              topicId: `t1-${runTag}`,
              materialId: mat1Id,
              fileName: "Sorting_v2.pdf",
              version: 2,
              pageNumber: 0, // Invalid: min 1 -> fails inside tx
              text: "Invalid chunk",
            },
          ],
        }),
      ValidationError
    );

    // Confirm v1 chunk is STILL active:true after rollback
    const chunksAfterRollback = await repos.chunks.listByCourse(course1Id, { activeOnly: true });
    assert.equal(chunksAfterRollback.length, 1);
    assert.equal(chunksAfterRollback[0].version, 1);

    // Commit valid v2 activation transaction
    const txCommit = await repos.transactions.activateMaterialVersionTx({
      courseId: course1Id,
      materialId: mat1Id,
      version: 2,
      jobId: job1Id,
      chunks: [
        {
          chunkId: `${mat1Id}_v2_p1_0`,
          courseId: course1Id,
          topicId: `t1-${runTag}`,
          materialId: mat1Id,
          fileName: "Sorting_v2.pdf",
          version: 2,
          pageNumber: 1,
          text: "Mergesort guarantees O(n log n) time complexity.",
        },
      ],
    });
    assert.equal(txCommit.material.currentVersion, 2);
    assert.equal(txCommit.material.status, "INDEXED");
    assert.equal(txCommit.job.status, "INDEXED");

    const activeAfterCommit = await repos.chunks.listByCourse(course1Id, { activeOnly: true });
    assert.equal(activeAfterCommit.length, 1);
    assert.equal(activeAfterCommit[0].version, 2);

    // --- 4. CONVERSATIONS & MESSAGES ---
    const conv = await repos.conversations.upsert(course1Id, student1Id);
    assert.equal(conv.courseId, course1Id);
    const msg = await repos.messages.create({
      conversationId: conv.id,
      courseId: course1Id,
      studentId: student1Id,
      role: "assistant",
      text: "Mergesort divides arrays recursively.",
      mode: "ask",
      inScope: true,
      answered: true,
      citations: [
        {
          fileName: "Sorting_v1.pdf",
          pageNumber: 1,
          materialId: mat1Id,
          version: 1,
        },
      ],
    });
    assert.equal(msg.citations[0].version, 1);
    const convMsgs = await repos.messages.listByConversation(conv.id, course1Id);
    assert.equal(convMsgs.length, 1);

    // --- 5. QUESTIONS, QUIZ ATTEMPTS, ACTIVITIES, MASTERY & TRANSACTIONS ---
    await repos.questions.create({
      id: q1Id,
      courseId: course1Id,
      topicId: `t1-${runTag}`,
      prompt: "Worst-case complexity of Mergesort?",
      options: ["O(n)", "O(n log n)", "O(n^2)", "O(1)"],
      correctIndex: 1,
      explanation: "Recurrence T(n) = 2T(n/2) + O(n).",
      difficulty: "medium",
      status: "APPROVED",
      sourceFile: "Sorting_v2.pdf",
      sourcePage: 1,
      materialId: mat1Id,
      materialVersion: 2,
      createdBy: teacherId,
    });

    const attemptPayload = {
      clientAttemptId: `dedup-${runTag}`,
      courseId: course1Id,
      topicId: `t1-${runTag}`,
      studentId: student1Id,
      difficulty: "medium",
      totalQuestions: 1,
      correctCount: 1,
      scorePercent: 100,
      answers: [
        {
          questionId: q1Id,
          topicId: `t1-${runTag}`,
          prompt: "Worst-case complexity of Mergesort?",
          options: ["O(n)", "O(n log n)", "O(n^2)", "O(1)"],
          selectedIndex: 1,
          correctIndex: 1,
          isCorrect: true,
          explanation: "Recurrence T(n) = 2T(n/2) + O(n).",
          sourceFile: "Sorting_v2.pdf",
          sourcePage: 1,
          materialVersion: 2,
        },
      ],
    };

    const submitTx = await repos.transactions.submitQuizAttemptTx({
      attempt: attemptPayload,
      activity: {
        studentId: student1Id,
        courseId: course1Id,
        topicId: `t1-${runTag}`,
        type: "QUIZ_ATTEMPT",
        scorePercent: 100,
      },
      masteryRecord: {
        courseId: course1Id,
        studentId: student1Id,
        topicId: `t1-${runTag}`,
        masteryScore: 95,
        classification: "strong",
        attemptsCount: 1,
        completed: true,
        formulaVersion: "v1.0",
      },
    });
    assert.equal(submitTx.attempt.scorePercent, 100);
    assert.equal(submitTx.masteryRecord.masteryScore, 95);

    // Duplicate clientAttemptId triggers ConflictError (409) and rolls back activity
    await assert.rejects(
      () =>
        repos.transactions.submitQuizAttemptTx({
          attempt: attemptPayload,
          activity: {
            studentId: student1Id,
            courseId: course1Id,
            topicId: `t1-${runTag}`,
            type: "QUIZ_ATTEMPT",
            scorePercent: 100,
          },
        }),
      ConflictError
    );
    const actsAfterDup = await repos.activities.listByStudentAndCourse(student1Id, course1Id);
    assert.equal(actsAfterDup.length, 1);

    // --- 6. RECOMMENDATIONS, NOTIFICATIONS (USER ISOLATION), FEEDBACK TX & AUDIT ---
    const recs = await repos.recommendations.replaceForStudentAndCourse(course1Id, student1Id, [
      {
        topicId: `t2-${runTag}`,
        severity: "HIGH",
        classification: "not_started",
        masteryScore: 0,
        recommendedDifficulty: "easy",
        message: "Start Trees module.",
      },
    ]);
    assert.equal(recs.length, 1);

    const n1 = await repos.notifications.create({
      userId: student1Id,
      courseId: course1Id,
      type: "REVISION_REMINDER",
      title: "Review Sorting",
      message: "Quick revision due.",
      dedupKey: `notif-${runTag}`,
    });
    // Duplicate dedupKey rejected
    await assert.rejects(
      () =>
        repos.notifications.create({
          userId: student1Id,
          courseId: course1Id,
          type: "REVISION_REMINDER",
          title: "Dup",
          message: "Dup",
          dedupKey: `notif-${runTag}`,
        }),
      ConflictError
    );
    // User isolation: student2 cannot mark student1's notification read
    assert.equal(await repos.notifications.markRead(n1.id, student2Id), null);
    const marked = await repos.notifications.markRead(n1.id, student1Id);
    assert.equal(marked.read, true);

    await repos.feedback.create({
      id: fb1Id,
      courseId: course1Id,
      targetType: "QUIZ_QUESTION",
      targetId: q1Id,
      studentId: student1Id,
      rating: "flag",
      reason: "Check wording",
    });

    const fbTx = await repos.transactions.reviewFeedbackAndRejectQuestionTx({
      courseId: course1Id,
      feedbackId: fb1Id,
      feedbackPatch: {
        status: "CORRECTED",
        teacherNote: "Disabled question",
        reviewedBy: teacherId,
        reviewedAt: new Date(),
      },
      questionId: q1Id,
      questionPatch: {
        status: "REJECTED",
        reviewedBy: teacherId,
        reviewedAt: new Date(),
      },
      auditEntry: {
        action: "FEEDBACK_REVIEWED",
        actorId: teacherId,
        targetId: fb1Id,
        courseId: course1Id,
        outcome: "SUCCESS",
        details: { runTag },
      },
    });
    assert.equal(fbTx.feedback.status, "CORRECTED");
    assert.equal(fbTx.question.status, "REJECTED");
    assert.equal(fbTx.auditLog.action, "FEEDBACK_REVIEWED");

    // Soft-delete material
    const softDeleted = await repos.materials.softDelete(mat1Id, course1Id);
    assert.equal(softDeleted.active, false);
    assert.ok(softDeleted.deletedAt);

    // Health endpoint check under local default
    const { app } = createApp();
    const srv = app.listen(0);
    try {
      const { port } = srv.address();
      const health = await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.json());
      assert.equal(health.status, "ok");
    } finally {
      srv.close();
    }
  } finally {
    // Cleanup isolated test records across all 17 collections
    await Promise.all(
      ALL_MODELS.map((Model) => {
        if (Model.modelName === "User") {
          return Model.deleteMany({ _id: { $in: cleanupIds.users } }).catch(() => {});
        }
        if (Model.modelName === "Course") {
          return Model.deleteMany({ _id: { $in: cleanupIds.courses } }).catch(() => {});
        }
        if (Model.modelName === "AuditLog") {
          return Model.deleteMany({ courseId: { $in: cleanupIds.courses } }).catch(() => {});
        }
        if (Model.modelName === "MaterialVersion") {
          // MaterialVersion blocks deleteOne/deleteMany via immutability hooks; clean directly via native collection
          return Model.collection
            .deleteMany({
              courseId: {
                $in: cleanupIds.courses.map((id) => new mongoose.Types.ObjectId(id)),
              },
            })
            .catch(() => {});
        }
        return Model.deleteMany({
          $or: [
            { courseId: { $in: cleanupIds.courses } },
            { userId: { $in: cleanupIds.users } },
            { studentId: { $in: cleanupIds.users } },
          ],
        }).catch(() => {});
      })
    );
  }
});
