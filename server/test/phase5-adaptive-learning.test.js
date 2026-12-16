const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const { loadEnvFile } = require("../src/config/env");
const { connectToMongo, disconnectFromMongo } = require("../src/config/mongoConnection");
const { LocalStore, createInitialData } = require("../src/config/store");
const { createAdapters } = require("../src/config/adapters");
const analyticsService = require("../src/modules/analytics/analyticsService");
const notificationService = require("../src/modules/notifications/notificationService");
const recommendationService = require("../src/modules/recommendations/recommendationService");
const { ALL_MODELS } = require("../src/config/repositories/mongo/models");
const { buildDeterministicIdRegistry } = require("../src/config/repositories/mongo/migrations/deterministicIds");
const { readAndVerifyBackup } = require("../src/config/repositories/mongo/migrations/migrateLocalBackupToMongo");
const { runReminderSweep } = require("../src/workers/ingestionWorker");

async function login(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  return res.json();
}

test("Stage 1-2 Unit: Mastery v2.0 formula (14d decay, trend, engagement, doubt window, non-penalizing follow-ups)", () => {
  const now = new Date("2026-12-16T12:00:00.000Z").getTime();
  const topic = {
    id: "t-1",
    topicId: "t-1",
    title: "Encapsulation",
    unitTitle: "Unit 1",
    prerequisiteTopicIds: [],
  };

  // 1. Cold start: no attempts, no reads/doubts -> score 0, not_started
  const cold = analyticsService.computeSingleTopicMastery(topic, [], [], { now });
  assert.equal(cold.masteryScore, 0);
  assert.equal(cold.classification, "not_started");
  assert.equal(cold.completed, false);
  assert.equal(cold.factorBreakdown.formulaVersion, "v2.0");

  // 2. Zero attempts with reads & follow-up only -> bounded <= 45, status weak, follow-ups excluded from penalty
  const readsOnly = analyticsService.computeSingleTopicMastery(
    topic,
    [],
    [
      { type: "MATERIAL_READ", materialId: "m1", topicId: "t-1", createdAt: new Date(now - 3600000).toISOString() },
      { type: "MATERIAL_READ", materialId: "m2", topicId: "t-1", createdAt: new Date(now - 1800000).toISOString() },
      { type: "AI_FOLLOW_UP", interactionKind: "FOLLOW_UP", topicId: "t-1", createdAt: new Date(now - 900000).toISOString() },
    ],
    { now }
  );
  assert.ok(readsOnly.masteryScore > 0 && readsOnly.masteryScore <= 45);
  assert.equal(readsOnly.classification, "weak");
  assert.equal(readsOnly.completed, false);
  assert.equal(readsOnly.factorBreakdown.aiDoubtPenalty, 0);

  // 3. Time decay (14-day half-life): older 40% vs today 80% -> weighted = (40*0.5 + 80*1)/1.5 = 66.67, trend = +8
  const twoAttempts = analyticsService.computeSingleTopicMastery(
    topic,
    [
      { scorePercent: 40, submittedAt: new Date(now - 14 * 86400000).toISOString() },
      { scorePercent: 80, submittedAt: new Date(now).toISOString() },
    ],
    [
      { type: "MATERIAL_READ", materialId: "m1", topicId: "t-1", createdAt: new Date(now - 5000).toISOString() },
      // Stale doubt 20 days ago must NOT penalize inside 14-day window
      { type: "AI_DOUBT", interactionKind: "INITIAL_DOUBT", topicId: "t-1", createdAt: new Date(now - 20 * 86400000).toISOString() },
      // 2 recent doubts -> 1 extra doubt => penalty 4; 3rd AI_FOLLOW_UP excluded
      { type: "AI_DOUBT", interactionKind: "INITIAL_DOUBT", topicId: "t-1", createdAt: new Date(now - 2 * 86400000).toISOString() },
      { type: "AI_DOUBT", interactionKind: "INITIAL_DOUBT", topicId: "t-1", createdAt: new Date(now - 1 * 86400000).toISOString() },
      { type: "AI_FOLLOW_UP", interactionKind: "FOLLOW_UP", topicId: "t-1", createdAt: new Date(now - 1000).toISOString() },
    ],
    { now }
  );
  // A = 66.667, M = 5 (0.10*5*10 = 5), T = +8, D = 4 -> 0.9*66.667 + 5 + 8 - 4 = 69 -> moderate, completed=true
  assert.equal(Math.round(twoAttempts.factorBreakdown.quizAccuracy), 67);
  assert.equal(twoAttempts.factorBreakdown.learningTrend, 8);
  assert.equal(twoAttempts.factorBreakdown.materialEngagement, 5);
  assert.equal(twoAttempts.factorBreakdown.aiDoubtPenalty, 4);
  assert.equal(twoAttempts.masteryScore, 69);
  assert.equal(twoAttempts.classification, "moderate");
  assert.equal(twoAttempts.completed, true);

  // 4. Configurability without mutating defaults
  const stricter = analyticsService.computeSingleTopicMastery(
    topic,
    [{ scorePercent: 80, submittedAt: new Date(now).toISOString() }],
    [],
    { now, config: { strongThreshold: 85 } }
  );
  assert.equal(stricter.masteryScore, 72);
  assert.equal(stricter.classification, "moderate");
});

