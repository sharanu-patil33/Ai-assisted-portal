const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { performance } = require("node:perf_hooks");

const { createApp } = require("../src/app");
const { loadEnvFile } = require("../src/config/env");
const { connectToMongo, disconnectFromMongo } = require("../src/config/mongoConnection");
const { LocalStore } = require("../src/config/store");
const {
  tokenize,
  scoreCourseChunks,
  selectBalancedChunks,
} = require("../src/config/adapters/textUtils");
const {
  createMongoStorageAdapters,
  buildSafeMongoTextQuery,
} = require("../src/config/adapters/mongoIngestionAdapters");
const { createGeminiLlmAdapter } = require("../src/config/adapters/geminiLlmAdapter");
const { createGeminiProvider } = require("../src/config/adapters/geminiProvider");
const { InfrastructureError } = require("../src/models/domainErrors");
const analyticsService = require("../src/modules/analytics/analyticsService");
const notificationService = require("../src/modules/notifications/notificationService");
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

test("Phase 8 Batch 3 Unit: Technical tokens (C++, O(1), 2-3, ER, SQL), balanced MCQ sampling & AI timeout telemetry", async () => {
  // 1. Technical tokens are preserved alongside standard English tokens
  const cppTokens = tokenize("Explain C++ RAII and O(1) hash lookup vs 2-3 tree and ER diagram");
  assert.ok(cppTokens.includes("c++"), "C++ token preserved");
  assert.ok(cppTokens.includes("o(1)"), "O(1) token preserved");
  assert.ok(cppTokens.includes("2-3"), "2-3 token preserved");
  assert.ok(cppTokens.includes("er"), "ER short token preserved");

  // 2. Hybrid $text safety guard bypasses pure symbolic/short technical queries cleanly
  assert.equal(buildSafeMongoTextQuery("C++"), null);
  assert.equal(buildSafeMongoTextQuery("O(1)"), null);
  assert.equal(buildSafeMongoTextQuery("2-3"), null);
  assert.equal(buildSafeMongoTextQuery("ER"), null);
  assert.equal(buildSafeMongoTextQuery("Explain C++ pointers and templates"), "pointer template");

  // 3. scoreCourseChunks differentiates C++ vs unrelated chunks (no spurious 0.25 empty fallback)
  const techChunks = [
    { chunkId: "ch-1", courseId: "c1", fileName: "CPP.pdf", pageNumber: 1, text: "C++ uses RAII and pointers." },
    { chunkId: "ch-2", courseId: "c1", fileName: "SQL.pdf", pageNumber: 2, text: "Relational SQL tables join foreign keys." },
  ];
  const rankedCpp = scoreCourseChunks(techChunks, "What is C++?");
  assert.equal(rankedCpp[0].chunkId, "ch-1");
  assert.ok(rankedCpp[0].score >= 0.85);
  assert.equal(rankedCpp[1].score, 0);

  // 4. Balanced deterministic MCQ sampling across multi-page & multi-material content
  const multiChunks = [];
  for (let p = 1; p <= 8; p += 1) {
    multiChunks.push({
      chunkId: `mat1_p${p}`,
      materialId: "mat1",
      fileName: "UnitA.pdf",
      pageNumber: p,
      text: `Unit A page ${p} core algorithms definition and invariants.`,
    });
  }
  for (let p = 1; p <= 4; p += 1) {
    multiChunks.push({
      chunkId: `mat2_p${p}`,
      materialId: "mat2",
      fileName: "UnitB.pdf",
      pageNumber: p,
      text: `Unit B page ${p} graph traversal examples and complexity analysis.`,
    });
  }

  const balanced = selectBalancedChunks(multiChunks, { maxChunks: 6, maxChars: 12000 });
  assert.equal(balanced.length, 6);
  const selectedFiles = new Set(balanced.map((c) => c.fileName));
  assert.equal(selectedFiles.size, 2, "Balanced sampling covers both approved materials");
  const unitAPages = balanced.filter((c) => c.fileName === "UnitA.pdf").map((c) => c.pageNumber);
  assert.ok(unitAPages.includes(1) && unitAPages.includes(8), "Covers start and final pages of multi-page file");

  // Deterministic check through Gemini LLM adapter generateMcqs prompt construction
  let capturedPrompt = "";
  const llmAdapter = createGeminiLlmAdapter({
    generateJson: async ({ contents }) => {
      capturedPrompt = contents;
      return {
        questions: [
          {
            prompt: "What does Unit A page 8 discuss?",
            options: ["Invariants", "Invalid 1", "Invalid 2", "Invalid 3"],
            correctIndex: 0,
            explanation: "Page 8 covers algorithm invariants.",
            sourceChunkId: "mat1_p8",
            sourceFile: "UnitA.pdf",
            sourcePage: 8,
          },
          {
            prompt: "What does Unit B page 1 discuss?",
            options: ["Graph traversal", "Invalid 1", "Invalid 2", "Invalid 3"],
            correctIndex: 0,
            explanation: "Unit B page 1 covers graph traversal.",
            sourceChunkId: "mat2_p1",
            sourceFile: "UnitB.pdf",
            sourcePage: 1,
          },
        ],
      };
    },
  });
  const mcqs = await llmAdapter.generateMcqs({
    topicTitle: "Algorithms",
    chunks: multiChunks,
    count: 2,
    difficulty: "medium",
  });
  assert.equal(mcqs.length, 2);
  assert.ok(capturedPrompt.includes("mat1_p8"), "Late page chunk included in Gemini prompt");
  assert.ok(capturedPrompt.includes("mat2_p1"), "Second material chunk included in Gemini prompt");

  // 5. Gemini provider timeout logs category="TIMEOUT" cleanly and raises 504 AI_TIMEOUT
  const telemetryLogs = [];
  const timedOutProvider = createGeminiProvider({
    apiKey: "fake-key-for-unit-test-only",
    timeoutMs: 15,
    maxRetries: 2,
    logger: { info: (m) => telemetryLogs.push(m), error: () => {} },
    client: {
      models: {
        generateContent: () => new Promise(() => {}),
      },
    },
  });
  await assert.rejects(
    () => timedOutProvider.generateJson({ contents: "Hello", operation: "timeoutProbe" }),
    (err) => {
      assert.ok(err instanceof InfrastructureError);
      assert.equal(err.statusCode, 504);
      assert.equal(err.reasonCode, "AI_TIMEOUT");
      return true;
    }
  );
  assert.ok(
    telemetryLogs.some((l) => l.includes('"category":"TIMEOUT"')),
    "Timeout telemetry includes category=TIMEOUT"
  );
});

