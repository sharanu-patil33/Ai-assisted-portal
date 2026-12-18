const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const { loadEnvFile } = require("../src/config/env");
const { connectToMongo, disconnectFromMongo } = require("../src/config/mongoConnection");
const { LocalStore } = require("../src/config/store");
const analyticsService = require("../src/modules/analytics/analyticsService");
const { ALL_MODELS } = require("../src/config/repositories/mongo/models");

async function login(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200);
  return res.json();
}

test("Phase 6 Unit: Filter validation, study consistency, activity trends, quiz breakdown, and topic enrichment", () => {
  assert.throws(
    () => analyticsService.parseAnalyticsFilters({ fromDate: "not-a-date" }),
    (err) => err.name === "ValidationError"
  );
  assert.throws(
    () =>
      analyticsService.parseAnalyticsFilters({
        fromDate: "2026-12-18",
        toDate: "2026-12-10",
      }),
    (err) => err.name === "ValidationError"
  );
  assert.throws(
    () => analyticsService.parseAnalyticsFilters({ difficulty: "extreme" }),
    (err) => err.name === "ValidationError"
  );

  const parsed = analyticsService.parseAnalyticsFilters({
    topicId: "t-1",
    fromDate: "2026-12-01",
    toDate: "2026-12-18",
    difficulty: "hard",
  });
  assert.equal(parsed.topicId, "t-1");
  assert.equal(parsed.difficulty, "hard");
  assert.equal(parsed.fromDate.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(parsed.toDate.toISOString(), "2026-12-18T23:59:59.999Z");

  const nowMs = new Date("2026-12-18T14:00:00.000Z").getTime();
  const consistency = analyticsService.computeStudyConsistency(
    [{ submittedAt: "2026-12-17T10:00:00.000Z" }],
    [
      { type: "MATERIAL_READ", createdAt: "2026-12-17T08:00:00.000Z" },
      { type: "AI_DOUBT", createdAt: "2026-12-16T09:00:00.000Z" },
      { type: "AI_FOLLOW_UP", createdAt: "2026-12-05T11:00:00.000Z" },
    ],
    nowMs
  );
  assert.equal(consistency.totalActiveDays, 3);
  assert.equal(consistency.activeDaysLast7, 2);
  assert.equal(consistency.activeDaysLast30, 3);
  assert.equal(consistency.currentStreakDays, 2); // Dec 17 + Dec 16 streak active ending yesterday

  const series = analyticsService.buildActivityTrendSeries(
    [
      { type: "MATERIAL_READ", createdAt: "2026-12-18T09:00:00.000Z" },
      { type: "AI_DOUBT", createdAt: "2026-12-18T09:30:00.000Z" },
      { type: "QUIZ_ATTEMPT", createdAt: "2026-12-17T10:00:00.000Z" },
    ],
    nowMs
  );
  assert.equal(series.daily14d.length, 14);
  assert.equal(series.weekly4w.length, 4);
  assert.equal(series.daily14d[13].date, "2026-12-18");
  assert.equal(series.daily14d[13].MATERIAL_READ, 1);
  assert.equal(series.daily14d[13].AI_DOUBT, 1);
  assert.equal(series.weekly4w[3].QUIZ_ATTEMPT, 1);

  const quizStats = analyticsService.buildQuizAnalytics([
    { difficulty: "easy", correctCount: 4, totalQuestions: 5, scorePercent: 80, timeTakenSec: 50 },
    { difficulty: "hard", correctCount: 2, totalQuestions: 4, scorePercent: 50, timeTakenSec: 90 },
  ]);
  assert.equal(quizStats.totalCorrect, 6);
  assert.equal(quizStats.totalAnswered, 9);
  assert.equal(quizStats.overallAccuracy, 67);
  assert.equal(quizStats.totalQuizTimeSec, 140);
  const easyRow = quizStats.difficultyBreakdown.find((b) => b.difficulty === "easy");
  assert.equal(easyRow.accuracyPercent, 80);

  const topic = { id: "t1", topicId: "t1", title: "Trees", unitTitle: "Unit 2" };
  const enrichedImproving = analyticsService.computeSingleTopicMastery(
    topic,
    [
      { submittedAt: "2026-12-15T10:00:00.000Z", scorePercent: 50 },
      { submittedAt: "2026-12-18T10:00:00.000Z", scorePercent: 85 },
    ],
    [],
    { now: nowMs }
  );
  assert.equal(enrichedImproving.averageAccuracy, 68);
  assert.equal(enrichedImproving.bestScore, 85);
  assert.equal(enrichedImproving.performanceTrendDirection, "improving");

  const enrichedNoData = analyticsService.computeSingleTopicMastery(topic, [], [], { now: nowMs });
  assert.equal(enrichedNoData.averageAccuracy, null);
  assert.equal(enrichedNoData.bestScore, null);
  assert.equal(enrichedNoData.performanceTrendDirection, "no_data");
});

test("Phase 6 LocalStore HTTP E2E: Overview, filters, N+1 elimination, confidence gaps, CSV export & RBAC isolation", async () => {
  const prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "phase6-test-secret-key-min-32-chars!!";
  const store = new LocalStore({ persistToDisk: false });

  // Seed empty analytics course and formula-injection student name test data
  store.data.users.push(
    {
      id: "u-other-teacher",
      name: "Other Prof",
      email: "otherprof@edu.local",
      role: "Teacher",
      passwordHash: store.data.users.find((u) => u.role === "Teacher").passwordHash,
      active: true,
      tokenVersion: 1,
    },
    {
      id: "u-student-formula",
      name: "=SUM(1,2) Student",
      email: "student3@edu.local",
      role: "Student",
      passwordHash: store.data.users.find((u) => u.role === "Student").passwordHash,
      active: true,
      tokenVersion: 1,
    }
  );
  store.data.courses.push({
    id: "course-empty",
    code: "EMPTY101",
    title: "Empty Course",
    teacherId: "u-teacher-1",
    units: [{ id: "u-e1", title: "Unit 1", topics: [{ id: "t-e1", title: "Intro" }] }],
  });
  store.data.enrolments.push(
    { id: "enr-empty", courseId: "course-empty", studentId: "u-student-1" },
    { id: "enr-s3", courseId: "c-oops-101", studentId: "u-student-formula" }
  );
  store.save();

  const { app, adapters } = createApp(store, {
    driver: "local",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
  });

  // Spy on per-student query methods to assert zero N+1 queries inside getTeacherDashboard
  const findByIdCallerIds = [];
  let perStudentAttemptCalls = 0;
  let perStudentActivityCalls = 0;
  const origFindById = adapters.repos.users.findById.bind(adapters.repos.users);
  adapters.repos.users.findById = (id, ...rest) => {
    findByIdCallerIds.push(id);
    return origFindById(id, ...rest);
  };
  const origAttemptsByStudent = adapters.repos.attempts.listByStudentAndCourse.bind(
    adapters.repos.attempts
  );
  adapters.repos.attempts.listByStudentAndCourse = (...args) => {
    perStudentAttemptCalls += 1;
    return origAttemptsByStudent(...args);
  };
  const origActivitiesByStudent = adapters.repos.activities.listByStudentAndCourse.bind(
    adapters.repos.activities
  );
  adapters.repos.activities.listByStudentAndCourse = (...args) => {
    perStudentActivityCalls += 1;
    return origActivitiesByStudent(...args);
  };

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const otherTeacher = await login(baseUrl, "otherprof@edu.local", "Teacher@123");
    const student1 = await login(baseUrl, "student@edu.local", "Student@123");
    const student2 = await login(baseUrl, "student3@edu.local", "Student@123");

    // 1. Empty dataset analytics verification
    const emptyStu = await fetch(`${baseUrl}/analytics/course/course-empty/student-dashboard`, {
      headers: { Authorization: `Bearer ${student1.token}` },
    });
    assert.equal(emptyStu.status, 200);
    const emptyBody = await emptyStu.json();
    assert.equal(emptyBody.dashboard.overallProgress, 0);
    assert.equal(emptyBody.dashboard.topicsNotStartedCount, 1);
    assert.equal(emptyBody.dashboard.quizAnalytics.totalAttempts, 0);

    // 2. RBAC & Student self-isolation & invalid filter handling
    const teacherOverview = await fetch(`${baseUrl}/analytics/student/overview`, {
      headers: { Authorization: `Bearer ${teacher.token}` },
    });
    assert.equal(teacherOverview.status, 403);

    const crossStudent = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/student-dashboard?studentId=u-student-formula`,
      { headers: { Authorization: `Bearer ${student1.token}` } }
    );
    assert.equal(crossStudent.status, 403);

    const crossTeacher = await fetch(`${baseUrl}/analytics/course/c-oops-101/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${otherTeacher.token}` },
    });
    assert.equal(crossTeacher.status, 403);

    const invalidDateRes = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/student-dashboard?fromDate=bad-date`,
      { headers: { Authorization: `Bearer ${student1.token}` } }
    );
    assert.equal(invalidDateRes.status, 400);

    const badStudentFilterRes = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/teacher-dashboard?studentId=u-nonexistent`,
      { headers: { Authorization: `Bearer ${teacher.token}` } }
    );
    assert.equal(badStudentFilterRes.status, 404);

    // 3. Cross-course Student overview
    const ovRes = await fetch(`${baseUrl}/analytics/student/overview`, {
      headers: { Authorization: `Bearer ${student1.token}` },
    });
    assert.equal(ovRes.status, 200);
    const { overview } = await ovRes.json();
    assert.equal(overview.totalCoursesEnrolled, 3);
    assert.ok(overview.totalAttempts >= 1);
    assert.ok(overview.studyConsistency.totalActiveDays >= 1);

    // 4. Filtered Student dashboard & quiz attempt review endpoint
    const stuDashRes = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/student-dashboard?topicId=t-oops-1`,
      { headers: { Authorization: `Bearer ${student1.token}` } }
    );
    assert.equal(stuDashRes.status, 200);
    const { dashboard: stuDash } = await stuDashRes.json();
    assert.equal(stuDash.topicMastery.length, 1);
    assert.equal(stuDash.topicMastery[0].topicId, "t-oops-1");
    assert.ok(stuDash.availableTopics.length >= 2);
    assert.equal(stuDash.activityTrends.daily14d.length, 14);
    assert.equal(stuDash.activityTrends.weekly4w.length, 4);
    assert.ok(stuDash.quizAnalytics.difficultyBreakdown.length === 3);

    const attRes = await fetch(
      `${baseUrl}/assessment/course/c-oops-101/attempts?topicId=t-oops-1`,
      { headers: { Authorization: `Bearer ${student1.token}` } }
    );
    assert.equal(attRes.status, 200);
    const attJson = await attRes.json();
    assert.ok(attJson.attempts.every((a) => a.topicId === "t-oops-1"));

    // Student2 submits an attempt so topic gap logic sees 2 distinct students
    const qBuild = await fetch(`${baseUrl}/quizzes/course/c-oops-101/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student2.token}` },
      body: JSON.stringify({ topicId: "t-oops-1", count: 2 }),
    });
    assert.equal(qBuild.status, 200);
    const built = await qBuild.json();
    if (built.questions.length > 0) {
      await fetch(`${baseUrl}/assessment/course/c-oops-101/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${student2.token}` },
        body: JSON.stringify({
          topicId: "t-oops-1",
          difficulty: built.difficulty,
          answers: built.questions.map((q) => ({ questionId: q.id, selectedIndex: 0 })),
        }),
      });
    }

    // 5. Teacher dashboard: assert ZERO N+1 queries and complete Stage 6.5/6.6/6.8 payload
    findByIdCallerIds.length = 0;
    perStudentAttemptCalls = 0;
    perStudentActivityCalls = 0;
    const tDashRes = await fetch(`${baseUrl}/analytics/course/c-oops-101/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${teacher.token}` },
    });
    assert.equal(tDashRes.status, 200);
    assert.deepEqual(
      findByIdCallerIds,
      [teacher.user.id],
      "users.findById should only run once for authMiddleware, never N+1 per enrolled student"
    );
    assert.equal(
      perStudentAttemptCalls,
      0,
      "getTeacherDashboard must not call attempts.listByStudentAndCourse per student"
    );
    assert.equal(
      perStudentActivityCalls,
      0,
      "getTeacherDashboard must not call activities.listByStudentAndCourse per student"
    );
    const { dashboard: tDash } = await tDashRes.json();
    assert.ok(tDash.activeStudentsCount >= 1);
    assert.ok(typeof tDash.quizParticipationPercent === "number");
    assert.ok(typeof tDash.classMasteryAverage === "number");
    assert.ok(Array.isArray(tDash.classTrendSeries));
    assert.ok(Array.isArray(tDash.difficultyGaps));
    assert.ok(tDash.difficultyGaps.every((g) => g.measuredFacts && g.inferredInsight));
    assert.ok(
      tDash.difficultyGaps.some((g) => g.sampleConfidence === "low_sample" || g.sampleConfidence === "sufficient")
    );
    assert.ok(Array.isArray(tDash.studentPerformanceTable));
    assert.ok(Array.isArray(tDash.materialEffectiveness));

    // 6. Teacher students CSV export with formula injection neutralization
    const csvRes = await fetch(
      `${baseUrl}/analytics/course/c-oops-101/teacher-export?section=students`,
      { headers: { Authorization: `Bearer ${teacher.token}` } }
    );
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes("Student Name,Student Email,Average Score (%)"));
    assert.ok(csvText.includes("'=SUM(1,2) Student"));
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});

