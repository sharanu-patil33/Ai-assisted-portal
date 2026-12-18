const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const { loadEnvFile } = require("../src/config/env");
const { connectToMongo, disconnectFromMongo } = require("../src/config/mongoConnection");
const { LocalStore } = require("../src/config/store");
const { createGeminiLlmAdapter } = require("../src/config/adapters/geminiLlmAdapter");
const { InfrastructureError } = require("../src/models/domainErrors");
const notificationService = require("../src/modules/notifications/notificationService");
const { ALL_MODELS } = require("../src/config/repositories/mongo/models");
const { Recommendation } = require("../src/config/repositories/mongo/models/analyticsAndGovernanceModels");

async function login(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  return res.json();
}

test("Phase 8 Batch 1 (LocalStore): OPT-1, OPT-2, OPT-6, OPT-7, OPT-8, OPT-11 spy & parity verification", async () => {
  const prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "phase8-test-secret-key-min-32-chars!!";
  const store = new LocalStore({ persistToDisk: false });

  const { app, adapters } = createApp(store, {
    driver: "local",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
  });

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    // Create a fresh course with 2 topics and approve 3 questions so submit has multiple items
    const courseRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: "PH8LOC",
        title: "Phase 8 Optimization Verification Course",
        units: [
          {
            title: "Unit 1",
            topics: [
              { id: "t-ph8-1", title: "Trees" },
              { id: "t-ph8-2", title: "Graphs", prerequisiteTopicIds: ["t-ph8-1"] },
            ],
          },
        ],
      }),
    });
    assert.equal(courseRes.status, 201);
    const { course } = await courseRes.json();

    await fetch(`${baseUrl}/courses/enrol`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ courseId: course.id }),
    });

    const createdQuestionIds = [];
    for (let i = 0; i < 3; i += 1) {
      const q = await adapters.repos.questions.create({
        id: `q-ph8-${i}`,
        courseId: course.id,
        topicId: "t-ph8-1",
        prompt: `Sample optimization test question #${i + 1}`,
        options: ["A", "B", "C", "D"],
        correctIndex: 0,
        explanation: "Option A is defined as correct.",
        difficulty: "easy",
        status: "APPROVED",
        sourceFile: "Trees.pdf",
        sourcePage: 1,
        createdAt: new Date().toISOString(),
      });
      createdQuestionIds.push(q.id);
    }

    // --- OPT-1: Batch question lookup + preloadedAttempts reuse ---
    let qFindByIdCalls = 0;
    let qFindByIdsCalls = 0;
    let attemptListCalls = 0;
    const origFindById = adapters.repos.questions.findById.bind(adapters.repos.questions);
    const origFindByIds = adapters.repos.questions.findByIds.bind(adapters.repos.questions);
    const origAttemptListByStudent = adapters.repos.attempts.listByStudentAndCourse.bind(
      adapters.repos.attempts
    );

    adapters.repos.questions.findById = (...args) => {
      qFindByIdCalls += 1;
      return origFindById(...args);
    };
    adapters.repos.questions.findByIds = (...args) => {
      qFindByIdsCalls += 1;
      return origFindByIds(...args);
    };
    adapters.repos.attempts.listByStudentAndCourse = (...args) => {
      attemptListCalls += 1;
      return origAttemptListByStudent(...args);
    };

    // Submit failing score (0/3 = 0% < 60%) to trigger post-submit reminder + adaptive difficulty path
    const submitRes = await fetch(`${baseUrl}/assessment/course/${course.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({
        topicId: "t-ph8-1",
        difficulty: "easy",
        answers: createdQuestionIds.map((id) => ({ questionId: id, selectedIndex: 1 })),
      }),
    });
    assert.equal(submitRes.status, 201);
    const submitBody = await submitRes.json();
    assert.equal(submitBody.attempt.scorePercent, 0);
    assert.equal(submitBody.attempt.answers.length, 3);
    assert.equal(qFindByIdsCalls, 1, "OPT-1: submitQuizAttempt must batch load questions via findByIds");
    assert.equal(qFindByIdCalls, 0, "OPT-1: submitQuizAttempt must not issue per-question findById calls");
    assert.equal(
      attemptListCalls,
      1,
      "OPT-1: preloadedAttempts must be reused for post-submit adaptive difficulty"
    );

    // Restore spied methods before next spy block
    adapters.repos.questions.findById = origFindById;
    adapters.repos.questions.findByIds = origFindByIds;
    adapters.repos.attempts.listByStudentAndCourse = origAttemptListByStudent;

    // --- OPT-7: Analytics omit answers via includeAnswers:false while /attempts keeps full snapshots ---
    const capturedStuOpts = [];
    const capturedTeaOpts = [];
    adapters.repos.attempts.listByStudentAndCourse = (sId, cId, opts = {}) => {
      capturedStuOpts.push(opts);
      return origAttemptListByStudent(sId, cId, opts);
    };
    const origAttemptListByCourse = adapters.repos.attempts.listByCourse.bind(adapters.repos.attempts);
    adapters.repos.attempts.listByCourse = (cId, opts = {}) => {
      capturedTeaOpts.push(opts);
      return origAttemptListByCourse(cId, opts);
    };

    const stuDashRes = await fetch(`${baseUrl}/analytics/course/${course.id}/student-dashboard`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(stuDashRes.status, 200);
    assert.equal(capturedStuOpts[0]?.includeAnswers, false, "OPT-7: student-dashboard requests includeAnswers:false");

    const ovRes = await fetch(`${baseUrl}/analytics/student/overview`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(ovRes.status, 200);
    const ovJson = await ovRes.json();
    assert.ok(ovJson.overview.totalCoursesEnrolled >= 2, "OPT-6: cross-course overview aggregates courses");
    assert.ok(
      capturedStuOpts.slice(1).every((o) => o.includeAnswers === false),
      "OPT-7: student overview requests includeAnswers:false"
    );

    const teaDashRes = await fetch(`${baseUrl}/analytics/course/${course.id}/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${teacher.token}` },
    });
    assert.equal(teaDashRes.status, 200);
    const teaDashJson = await teaDashRes.json();
    assert.equal(teaDashJson.dashboard.enrolledStudents, 1);
    assert.equal(teaDashJson.dashboard.totalAttempts, 1);
    assert.equal(capturedTeaOpts[0]?.includeAnswers, false, "OPT-7: teacher-dashboard requests includeAnswers:false");

    const historyRes = await fetch(`${baseUrl}/assessment/course/${course.id}/attempts`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(historyRes.status, 200);
    const historyJson = await historyRes.json();
    assert.equal(historyJson.attempts.length, 1);
    assert.equal(historyJson.attempts[0].answers.length, 3, "OPT-7: attempt history still returns full answers");

    adapters.repos.attempts.listByStudentAndCourse = origAttemptListByStudent;
    adapters.repos.attempts.listByCourse = origAttemptListByCourse;

    // --- OPT-2: Batch revision reminder sweep eliminates per-student N+1 queries ---
    // Backdate attempt & activity timestamps slightly so overdue check triggers on a fresh window
    const staleDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
    for (const att of store.data.quizAttempts) {
      if (att.courseId === course.id) att.submittedAt = staleDate;
    }
    for (const act of store.data.activities) {
      if (act.courseId === course.id) act.createdAt = staleDate;
    }

    let userFindByIdCalls = 0;
    let userFindByIdsCalls = 0;
    let enrolledCheckCalls = 0;
    let sweepStuAttemptCalls = 0;
    let sweepStuActCalls = 0;
    const origUserById = adapters.repos.users.findById.bind(adapters.repos.users);
    const origUserByIds = adapters.repos.users.findByIds.bind(adapters.repos.users);
    const origIsEnrolled = adapters.repos.enrolments.isEnrolled.bind(adapters.repos.enrolments);
    const origActByStu = adapters.repos.activities.listByStudentAndCourse.bind(adapters.repos.activities);

    adapters.repos.users.findById = (...args) => {
      userFindByIdCalls += 1;
      return origUserById(...args);
    };
    adapters.repos.users.findByIds = (...args) => {
      userFindByIdsCalls += 1;
      return origUserByIds(...args);
    };
    adapters.repos.enrolments.isEnrolled = (...args) => {
      enrolledCheckCalls += 1;
      return origIsEnrolled(...args);
    };
    adapters.repos.attempts.listByStudentAndCourse = (...args) => {
      sweepStuAttemptCalls += 1;
      return origAttemptListByStudent(...args);
    };
    adapters.repos.activities.listByStudentAndCourse = (...args) => {
      sweepStuActCalls += 1;
      return origActByStu(...args);
    };

    const futureWindowNow = Date.now() + 30 * 60 * 60 * 1000;
    const sweep1 = await notificationService.generateOverdueRevisionRemindersForCourse(
      course.id,
      adapters.repos,
      { staleDays: 3, cooldownHours: 24, nowMs: futureWindowNow }
    );
    assert.equal(sweep1.checkedStudents, 1);
    assert.equal(sweep1.createdCount, 1);
    assert.equal(userFindByIdsCalls, 1, "OPT-2: batch loads enrolled student accounts once");
    assert.equal(userFindByIdCalls, 0, "OPT-2: skips per-student users.findById");
    assert.equal(enrolledCheckCalls, 0, "OPT-2: skips redundant enrolments.isEnrolled");
    assert.equal(sweepStuAttemptCalls, 0, "OPT-2: skips per-student attempt queries");
    assert.equal(sweepStuActCalls, 0, "OPT-2: skips per-student activity queries");

    const sweep2 = await notificationService.generateOverdueRevisionRemindersForCourse(
      course.id,
      adapters.repos,
      { staleDays: 3, cooldownHours: 24, nowMs: futureWindowNow + 60_000 }
    );
    assert.equal(sweep2.createdCount, 0, "OPT-2: 24h cooldown dedupKey idempotency preserved");

    adapters.repos.users.findById = origUserById;
    adapters.repos.users.findByIds = origUserByIds;
    adapters.repos.enrolments.isEnrolled = origIsEnrolled;
    adapters.repos.attempts.listByStudentAndCourse = origAttemptListByStudent;
    adapters.repos.activities.listByStudentAndCourse = origActByStu;

    // --- OPT-8: Recommendation dirty-check skips identical saves in LocalStore ---
    const sampleRecs = [
      {
        topicId: "t-ph8-1",
        severity: "high",
        classification: "weak",
        masteryScore: 20,
        recommendedDifficulty: "easy",
        message: "Review Trees",
        priority: 1,
        unmetPrerequisiteIds: [],
      },
    ];
    let saveCalls = 0;
    const origSave = store.save.bind(store);
    store.save = () => {
      saveCalls += 1;
      return origSave();
    };
    await adapters.repos.recommendations.replaceForStudentAndCourse(course.id, student.user.id, sampleRecs);
    assert.equal(saveCalls, 1, "Initial recommendation insert calls save once");
    await adapters.repos.recommendations.replaceForStudentAndCourse(course.id, student.user.id, sampleRecs);
    assert.equal(saveCalls, 1, "OPT-8: Unchanged recommendations skip rewrite & store.save");
    store.save = origSave;

    // --- OPT-11: geminiLlmAdapter invalid MCQ payload includes AI_SERVICE_UNAVAILABLE reasonCode ---
    const adapter = createGeminiLlmAdapter({
      isConfigured: () => true,
      generateJson: async () => null,
    });
    await assert.rejects(
      () =>
        adapter.generateMcqs({
          topicTitle: "Trees",
          difficulty: "easy",
          count: 1,
          chunks: [{ chunkId: "c1", fileName: "Trees.pdf", pageNumber: 1, text: "Binary search tree nodes." }],
        }),
      (err) => {
        assert.ok(err instanceof InfrastructureError);
        assert.equal(err.statusCode, 503);
        assert.equal(err.reasonCode, "AI_SERVICE_UNAVAILABLE");
        assert.equal(err.message, "AI service is temporarily unavailable. Please try again later.");
        return true;
      }
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});

test("Phase 8 Batch 1 (Live MongoDB rs0): Batch lookup, -answers projection, dirty-check & follow-up reads", async () => {
  loadEnvFile();
  if (!process.env.MONGODB_URI) {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0";
  }
  await connectToMongo({ uri: process.env.MONGODB_URI });

  const suffix = new mongoose.Types.ObjectId().toHexString().slice(-6);
  const createdCourseIds = [];
  const { app, adapters } = createApp(null, {
    driver: "mongo",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
  });

  // Deterministic fake LLM adapter matching exact Lab 4 / GeminiLlmAdapter contract
  adapters.llmAdapter.generateExplanation = async ({ question, chunks }) => ({
    explanation: `Binary trees store sorted keys cleanly for "${question}".`,
    example: "Node(5, left=3, right=8)",
    usedChunkIds: [chunks[0].chunkId],
  });
  adapters.llmAdapter.generateFollowUp = async ({ mode, chunks }) => ({
    explanation: `Follow-up (${mode}): binary trees divide search space in half at each step.`,
    example: "Trace root 10 -> left 5",
    usedChunkIds: [chunks[0].chunkId],
  });

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    const t1 = `t-ph8m-${suffix}`;
    const cRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: `PH8M_${suffix}`,
        title: `Phase 8 Mongo Opts ${suffix}`,
        units: [{ title: "Unit 1", topics: [{ id: t1, title: "Binary Search Trees" }] }],
      }),
    });
    assert.equal(cRes.status, 201);
    const { course } = await cRes.json();
    createdCourseIds.push(new mongoose.Types.ObjectId(course.id));

    await fetch(`${baseUrl}/courses/enrol`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ courseId: course.id }),
    });

    // Upload TXT material so follow-up RAG chunks exist
    const upRes = await fetch(`${baseUrl}/materials/course/${course.id}/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        topicId: t1,
        fileName: `BST_${suffix}.txt`,
        contentText: "Binary search trees maintain left < root < right ordering on every node.",
        syncProcess: true,
      }),
    });
    assert.ok(upRes.status === 201 || upRes.status === 202);

    // Seed 2 approved questions
    const q1 = await adapters.repos.questions.create({
      courseId: course.id,
      topicId: t1,
      prompt: `BST Question 1 (${suffix})`,
      options: ["O(log n)", "O(n^2)", "O(n!)", "O(1)"],
      correctIndex: 0,
      explanation: "Balanced BST lookup is O(log n).",
      difficulty: "easy",
      status: "APPROVED",
      sourceFile: `BST_${suffix}.txt`,
      sourcePage: 1,
    });
    const q2 = await adapters.repos.questions.create({
      courseId: course.id,
      topicId: t1,
      prompt: `BST Question 2 (${suffix})`,
      options: ["Left < Root", "Left > Root", "Unsorted", "Graph cycle"],
      correctIndex: 0,
      explanation: "Left subtree keys are smaller than root.",
      difficulty: "easy",
      status: "APPROVED",
      sourceFile: `BST_${suffix}.txt`,
      sourcePage: 1,
    });

    // 1. Live Mongo OPT-1 batch question lookup
    let mongoFindByIds = 0;
    let mongoFindById = 0;
    const origQByIds = adapters.repos.questions.findByIds.bind(adapters.repos.questions);
    const origQById = adapters.repos.questions.findById.bind(adapters.repos.questions);
    adapters.repos.questions.findByIds = (...args) => {
      mongoFindByIds += 1;
      return origQByIds(...args);
    };
    adapters.repos.questions.findById = (...args) => {
      mongoFindById += 1;
      return origQById(...args);
    };

    const submitRes = await fetch(`${baseUrl}/assessment/course/${course.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({
        topicId: t1,
        difficulty: "easy",
        answers: [
          { questionId: q1.id, selectedIndex: 1 },
          { questionId: q2.id, selectedIndex: 1 },
        ],
      }),
    });
    assert.equal(submitRes.status, 201);
    assert.equal(mongoFindByIds, 1, "Live Mongo OPT-1: questions.findByIds runs once");
    assert.equal(mongoFindById, 0, "Live Mongo OPT-1: zero single questions.findById calls");
    adapters.repos.questions.findByIds = origQByIds;
    adapters.repos.questions.findById = origQById;

    // 2. Live Mongo OPT-7 projection: includeAnswers:false omits answers field physically
    const projected = await adapters.repos.attempts.listByStudentAndCourse(
      student.user.id,
      course.id,
      { includeAnswers: false }
    );
    assert.equal(projected.length, 1);
    assert.equal(projected[0].scorePercent, 0);
    assert.equal("answers" in projected[0], false, "Live Mongo OPT-7: -answers projection omits answers key");

    const fullAttemptsRes = await fetch(`${baseUrl}/assessment/course/${course.id}/attempts`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(fullAttemptsRes.status, 200);
    const fullAttemptsJson = await fullAttemptsRes.json();
    assert.equal(fullAttemptsJson.attempts[0].answers.length, 2, "Assessment history still includes full answers");

    // 3. Live Mongo OPT-2 findByIds works directly
    const foundUsers = await adapters.repos.users.findByIds([teacher.user.id, student.user.id]);
    assert.equal(foundUsers.length, 2);
    assert.equal(foundUsers.some((u) => u.passwordHash !== undefined), false);

    // 4. Live Mongo OPT-8 Recommendation dirty-check skips deleteMany on identical payload
    let mongoRecDeletes = 0;
    const origRecDeleteMany = Recommendation.deleteMany.bind(Recommendation);
    Recommendation.deleteMany = (...args) => {
      mongoRecDeletes += 1;
      return origRecDeleteMany(...args);
    };

    const recUrl = `${baseUrl}/recommendations/course/${course.id}`;
    const r1 = await fetch(recUrl, { headers: { Authorization: `Bearer ${student.token}` } });
    assert.equal(r1.status, 200);
    assert.equal(mongoRecDeletes, 1, "First recommendation compute writes once");
    const r2 = await fetch(recUrl, { headers: { Authorization: `Bearer ${student.token}` } });
    assert.equal(r2.status, 200);
    assert.equal(mongoRecDeletes, 1, "Live Mongo OPT-8: unchanged recommendation compute skips deleteMany+insertMany");
    Recommendation.deleteMany = origRecDeleteMany;

    // 5. Live Mongo OPT-8 followUpCourseAssistant: single chunk read (no duplicate) & no extra message refetch
    const askRes = await fetch(`${baseUrl}/ai-assistant/course/${course.id}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ question: "What is binary search tree ordering?" }),
    });
    assert.equal(askRes.status, 200);

    let chunkListCalls = 0;
    let messageListCalls = 0;
    const chunkOptsSeen = [];
    const origChunkList = adapters.repos.chunks.listByCourse.bind(adapters.repos.chunks);
    const origMsgList = adapters.repos.messages.listByStudentAndCourse.bind(adapters.repos.messages);
    adapters.repos.chunks.listByCourse = (cId, fOpts = {}, opts = {}) => {
      chunkListCalls += 1;
      chunkOptsSeen.push(fOpts);
      return origChunkList(cId, fOpts, opts);
    };
    adapters.repos.messages.listByStudentAndCourse = (...args) => {
      messageListCalls += 1;
      return origMsgList(...args);
    };

    const followRes = await fetch(`${baseUrl}/ai-assistant/course/${course.id}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ mode: "simpler" }),
    });
    assert.equal(followRes.status, 200);
    const followJson = await followRes.json();
    assert.equal(followJson.answered, true);
    assert.ok(followJson.history.length >= 4, "Returned in-memory updated history contains all turns");
    // Hybrid $text handles retrieval in Batch 3, leaving only 1 shared -text metadata call from followUpCourseAssistant
    assert.equal(chunkListCalls, 1, "Live Mongo OPT-8+Batch3: follow-up issues only 1 shared -text metadata chunk lookup");
    assert.ok(
      chunkOptsSeen.some((o) => o && o.includeText === false),
      "Live Mongo OPT-8: citation chunk lookup uses -text projection"
    );
    assert.equal(messageListCalls, 1, "Live Mongo OPT-8: follow-up does not re-fetch messages after insert");

    adapters.repos.chunks.listByCourse = origChunkList;
    adapters.repos.messages.listByStudentAndCourse = origMsgList;
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (createdCourseIds.length > 0) {
      const courseFilter = { courseId: { $in: createdCourseIds } };
      for (const M of ALL_MODELS) {
        if (M.modelName === "Course") {
          await M.deleteMany({ _id: { $in: createdCourseIds } }).catch(() => {});
        } else if (M.modelName === "MaterialVersion") {
          await M.collection.deleteMany(courseFilter).catch(() => {});
        } else if (M.schema.path("courseId")) {
          await M.deleteMany(courseFilter).catch(() => {});
        }
      }
    }
    await disconnectFromMongo();
  }
});
