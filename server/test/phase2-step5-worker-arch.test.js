const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const { createApp } = require("../src/app");
const { LocalStore, createInitialData } = require("../src/config/store");
const { createAdapters } = require("../src/config/adapters");
const {
  processIngestionJob,
  recoverStaleJobs,
} = require("../src/workers/ingestionWorker");

const SERVER_SRC = path.join(__dirname, "..", "src");

function collectJsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJsFiles(full));
    else if (entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

test("Step 5: Five-Layer Architecture Boundary & Lab 3 B3 Folder Structure Verification", () => {
  const topDirs = fs
    .readdirSync(SERVER_SRC, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  assert.deepEqual(topDirs, ["config", "middleware", "models", "modules", "workers"]);

  const allFiles = collectJsFiles(SERVER_SRC);
  for (const file of allFiles) {
    const rel = path.relative(SERVER_SRC, file).replace(/\\/g, "/");
    const content = fs.readFileSync(file, "utf8");

    if (rel.startsWith("modules/") && (rel.endsWith("Service.js") || rel.endsWith("Orchestrator.js"))) {
      assert.ok(!/require\(["']express["']\)/.test(content), `${rel} must not import express`);
      assert.ok(!/require\(["']multer["']\)/.test(content), `${rel} must not import multer`);
      assert.ok(!/require\(["']fs["']\)/.test(content), `${rel} must not import fs`);
      assert.ok(!/require\(["']mongoose["']\)/.test(content), `${rel} must not import mongoose`);
      assert.ok(!/config\/store/.test(content), `${rel} must not import store.js`);
    }

    if (rel.startsWith("middleware/") || rel.endsWith("Routes.js")) {
      assert.ok(
        !/adapters\.repos\.\w+\.\w+/.test(content),
        `${rel} must not call adapters.repos methods directly (Layer 2 -> Layer 4 violation)`
      );
      assert.ok(
        !/workers\/ingestionWorker/.test(content),
        `${rel} must not import workers directly`
      );
    }

    if (rel === "modules/quizzes/quizRoutes.js") {
      assert.ok(
        !/analyticsService/.test(content),
        "quizRoutes.js must delegate adaptive orchestration through quizService"
      );
    }

    if (rel.startsWith("workers/")) {
      assert.ok(!/adapters\.repos/.test(content), `${rel} must call Layer 3 orchestrator only`);
      assert.ok(!/\.catch\(\(\)\s*=>\s*\{\}\)/.test(content), `${rel} must not swallow promise rejections`);
    }
  }
});

test("Step 5: Transient OCR retries, Worker exponential backoff, idempotency & stale-job recovery", async () => {
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());
  const adapters = createAdapters(store);

  // 1. OCR adapter transient retry (<= 2 transient retries)
  let ocrCalls = 0;
  const pages = await adapters.ocrAdapter.extractPages({
    fileType: "PDF",
    transientOcrMaxRetries: 2,
    transientOcrDelaysMs: [5, 5],
    extractWithOcrEngine: async () => {
      ocrCalls += 1;
      if (ocrCalls < 3) {
        const err = new Error("Temporary OCR glitch");
        err.transient = true;
        throw err;
      }
      return [{ pageNumber: 1, text: "Recovered scanned text content." }];
    },
  });
  assert.equal(ocrCalls, 3);
  assert.equal(pages.length, 1);

  // 2. Worker job backoff retries (maxRetries: 3) + terminal DEAD-LETTER failure + audit log
  let extCalls = 0;
  adapters.textExtractor = {
    async extractPages() {
      extCalls += 1;
      throw new Error("Transient extraction boom");
    },
  };
  const jobId = "job-transient-retry";
  adapters.repos.materials.create({
    id: "mat-retry-1",
    courseId: "c-oops-101",
    topicId: "t-oops-1",
    fileName: "RetryTest.txt",
    fileType: "TXT",
    isScanned: false,
    version: 1,
    status: "PENDING",
    active: true,
    approved: true,
    chunkCount: 0,
    errorReason: null,
    uploadedBy: "u-teacher-1",
    versions: [{ version: 1, fileName: "RetryTest.txt", status: "PENDING" }],
  });
  adapters.repos.jobs.create({
    id: jobId,
    courseId: "c-oops-101",
    materialId: "mat-retry-1",
    version: 1,
    status: "PENDING",
    attempts: 0,
    maxRetries: 3,
    nextRunAt: new Date().toISOString(),
    lockedAt: null,
    payload: {
      materialId: "mat-retry-1",
      courseId: "c-oops-101",
      topicId: "t-oops-1",
      fileName: "RetryTest.txt",
      fileType: "TXT",
      isScanned: false,
      version: 1,
      contentText: "Retry sample text",
    },
  });

  // Attempt 1 -> scheduled PENDING retry #1
  const r1 = await processIngestionJob(jobId, adapters, {
    disableAutoRetryTimer: true,
    backoffMs: [10, 20, 30],
  });
  assert.equal(r1.status, "PENDING");
  assert.equal(r1.retryScheduled, true);
  assert.equal(r1.retryDelayMs, 10);

  // Attempts 2 & 3 -> scheduled retries #2 & #3
  const r2 = await processIngestionJob(jobId, adapters, {
    disableAutoRetryTimer: true,
    backoffMs: [10, 20, 30],
  });
  assert.equal(r2.retryDelayMs, 20);
  const r3 = await processIngestionJob(jobId, adapters, {
    disableAutoRetryTimer: true,
    backoffMs: [10, 20, 30],
  });
  assert.equal(r3.retryDelayMs, 30);

  // Attempt 4 exceeds maxRetries=3 -> terminal FAILED dead-letter
  const r4 = await processIngestionJob(jobId, adapters, {
    disableAutoRetryTimer: true,
    backoffMs: [10, 20, 30],
  });
  assert.equal(r4.status, "FAILED");
  assert.equal(r4.retryScheduled, false);
  assert.equal(extCalls, 4);
  assert.equal(adapters.repos.materials.findById("mat-retry-1", "c-oops-101").status, "FAILED");
  assert.ok(adapters.repos.auditLogs.list(20).some((l) => l.action === "INGESTION_FAILED"));

  // 3. Idempotency: already INDEXED job skipped without duplicating chunks
  adapters.repos.jobs.create({
    id: "job-done-1",
    courseId: "c-oops-101",
    materialId: "mat-retry-1",
    version: 1,
    status: "INDEXED",
    attempts: 1,
    maxRetries: 3,
    payload: {},
  });
  const skipped = await processIngestionJob("job-done-1", adapters);
  assert.deepEqual(skipped, { skipped: true, status: "INDEXED" });

  // 4. Stale PROCESSING job recovery on startup
  adapters.repos.jobs.create({
    id: "job-stale-1",
    courseId: "c-oops-101",
    materialId: "mat-retry-1",
    version: 1,
    status: "PROCESSING",
    attempts: 1,
    maxRetries: 3,
    lockedAt: new Date(Date.now() - 300000).toISOString(),
    payload: {},
  });
  const recovered = await recoverStaleJobs(adapters, 120000);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].action, "REQUEUED");
  assert.equal(adapters.repos.jobs.findById("job-stale-1").status, "PENDING");
  assert.equal(adapters.repos.jobs.findById("job-stale-1").lockedAt, null);

  // 5. Adaptive quiz builder works through HTTP route after quizRoutes decoupling
  const { app } = createApp(store);
  const server = app.listen(0);
  const { port } = server.address();
  try {
    const sLogin = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "student@edu.local", password: "Student@123" }),
    }).then((r) => r.json());
    const buildRes = await fetch(`http://127.0.0.1:${port}/api/quizzes/course/c-oops-101/build`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sLogin.token}`,
      },
      body: JSON.stringify({ topicId: "t-oops-1", count: 2 }),
    });
    const buildBody = await buildRes.json();
    assert.equal(buildRes.status, 200);
    assert.ok(["easy", "medium", "hard"].includes(buildBody.difficulty));
  } finally {
    server.close();
  }
});