test("Phase 6 Live MongoDB Parity: Student overview, date-filtered dashboard, teacher batch analytics & export on rs0", async () => {
  loadEnvFile();
  if (!process.env.MONGODB_URI) {
    process.env.MONGODB_URI = "mongodb://127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0";
  }
  await connectToMongo({ uri: process.env.MONGODB_URI });

  const suffix = new mongoose.Types.ObjectId().toHexString().slice(-6);
  const createdCourseIds = [];

  const { app } = createApp(null, {
    driver: "mongo",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
  });
  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    const topicId = `t-ph6-${suffix}`;
    const cRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: `PH6_${suffix}`,
        title: `Phase 6 Analytics Mongo Course ${suffix}`,
        units: [{ title: "Unit 1", topics: [{ id: topicId, title: "Heap Structures" }] }],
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

    await fetch(`${baseUrl}/materials/course/${course.id}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId }),
    });

    const today = new Date().toISOString().slice(0, 10);
    const stuRes = await fetch(
      `${baseUrl}/analytics/course/${course.id}/student-dashboard?topicId=${topicId}&fromDate=${today}&toDate=${today}`,
      { headers: { Authorization: `Bearer ${student.token}` } }
    );
    assert.equal(stuRes.status, 200);
    const stuJson = await stuRes.json();
    assert.equal(stuJson.dashboard.studyConsistency.activeDaysLast7 >= 1, true);
    assert.equal(stuJson.dashboard.topicMastery.length, 1);

    const ovRes = await fetch(`${baseUrl}/analytics/student/overview`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(ovRes.status, 200);
    const ovJson = await ovRes.json();
    assert.ok(ovJson.overview.courses.some((c) => c.courseId === course.id));

    const teaRes = await fetch(`${baseUrl}/analytics/course/${course.id}/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${teacher.token}` },
    });
    assert.equal(teaRes.status, 200);
    const teaJson = await teaRes.json();
    assert.equal(teaJson.dashboard.enrolledStudents, 1);
    assert.equal(teaJson.dashboard.activeStudentsCount, 1);
    assert.equal(teaJson.dashboard.studentPerformanceTable.length, 1);
    assert.equal(teaJson.dashboard.difficultyGaps[0].sampleConfidence, "low_sample");

    const expRes = await fetch(
      `${baseUrl}/analytics/course/${course.id}/teacher-export?section=students`,
      { headers: { Authorization: `Bearer ${teacher.token}` } }
    );
    assert.equal(expRes.status, 200);
    const csv = await expRes.text();
    assert.ok(csv.includes("Student Name,Student Email,Average Score (%)"));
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
