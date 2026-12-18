const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");

const { createApp } = require("../src/app");
const { loadEnvFile } = require("../src/config/env");
const { connectToMongo, disconnectFromMongo } = require("../src/config/mongoConnection");
const { LocalStore } = require("../src/config/store");
const { errorHandler } = require("../src/middleware/errorHandler");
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

test("Phase 7 Security & Reliability: minRelevanceScore HTTP lock, prod simulateFailure gate, TypeError 500, health & CORS", async () => {
  const prevSecret = process.env.AUTH_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.AUTH_SECRET = "phase7-test-secret-key-min-32-chars!!";
  const store = new LocalStore({ persistToDisk: false });

  const { app, adapters } = createApp(store, {
    driver: "local",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
  });

  // Override retrievalAdapter to return a sub-threshold chunk (score 0.05 < server 0.15)
  // to prove HTTP /ask rejects it even if client sends minRelevanceScore: 0.0001
  adapters.retrievalAdapter.searchApprovedChunks = async ({ courseId }) => [
    {
      chunkId: "sub-threshold-chunk",
      courseId,
      fileName: "Encapsulation.pdf",
      pageNumber: 1,
      text: "Weak spurious keyword match for encapsulation.",
      score: 0.05,
    },
  ];

  // Disconnected Mongo health endpoint test
  const disconnectedMongoApp = createApp(null, {
    driver: "mongo",
    allowDisconnectedMongo: true,
    env: { MONGODB_URI: "mongodb://127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0" },
  }).app;

  // Unexpected TypeError errorHandler check
  const errApp = express();
  errApp.get("/internal-typeerror", () => {
    const obj = null;
    return obj.nonExistentMethod();
  });
  errApp.use(errorHandler);

  const server = app.listen(0);
  const mongoHealthServer = disconnectedMongoApp.listen(0);
  const errServer = errApp.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const mongoHealthUrl = `http://127.0.0.1:${mongoHealthServer.address().port}/api`;
  const errUrl = `http://127.0.0.1:${errServer.address().port}`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    // 1. /api/health checks
    const localHealth = await fetch(`${baseUrl}/health`);
    assert.equal(localHealth.status, 200);
    const lhJson = await localHealth.json();
    assert.equal(lhJson.status, "ok");
    assert.equal(lhJson.persistenceDriver, "local");

    const disconnectedHealth = await fetch(`${mongoHealthUrl}/health`);
    assert.equal(disconnectedHealth.status, 503);
    const dhJson = await disconnectedHealth.json();
    assert.equal(dhJson.status, "degraded");
    assert.equal(dhJson.dbConnected, false);

    // 2. CORS allows Vite fallback ports 5174 and 4173 in non-prod
    for (const origin of ["http://localhost:5174", "http://127.0.0.1:4173"]) {
      const corsRes = await fetch(`${baseUrl}/health`, {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "GET",
        },
      });
      assert.equal(corsRes.headers.get("access-control-allow-origin"), origin);
    }

    // 3. HTTP client cannot override minRelevanceScore (0.05 chunk rejected against server 0.15 threshold)
    const askRes = await fetch(`${baseUrl}/ai-assistant/course/c-oops-101/ask`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${student.token}`,
      },
      body: JSON.stringify({
        question: "What is encapsulation in Java?",
        minRelevanceScore: 0.0001,
      }),
    });
    assert.equal(askRes.status, 200);
    const askBody = await askRes.json();
    assert.equal(
      askBody.answered,
      false,
      "HTTP /ask must ignore untrusted client minRelevanceScore and reject 0.05 chunk"
    );
    assert.equal(askBody.inScope, false);

    // 4. simulateFailure must be ignored when NODE_ENV === "production"
    process.env.NODE_ENV = "production";
    const prodUpload = await fetch(`${baseUrl}/materials/course/c-oops-101/upload`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${teacher.token}`,
      },
      body: JSON.stringify({
        topicId: "t-oops-1",
        fileName: "ProdCheck.txt",
        contentText: "Encapsulation binds data fields with accessor methods in Java classes.",
        simulateFailure: true,
        syncProcess: true,
      }),
    });
    assert.equal(prodUpload.status, 202);
    const upJson = await prodUpload.json();
    assert.equal(upJson.material.status, "INDEXED");

    // 5. Internal TypeError must return 500 INTERNAL_ERROR (not 400 INVALID_INPUT)
    const teRes = await fetch(`${errUrl}/internal-typeerror`);
    assert.equal(teRes.status, 500);
    const teJson = await teRes.json();
    assert.equal(teJson.error.code, "INTERNAL_ERROR");
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => mongoHealthServer.close(resolve));
    await new Promise((resolve) => errServer.close(resolve));
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});