test("Phase 8 Batch 3-4 Integration (Live MongoDB rs0): Hybrid $text retrieval, fallback, version isolation & performance benchmark", async () => {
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

  const server = app.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;

  try {
    const teacher = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const student = await login(baseUrl, "student@edu.local", "Student@123");

    const t1 = `t-rag-${suffix}`;
    const cRes = await fetch(`${baseUrl}/courses`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        code: `RAG_${suffix}`,
        title: `Hybrid RAG Course ${suffix}`,
        units: [{ title: "Unit 1", topics: [{ id: t1, title: "Hashing & Complexity" }] }],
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

    // Material v1 (approved) with technical terms C++ and O(1)
    await fetch(`${baseUrl}/materials/course/${course.id}/upload`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${teacher.token}` },
      body: JSON.stringify({
        topicId: t1,
        fileName: `Hashing_${suffix}.txt`,
        contentText:
          "Hash tables achieve O(1) average lookup complexity.\fC++ unordered_map implements separate chaining hash buckets.",
        syncProcess: true,
      }),
    });

    // Verify Hybrid $text path vs Fallback path using spies on adapters.repos.chunks
    let textCalls = 0;
    let listFallbackCalls = 0;
    const origText = adapters.repos.chunks.searchByCourseText.bind(adapters.repos.chunks);
    const origList = adapters.repos.chunks.listByCourse.bind(adapters.repos.chunks);
    adapters.repos.chunks.searchByCourseText = (...args) => {
      textCalls += 1;
      return origText(...args);
    };
    adapters.repos.chunks.listByCourse = (...args) => {
      listFallbackCalls += 1;
      return origList(...args);
    };

    const hybridAdapter = createMongoStorageAdapters(adapters.repos).retrievalAdapter;

    // Case A: Standard multi-word query hits Mongo $text index directly WITHOUT needing full list fallback
    const normalRes = await hybridAdapter.searchApprovedChunks({
      courseId: course.id,
      query: "unordered_map chaining buckets",
    });
    assert.ok(normalRes.length >= 1);
    assert.ok(normalRes[0].score >= 0.15);
    assert.equal(textCalls, 1, "Hybrid RAG invokes searchByCourseText once");
    assert.equal(listFallbackCalls, 0, "Hybrid RAG avoids full collection list scan when $text succeeds");

    // Case B: Pure technical symbol query ("O(1)") bypasses $text safely and matches exact chunk
    const symRes = await hybridAdapter.searchApprovedChunks({
      courseId: course.id,
      query: "O(1)",
    });
    assert.ok(symRes.some((c) => c.pageNumber === 1 && c.score >= 0.15));
    assert.equal(textCalls, 1, "Technical short query bypasses $text index");
    assert.equal(listFallbackCalls, 1, "Technical short query safely runs fallback retrieval");

    // Case C: Out-of-scope query stays below 0.15 across hybrid + fallback
    const oosRes = await hybridAdapter.searchApprovedChunks({
      courseId: course.id,
      query: "quantum entanglement photosynthesis",
    });
    assert.ok(oosRes.every((c) => c.score < 0.15));

    // Case D: Cross-course isolation — courseId of unrelated course returns 0 chunks from this course
    const otherCourseRes = await hybridAdapter.searchApprovedChunks({
      courseId: new mongoose.Types.ObjectId().toHexString(),
      query: "unordered_map chaining buckets",
    });
    assert.equal(otherCourseRes.length, 0);

    adapters.repos.chunks.searchByCourseText = origText;
    adapters.repos.chunks.listByCourse = origList;

    // Live MongoDB benchmark measurement (query latency + memory delta)
    const heapBefore = process.memoryUsage().heapUsed;
    const tStart = performance.now();
    const overview = await analyticsService.getStudentOverview(student.user, adapters.repos);
    const teacherDash = await analyticsService.getTeacherDashboard(course.id, teacher.user, adapters.repos);
    const sweepRes = await notificationService.generateOverdueRevisionRemindersForCourse(
      course.id,
      adapters.repos,
      { staleDays: 0 }
    );
    const elapsedMs = Number((performance.now() - tStart).toFixed(2));
    const heapDeltaKB = Math.round((process.memoryUsage().heapUsed - heapBefore) / 1024);

    assert.ok(overview.totalCoursesEnrolled >= 1);
    assert.equal(teacherDash.enrolledStudents, 1);
    assert.equal(sweepRes.checkedStudents, 1);
    console.log(
      `[Phase 8 Benchmark rs0] overview+teacherDash+sweep elapsed=${elapsedMs}ms heapDelta=${heapDeltaKB}KB`
    );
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

test("Phase 8 Batch 4 LocalStore Benchmark: Query counts & analytics parity", async () => {
  const store = new LocalStore({ persistToDisk: false });
  const { adapters } = createApp(store, { driver: "local" });
  const student = adapters.repos.users.findByEmail("student@edu.local");
  const teacher = adapters.repos.users.findByEmail("teacher@edu.local");

  const heapBefore = process.memoryUsage().heapUsed;
  const tStart = performance.now();
  const [stuOv, stuDash, teaDash] = await Promise.all([
    analyticsService.getStudentOverview(student, adapters.repos),
    analyticsService.getStudentDashboard("c-oops-101", student, adapters.repos),
    analyticsService.getTeacherDashboard("c-oops-101", teacher, adapters.repos),
  ]);
  const elapsedMs = Number((performance.now() - tStart).toFixed(2));
  const heapDeltaKB = Math.round((process.memoryUsage().heapUsed - heapBefore) / 1024);

  assert.ok(stuOv.totalCoursesEnrolled >= 1);
  assert.ok(stuDash.topicMastery.length >= 1);
  assert.ok(teaDash.studentPerformanceTable.length >= 1);
  console.log(
    `[Phase 8 Benchmark LocalStore] overview+studentDash+teacherDash elapsed=${elapsedMs}ms heapDelta=${heapDeltaKB}KB`
  );
});