test("Stage 1-6 LocalStore E2E: Cooldown dedup, activity API, adaptive rolling quiz/shuffle/grading, DAG recs & idempotent reminders", async () => {
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());

  const { app, adapters } = createApp(store, {
    authRateLimitMax: 100,
    aiRateLimitMax: 100,
  });
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");
    const student2 = await login(baseUrl, "ananya@edu.local", "Student@123");

    // 1. Add multi-prerequisite topic graph & verify cycle rejection
    const tA = await fetch(`${baseUrl}/courses/c-oops-101/topics`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({ unitTitle: "Phase 5 Unit", topicTitle: "Foundation Topic A" }),
    }).then((r) => r.json());
    const tB = await fetch(`${baseUrl}/courses/c-oops-101/topics`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({ unitTitle: "Phase 5 Unit", topicTitle: "Foundation Topic B" }),
    }).then((r) => r.json());
    const tC = await fetch(`${baseUrl}/courses/c-oops-101/topics`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        unitTitle: "Phase 5 Unit",
        topicTitle: "Advanced Topic C",
        prerequisiteTopicIds: [tA.topic.id, tB.topic.id],
      }),
    }).then((r) => r.json());
    assert.deepEqual(tC.topic.prerequisiteTopicIds, [tA.topic.id, tB.topic.id]);

    // Cycle check: setting tA prerequisite to tC (tA -> tC -> tA) rejected with 400
    const cycleRes = await fetch(
      `${baseUrl}/courses/c-oops-101/topics/${tA.topic.id}/prerequisites`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
        body: JSON.stringify({ prerequisiteTopicIds: [tC.topic.id] }),
      }
    );
    assert.equal(cycleRes.status, 400);

    // 2. Material read cooldown dedup + mastery sync + AI_DOUBT vs AI_FOLLOW_UP
    const read1 = await fetch(`${baseUrl}/materials/course/c-oops-101/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId: "t-oops-1", materialId: "mat-oops-1" }),
    }).then((r) => {
      assert.equal(r.status, 201);
      return r.json();
    });
    assert.equal(read1.deduplicated, false);
    assert.equal(read1.activity.materialId, "mat-oops-1");

    const read2 = await fetch(`${baseUrl}/materials/course/c-oops-101/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId: "t-oops-1", materialId: "mat-oops-1" }),
    }).then((r) => {
      assert.equal(r.status, 201);
      return r.json();
    });
    assert.equal(read2.deduplicated, true);

    const askRes = await fetch(`${baseUrl}/ai-assistant/course/c-oops-101/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ question: "What is encapsulation in Java?" }),
    }).then((r) => r.json());
    assert.equal(askRes.answered, true);

    const followRes = await fetch(`${baseUrl}/ai-assistant/course/c-oops-101/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ mode: "simpler" }),
    }).then((r) => r.json());
    assert.equal(followRes.answered, true);

    // Activity API pagination, filter & student isolation
    const followActRes = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/activities?type=AI_FOLLOW_UP&limit=5&offset=0`,
      { headers: { Authorization: `Bearer ${student.token}` } }
    ).then((r) => r.json());
    assert.equal(followActRes.activities.length, 1);
    assert.equal(followActRes.activities[0].type, "AI_FOLLOW_UP");

    const crossActRes = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/activities?studentId=${student2.user.id}`,
      { headers: { Authorization: `Bearer ${student.token}` } }
    );
    assert.equal(crossActRes.status, 403);

    // 3. Stage 3 Adaptive difficulty rolling window, shuffle & grading preservation, transparent fallback
    // Create 3 approved medium questions + 1 approved hard question on tA
    const createdQs = [];
    for (let i = 0; i < 3; i += 1) {
      const q = await adapters.repos.questions.create({
        id: `q-phase5-med-${i}`,
        courseId: "c-oops-101",
        topicId: tA.topic.id,
        prompt: `Med question ${i}?`,
        options: ["Wrong A", "Right B", "Wrong C", "Wrong D"],
        correctIndex: 1,
        explanation: "Right B is correct",
        difficulty: "medium",
        status: "APPROVED",
        sourceFile: "notes.pdf",
        sourcePage: 1,
        createdBy: teacher.user.id,
        createdAt: new Date().toISOString(),
      });
      createdQs.push(q);
    }
    const hardQ = await adapters.repos.questions.create({
      id: "q-phase5-hard-1",
      courseId: "c-oops-101",
      topicId: tA.topic.id,
      prompt: "Hard question 1?",
      options: ["Wrong 0", "Wrong 1", "Right 2", "Wrong 3"],
      correctIndex: 2,
      explanation: "Right 2 is correct",
      difficulty: "hard",
      status: "APPROVED",
      sourceFile: "notes.pdf",
      sourcePage: 2,
      createdBy: teacher.user.id,
      createdAt: new Date().toISOString(),
    });

    // Submit 2 prior attempts cleanly on tA: [90%, 90%] -> rolling = 90 -> HARD
    await adapters.repos.attempts.create({
      id: "att-roll-1",
      courseId: "c-oops-101",
      topicId: tA.topic.id,
      studentId: student.user.id,
      difficulty: "medium",
      totalQuestions: 1,
      correctCount: 1,
      scorePercent: 90,
      answers: [{ questionId: createdQs[0].id, selectedIndex: 1, correctIndex: 1, isCorrect: true }],
      submittedAt: new Date(Date.now() - 2000).toISOString(),
    });
    await adapters.repos.attempts.create({
      id: "att-roll-2",
      courseId: "c-oops-101",
      topicId: tA.topic.id,
      studentId: student.user.id,
      difficulty: "medium",
      totalQuestions: 1,
      correctCount: 1,
      scorePercent: 90,
      answers: [{ questionId: createdQs[1].id, selectedIndex: 1, correctIndex: 1, isCorrect: true }],
      submittedAt: new Date(Date.now() - 1000).toISOString(),
    });

    const builtHardFallback = await fetch(`${baseUrl}/quizzes/course/c-oops-101/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId: tA.topic.id, count: 2 }),
    }).then((r) => r.json());
    assert.equal(builtHardFallback.requestedDifficulty, "hard");
    assert.equal(builtHardFallback.adaptiveScore, 90);
    assert.equal(builtHardFallback.adaptiveWindowSize, 2);
    assert.equal(builtHardFallback.fallbackApplied, true);
    assert.ok(builtHardFallback.deliveredDifficulties.includes("hard"));
    assert.ok(builtHardFallback.deliveredDifficulties.includes("medium"));
    assert.equal(builtHardFallback.questions.length, 2);
    // Avoided createdQs[0] & [1] passed recently, selected hardQ + createdQs[2] cleanly
    const returnedIds = new Set(builtHardFallback.questions.map((q) => q.id));
    assert.equal(returnedIds.size, 2);
    assert.ok(returnedIds.has(hardQ.id));
    assert.ok(returnedIds.has(createdQs[2].id));

    // CorrectIndex NEVER exposed; submitting with shuffled optionOrder preserves 100% score!
    const answers = builtHardFallback.questions.map((q) => {
      assert.equal(q.correctIndex, undefined);
      const expectedText = q.id === hardQ.id ? "Right 2" : "Right B";
      const displayedIdx = q.options.indexOf(expectedText);
      assert.ok(displayedIdx >= 0);
      return {
        questionId: q.id,
        selectedIndex: displayedIdx,
        optionOrder: q.optionOrder,
      };
    });

    const submitPerfect = await fetch(`${baseUrl}/assessment/course/c-oops-101/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({
        topicId: tA.topic.id,
        difficulty: "hard",
        answers,
        clientAttemptId: "phase5-shuffle-ok",
      }),
    });
    assert.equal(submitPerfect.status, 201);
    const submitPerfectBody = await submitPerfect.json();
    assert.equal(submitPerfectBody.attempt.scorePercent, 100);

    // Verify mastery record persisted in LocalStore after submission
    const persistedMr = await adapters.repos.masteryRecords.findByTopic(
      "c-oops-101",
      student.user.id,
      tA.topic.id
    );
    assert.ok(persistedMr && persistedMr.factorBreakdown.formulaVersion === "v2.0");

    // 4. Stage 4 Recommendations preserve unmet prerequisites AND downstream weak topics
    // Submit weak 0% attempt on tB (which is prerequisite for tC) + leave tC weak
    const qB = await adapters.repos.questions.create({
      id: "q-phase5-b-1",
      courseId: "c-oops-101",
      topicId: tB.topic.id,
      prompt: "B question?",
      options: ["Wrong 0", "Right 1", "Wrong 2", "Wrong 3"],
      correctIndex: 1,
      explanation: "Right 1",
      difficulty: "easy",
      status: "APPROVED",
      sourceFile: "notes.pdf",
      sourcePage: 1,
      createdBy: teacher.user.id,
      createdAt: new Date().toISOString(),
    });
    await fetch(`${baseUrl}/assessment/course/c-oops-101/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({
        topicId: tB.topic.id,
        difficulty: "easy",
        answers: [{ questionId: qB.id, selectedIndex: 0 }],
        clientAttemptId: "phase5-weak-b",
      }),
    });

    const recsRes = await fetch(`${baseUrl}/recommendations/course/c-oops-101`, {
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    const recIds = recsRes.recommendations.map((r) => r.targetTopicId);
    assert.ok(recIds.includes(tB.topic.id), "Unmet prerequisite B must appear");
    assert.ok(recIds.includes(tC.topic.id), "Downstream topic C must NOT be dropped");
    assert.ok(
      recIds.indexOf(tB.topic.id) < recIds.indexOf(tC.topic.id),
      "Unmet prerequisite B must precede downstream C"
    );
    const cRec = recsRes.recommendations.find((r) => r.targetTopicId === tC.topic.id);
    assert.deepEqual(cRec.unmetPrerequisiteIds, [tB.topic.id]);
    assert.ok(cRec.evidenceSummary && cRec.actionTarget && cRec.reason);

    // 5. Stage 6 Revision Reminders: dedupKey prevents spam on repeated weak triggers & worker restarts
    const notifs1 = await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    const remCount1 = notifs1.notifications.filter(
      (n) => n.type === "REVISION_REMINDER" && n.topicId === tB.topic.id
    ).length;
    assert.equal(remCount1, 1);

    // Second failing quiz + worker sweep within same cooldown window -> still exactly 1 reminder!
    await fetch(`${baseUrl}/assessment/course/c-oops-101/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({
        topicId: tB.topic.id,
        difficulty: "easy",
        answers: [{ questionId: qB.id, selectedIndex: 0 }],
        clientAttemptId: "phase5-weak-b-2",
      }),
    });
    await runReminderSweep(adapters, { staleDays: 0 });
    const notifs2 = await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    const remCount2 = notifs2.notifications.filter(
      (n) => n.type === "REVISION_REMINDER" && n.topicId === tB.topic.id
    ).length;
    assert.equal(remCount2, 1);

    // Unenrolled student (student@edu.local is NOT enrolled in c-os-301) must NOT receive reminder
    const unenrolledRem = await notificationService.createRevisionReminder(
      {
        studentId: student.user.id,
        courseId: "c-os-301",
        topicId: "t-os-1",
        topicTitle: "CPU Scheduling & Deadlocks",
        masteryScore: 20,
      },
      adapters.repos
    );
    assert.equal(unenrolledRem.created, false);
    assert.equal(unenrolledRem.skippedReason, "NOT_ENROLLED");

    // Mark all read scoped strictly to caller
    const readAllRes = await fetch(`${baseUrl}/notifications/read-all`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    assert.ok(readAllRes.updatedCount >= 1);

    // Cycle safety in recommendationService even if legacy store contains cyclic refs
    const cycleSet = recommendationService.detectPrerequisiteCycle(
      new Map([
        ["x", { prerequisiteTopicIds: ["y"] }],
        ["y", { prerequisiteTopicIds: ["x"] }],
      ])
    );
    assert.ok(cycleSet.has("x") && cycleSet.has("y"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Stage 8 MongoDB Parity: Isolated course activities cooldown, MasteryRecord tx/sync, adaptive quiz & dedupKey reminders on live rs0", async (t) => {
  loadEnvFile();
  if (!process.env.MONGODB_URI) {
    t.skip("MONGODB_URI not configured");
    return;
  }
  await connectToMongo({ uri: process.env.MONGODB_URI });

  const suffix = new mongoose.Types.ObjectId().toHexString().slice(-6);
  const createdCourseIds = [];
  const createdNotificationIds = [];
  const testStartDate = new Date();

  const { app, adapters } = createApp(null, {
    driver: "mongo",
    authRateLimitMax: 100,
    aiRateLimitMax: 100,
  });
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    // Create isolated run-scoped course & topic so pre-existing courses and sibling tests never collide
    const topicId = `t-ph5-${suffix}`;
    const cRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: `PH5_${suffix}`,
        title: `Phase 5 Isolated Mongo Course ${suffix}`,
        units: [{ title: "Unit 1", topics: [{ id: topicId, title: "Graph Algorithms" }] }],
      }),
    });
    assert.equal(cRes.status, 201);
    const { course } = await cRes.json();
    const isolatedCourseOid = new mongoose.Types.ObjectId(course.id);
    createdCourseIds.push(isolatedCourseOid);

    const enrRes = await fetch(`${baseUrl}/courses/enrol`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ courseId: course.id }),
    });
    assert.equal(enrRes.status, 201);

    // Material read dedup + mastery sync in MongoDB
    const r1 = await fetch(`${baseUrl}/materials/course/${course.id}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId }),
    }).then((r) => r.json());
    const r2 = await fetch(`${baseUrl}/materials/course/${course.id}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId }),
    }).then((r) => r.json());
    assert.equal(r1.deduplicated, false);
    assert.equal(r2.deduplicated, true);

    const dash = await fetch(`${baseUrl}/analytics/course/${course.id}/student-dashboard`, {
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    assert.equal(dash.dashboard.topicMastery[0].factorBreakdown.formulaVersion, "v2.0");

    const actList = await fetch(`${baseUrl}/analytics/course/${course.id}/activities?limit=5`, {
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    assert.equal(actList.activities.length, 1);
    assert.equal(actList.pagination.total, 1);

    // Idempotent dedupKey reminder on MongoDB sparse unique index #30
    const uniqKey = `REVISION:${student.user.id}:${course.id}:${topicId}:test-mongo-${suffix}`;
    const first = await adapters.repos.notifications.createIdempotent({
      userId: student.user.id,
      courseId: course.id,
      topicId,
      type: "REVISION_REMINDER",
      title: "Mongo Idempotent Test",
      message: "Check dedupKey",
      dedupKey: uniqKey,
    });
    if (first.notification && first.notification.id) {
      createdNotificationIds.push(new mongoose.Types.ObjectId(first.notification.id));
    }
    const second = await adapters.repos.notifications.createIdempotent({
      userId: student.user.id,
      courseId: course.id,
      topicId,
      type: "REVISION_REMINDER",
      title: "Mongo Idempotent Test",
      message: "Check dedupKey",
      dedupKey: uniqKey,
    });
    assert.equal(first.created, true);
    assert.equal(second.created, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (createdCourseIds.length > 0) {
      const courseFilter = { courseId: { $in: createdCourseIds } };
      for (const M of ALL_MODELS) {
        if (M.modelName === "Course") {
          await M.deleteMany({ _id: { $in: createdCourseIds } }).catch(() => {});
        } else if (M.modelName === "MaterialVersion") {
          await M.collection.deleteMany(courseFilter).catch(() => {});
        } else if (M.modelName === "AuditLog") {
          await M.deleteMany({ createdAt: { $gte: testStartDate }, ...courseFilter }).catch(() => {});
        } else if (M.schema.path("courseId")) {
          await M.deleteMany(courseFilter).catch(() => {});
        }
      }
    }
    if (createdNotificationIds.length > 0) {
      const NotifModel = ALL_MODELS.find((M) => M.modelName === "Notification");
      if (NotifModel) {
        await NotifModel.deleteMany({ _id: { $in: createdNotificationIds } }).catch(() => {});
      }
    }
    await disconnectFromMongo();
  }
});