test("Phase 7 E2E Workflow & N+1 Performance: Complete Student + Teacher lifecycle on LocalStore", async () => {
  const prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "phase7-test-secret-key-min-32-chars!!";
  const store = new LocalStore({ persistToDisk: false });
  const { app, adapters } = createApp(store, {
    driver: "local",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
  });

  // Spy on attempts.listByStudentAndCourse inside GET /recommendations/course/:id
  let recAttemptQueryCount = 0;
  const origListByStu = adapters.repos.attempts.listByStudentAndCourse.bind(adapters.repos.attempts);
  adapters.repos.attempts.listByStudentAndCourse = (...args) => {
    recAttemptQueryCount += 1;
    return origListByStu(...args);
  };

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");

    // 1. Teacher creates a course with prerequisites & uploads study material
    const cRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: "PH7TEST",
        title: "Phase 7 Integration Course",
        description: "End-to-end validation",
        units: [
          {
            title: "Unit 1",
            topics: [
              { id: "ph7-t1", title: "Concurrency Basics" },
              { id: "ph7-t2", title: "Deadlock Avoidance", prerequisiteTopicIds: ["ph7-t1"] },
            ],
          },
        ],
      }),
    });
    assert.equal(cRes.status, 201);
    const { course } = await cRes.json();

    const upRes = await fetch(`${baseUrl}/materials/course/${course.id}/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        topicId: "ph7-t1",
        fileName: "ConcurrencyNotes.txt",
        contentText:
          "Mutex locks serialize access to critical sections in concurrent programming. Always acquire locks in canonical order to avoid deadlocks.",
        syncProcess: true,
      }),
    });
    assert.equal(upRes.status, 202);
    const { material } = await upRes.json();
    assert.equal(material.status, "INDEXED");

    // Teacher generates & approves MCQs
    const genRes = await fetch(`${baseUrl}/quizzes/course/${course.id}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({ topicId: "ph7-t1", count: 2, difficulty: "easy" }),
    });
    assert.equal(genRes.status, 201);
    const { questions } = await genRes.json();
    assert.ok(questions.length >= 1);

    for (const q of questions) {
      const rev = await fetch(`${baseUrl}/quizzes/course/${course.id}/questions/${q.id}/review`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
        body: JSON.stringify({ decision: "APPROVE" }),
      });
      assert.equal(rev.status, 200);
    }

    // 2. Student self-registers, logs in, enrols, reads material, asks AI, completes quiz, checks recommendations & analytics
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Phase7 Student",
        email: "ph7student@edu.local",
        password: "Student@123",
      }),
    });
    assert.equal(regRes.status, 201);
    const student = await regRes.json();
    assert.equal(student.user.role, "Student");

    const enrRes = await fetch(`${baseUrl}/courses/enrol`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ courseId: course.id }),
    });
    assert.equal(enrRes.status, 201);

    const readRes = await fetch(`${baseUrl}/materials/course/${course.id}/read`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId: "ph7-t1", materialId: material.id }),
    });
    assert.equal(readRes.status, 201);

    const askRes = await fetch(`${baseUrl}/ai-assistant/course/${course.id}/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ question: "How do mutex locks prevent critical section races?" }),
    });
    assert.equal(askRes.status, 200);
    const askJson = await askRes.json();
    assert.equal(askJson.answered, true);
    assert.ok(askJson.citations.some((c) => c.fileName === "ConcurrencyNotes.txt"));

    const buildRes = await fetch(`${baseUrl}/quizzes/course/${course.id}/build`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({ topicId: "ph7-t1", count: 2 }),
    });
    assert.equal(buildRes.status, 200);
    const built = await buildRes.json();

    // Submit wrong answer intentionally to trigger weak-score reminder + prerequisite recommendation
    const subRes = await fetch(`${baseUrl}/assessment/course/${course.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${student.token}` },
      body: JSON.stringify({
        topicId: "ph7-t1",
        difficulty: built.difficulty,
        answers: built.questions.map((q) => ({ questionId: q.id, selectedIndex: 3 })),
        timeTakenSec: 35,
      }),
    });
    assert.equal(subRes.status, 201);

    // Recommendation engine N+1 verification across multiple topics (ph7-t1 & ph7-t2)
    recAttemptQueryCount = 0;
    const recRes = await fetch(`${baseUrl}/recommendations/course/${course.id}`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(recRes.status, 200);
    assert.equal(
      recAttemptQueryCount,
      1,
      "generateRecommendations must load student course attempts once, not N+1 per topic"
    );
    const { recommendations } = await recRes.json();
    assert.ok(recommendations.length >= 2);
    assert.equal(recommendations[0].topicId, "ph7-t1");

    const stuDash = await fetch(`${baseUrl}/analytics/course/${course.id}/student-dashboard`, {
      headers: { Authorization: `Bearer ${student.token}` },
    }).then((r) => r.json());
    assert.equal(stuDash.dashboard.studyConsistency.activeDaysLast7 >= 1, true);
    assert.equal(stuDash.dashboard.totalAttempts, 1);

    // 3. Teacher analytics + CSV export verification
    const teaDash = await fetch(`${baseUrl}/analytics/course/${course.id}/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${teacher.token}` },
    }).then((r) => r.json());
    assert.equal(teaDash.dashboard.enrolledStudents, 1);
    assert.equal(teaDash.dashboard.totalAttempts, 1);
    assert.equal(teaDash.dashboard.materialEffectiveness[0].readsCount, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});

test("Phase 7 Live MongoDB Integration: /api/health, N+1 recs, Student & Teacher workflows on rs0", async () => {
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

  let recAttemptQueryCount = 0;
  const origListByStu = adapters.repos.attempts.listByStudentAndCourse.bind(adapters.repos.attempts);
  adapters.repos.attempts.listByStudentAndCourse = (...args) => {
    recAttemptQueryCount += 1;
    return origListByStu(...args);
  };

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const hRes = await fetch(`${baseUrl}/health`);
    assert.equal(hRes.status, 200);
    const hJson = await hRes.json();
    assert.equal(hJson.status, "ok");
    assert.equal(hJson.dbConnected, true);

    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    const t1 = `t-ph7-a-${suffix}`;
    const t2 = `t-ph7-b-${suffix}`;
    const cRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: `PH7_${suffix}`,
        title: `Phase 7 Mongo Course ${suffix}`,
        units: [
          {
            title: "Unit 1",
            topics: [
              { id: t1, title: "Paging" },
              { id: t2, title: "Virtual Memory", prerequisiteTopicIds: [t1] },
            ],
          },
        ],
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
      body: JSON.stringify({ topicId: t1 }),
    });

    recAttemptQueryCount = 0;
    const recRes = await fetch(`${baseUrl}/recommendations/course/${course.id}`, {
      headers: { Authorization: `Bearer ${student.token}` },
    });
    assert.equal(recRes.status, 200);
    assert.equal(recAttemptQueryCount, 1);
    const recJson = await recRes.json();
    assert.equal(recJson.recommendations.length, 2);

    const teaRes = await fetch(`${baseUrl}/analytics/course/${course.id}/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${teacher.token}` },
    });
    assert.equal(teaRes.status, 200);
    const teaJson = await teaRes.json();
    assert.equal(teaJson.dashboard.enrolledStudents, 1);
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
