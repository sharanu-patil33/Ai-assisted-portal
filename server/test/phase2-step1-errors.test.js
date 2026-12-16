const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

const { createApp } = require("../src/app");
const { LocalStore, createInitialData } = require("../src/config/store");
const { createAdapters } = require("../src/config/adapters");
const { InfrastructureError } = require("../src/models/domainErrors");
const { asyncHandler } = require("../src/middleware/asyncHandler");
const { errorHandler } = require("../src/middleware/errorHandler");

test("Step 1: Layer 4 composition separates repositories/adapters and does not expose raw store", () => {
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());
  const adapters = createAdapters(store);

  assert.equal(adapters.store, undefined);
  assert.equal(typeof adapters.repos.users.findById, "function");
  assert.equal(typeof adapters.retrievalAdapter.searchApprovedChunks, "function");
  assert.throws(() => adapters.repos.materials.listByCourse(""), /courseId is required/);
  assert.throws(() => adapters.repos.chunks.listByCourse(null), /courseId is required/);
});

test("Step 1: Malformed JSON returns 400 INVALID_JSON over real HTTP route", async () => {
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());
  const { app } = createApp(store);
  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.error.code, "INVALID_JSON");
  } finally {
    server.close();
  }
});

test("Step 1: InfrastructureError maps to 503/504, asyncHandler catches async errors, and prod mode masks 5xx", async () => {
  const miniApp = express();
  miniApp.get(
    "/boom-503",
    asyncHandler(async () => {
      throw new InfrastructureError("Sensitive internal DB connection string leaked", null, 503);
    })
  );
  miniApp.get(
    "/boom-504",
    asyncHandler(async () => {
      throw new InfrastructureError("Upstream timed out", null, 504);
    })
  );
  miniApp.get("/boom-500", () => {
    throw new Error("C:\\secret\\path\\crash");
  });
  miniApp.use(errorHandler);

  const server = miniApp.listen(0);
  const { port } = server.address();
  const prevEnv = process.env.NODE_ENV;

  try {
    process.env.NODE_ENV = "production";
    const r503 = await fetch(`http://127.0.0.1:${port}/boom-503`);
    const b503 = await r503.json();
    assert.equal(r503.status, 503);
    assert.equal(b503.error.code, "INFRASTRUCTURE_ERROR");
    assert.ok(!b503.error.message.includes("Sensitive"));

    const r504 = await fetch(`http://127.0.0.1:${port}/boom-504`);
    assert.equal(r504.status, 504);

    const r500 = await fetch(`http://127.0.0.1:${port}/boom-500`);
    const b500 = await r500.json();
    assert.equal(r500.status, 500);
    assert.ok(!b500.error.message.includes("secret"));
  } finally {
    process.env.NODE_ENV = prevEnv;
    server.close();
  }
});
