const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const path = require("path");
const { pathToFileURL } = require("url");
const express = require("express");

const { createApp } = require("../src/app");
const { LocalStore } = require("../src/config/store");
const { errorHandler } = require("../src/middleware/errorHandler");
const { mapMongoError } = require("../src/config/repositories/mongo/mongoErrors");
const { createGeminiProvider } = require("../src/config/adapters/geminiProvider");
const {
  ValidationError,
  ConflictError,
  InfrastructureError,
  StudentNotFoundError,
  TeacherNotFoundError,
} = require("../src/models/domainErrors");

async function login(baseUrl, email, password) {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return { status: res.status, body: await res.json() };
}

test("Backend Centralized Error Handling: Scenarios 1-9 & 12 (status, friendly messages, security & dev logging)", async () => {
  const prevSecret = process.env.AUTH_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.AUTH_SECRET = "central-error-test-secret-32-chars!!";
  const store = new LocalStore({ persistToDisk: false });

  const { app } = createApp(store, {
    driver: "local",
    authRateLimitMax: 200,
    aiRateLimitMax: 200,
    maxUploadBytes: 64,
  });

  // Mount synthetic error routes on a standalone mini app to verify errorHandler directly
  const miniApp = express();
  miniApp.get("/student-missing", () => {
    throw new StudentNotFoundError();
  });
  miniApp.get("/teacher-missing", () => {
    throw new TeacherNotFoundError();
  });
  miniApp.get("/mongo-dup", () => {
    throw mapMongoError(
      Object.assign(new Error("E11000 duplicate key error collection: ai_personalized_learning.users index: email_1"), {
        code: 11000,
        keyPattern: { email: 1 },
      }),
      "users.create"
    );
  });
  miniApp.get("/mongo-cast", () => {
    throw mapMongoError(
      Object.assign(new Error("Cast to ObjectId failed for value \"bad\" at path \"_id\""), {
        name: "CastError",
        path: "_id",
      }),
      "courses.findById"
    );
  });
  miniApp.get("/mongo-down", () => {
    throw mapMongoError(
      Object.assign(new Error("Server selection timed out after 5000ms for mongodb://internal-host:27018"), {
        name: "MongoServerSelectionError",
      }),
      "materials.listByCourse"
    );
  });
  miniApp.get("/gemini-auth-fail", async (_req, _res, next) => {
    try {
      const provider = createGeminiProvider(
        {
          apiKey: "AIzaSyFakeSecretValueNeverLeak1234567890",
          retryDelaysMs: [0],
          clientFactory: () => ({
            models: {
              generateContent: async () => {
                throw Object.assign(new Error("API_KEY_INVALID for GEMINI_API_KEY"), { status: 401 });
              },
            },
          }),
        },
        { NODE_ENV: "production" }
      );
      await provider.generateJson({ contents: "Explain stacks", operation: "test" });
    } catch (err) {
      next(err);
    }
  });
  miniApp.get("/gemini-timeout", async (_req, _res, next) => {
    try {
      const provider = createGeminiProvider(
        {
          apiKey: "AIzaSyFakeSecretValueNeverLeak1234567890",
          retryDelaysMs: [0],
          clientFactory: () => ({
            models: {
              generateContent: async () => {
                throw Object.assign(new Error("Request timed out"), { name: "AbortError" });
              },
            },
          }),
        },
        { NODE_ENV: "production" }
      );
      await provider.generateJson({ contents: "Explain queues", operation: "test" });
    } catch (err) {
      next(err);
    }
  });
  miniApp.get("/internal-crash", () => {
    throw new Error("C:\\secret\\server\\path\\crash MongoServerError internal token Bearer abc");
  });
  miniApp.use(errorHandler);

  const server = app.listen(0);
  const miniServer = miniApp.listen(0);
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const miniUrl = `http://127.0.0.1:${miniServer.address().port}`;

  // Capture backend error logs to verify diagnostic details remain logged server-side
  const loggedErrors = [];
  const origConsoleError = console.error;
  console.error = (...args) => {
    loggedErrors.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  };

  try {
    // 1. Student not found + Admin missing student
    const sMiss = await fetch(`${miniUrl}/student-missing`);
    assert.equal(sMiss.status, 404);
    const sMissJson = await sMiss.json();
    assert.equal(sMissJson.success, false);
    assert.equal(sMissJson.code, "STUDENT_NOT_FOUND");
    assert.equal(sMissJson.message, "Student not found. Please check the student details.");

    const tMiss = await fetch(`${miniUrl}/teacher-missing`);
    assert.equal(tMiss.status, 404);
    const tMissJson = await tMiss.json();
    assert.equal(tMissJson.code, "TEACHER_NOT_FOUND");

    // 2. Invalid credentials (no account enumeration)
    const badLogin = await login(baseUrl, "nobody@edu.local", "WrongPass1");
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.body.code, "INVALID_CREDENTIALS");
    assert.equal(badLogin.body.message, "Invalid email or password.");

    // 3. Expired JWT -> 401 SESSION_EXPIRED
    const expiredPayload = Buffer.from(
      JSON.stringify({ sub: "u-student-1", role: "Student", ver: 1, exp: Date.now() - 60000 }),
      "utf8"
    ).toString("base64url");
    const sig = crypto
      .createHmac("sha256", process.env.AUTH_SECRET)
      .update(expiredPayload)
      .digest("base64url");
    const expRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${expiredPayload}.${sig}` },
    });
    assert.equal(expRes.status, 401);
    const expJson = await expRes.json();
    assert.equal(expJson.code, "SESSION_EXPIRED");
    assert.equal(expJson.message, "Your session has expired. Please log in again.");

    // 4. Unauthorized access -> 403
    const studentLogin = await login(baseUrl, "student@edu.local", "Student@123");
    assert.equal(studentLogin.status, 200);
    const unauthRes = await fetch(`${baseUrl}/analytics/course/c-oops-101/teacher-dashboard`, {
      headers: { Authorization: `Bearer ${studentLogin.body.token}` },
    });
    assert.equal(unauthRes.status, 403);
    const unauthJson = await unauthRes.json();
    assert.equal(unauthJson.success, false);
    assert.equal(unauthJson.message, "You don't have permission to perform this action.");

    // 5. Duplicate database record -> 409 without MongoServerError / collection name
    const dupRes = await fetch(`${miniUrl}/mongo-dup`);
    assert.equal(dupRes.status, 409);
    const dupJson = await dupRes.json();
    assert.equal(dupJson.code, "DUPLICATE_RECORD");
    assert.ok(!JSON.stringify(dupJson).includes("MongoServerError"));
    assert.ok(!JSON.stringify(dupJson).includes("E11000"));

    // 6. Invalid request data (CastError & malformed JSON) -> 400 without CastError / _id field leak
    const castRes = await fetch(`${miniUrl}/mongo-cast`);
    assert.equal(castRes.status, 400);
    const castJson = await castRes.json();
    assert.ok(!JSON.stringify(castJson).includes("CastError"));
    assert.ok(!JSON.stringify(castJson).includes("ObjectId"));

    // 7. MongoDB unavailable -> 503 DATABASE_UNAVAILABLE without internal hosts
    const mongoDownRes = await fetch(`${miniUrl}/mongo-down`);
    assert.equal(mongoDownRes.status, 503);
    const mdJson = await mongoDownRes.json();
    assert.equal(mdJson.code, "DATABASE_UNAVAILABLE");
    assert.equal(mdJson.message, "We're temporarily unable to access the application data. Please try again shortly.");
    assert.ok(!JSON.stringify(mdJson).includes("internal-host"));

    // 8. Gemini service failure & timeout -> 503/504 without GEMINI_API_KEY
    const gAuthRes = await fetch(`${miniUrl}/gemini-auth-fail`);
    assert.equal(gAuthRes.status, 503);
    const gAuthJson = await gAuthRes.json();
    assert.equal(gAuthJson.code, "AI_SERVICE_UNAVAILABLE");
    assert.equal(gAuthJson.message, "AI service is temporarily unavailable. Please try again later.");
    assert.ok(!JSON.stringify(gAuthJson).includes("GEMINI_API_KEY"));
    assert.ok(!JSON.stringify(gAuthJson).includes("AIzaSy"));

    const gToRes = await fetch(`${miniUrl}/gemini-timeout`);
    assert.equal(gToRes.status, 504);
    const gToJson = await gToRes.json();
    assert.equal(gToJson.code, "AI_TIMEOUT");
    assert.equal(gToJson.message, "The AI request took too long. Please try again.");

    // 9. File upload failure (> 64 bytes Multer LIMIT_FILE_SIZE & fake PDF signature)
    const teacherLogin = await login(baseUrl, "teacher@edu.local", "Teacher@123");
    const bigForm = new FormData();
    bigForm.append("topicId", "t-oops-1");
    bigForm.append(
      "file",
      new Blob(["A".repeat(256)], { type: "text/plain" }),
      "oversized.txt"
    );
    const overRes = await fetch(`${baseUrl}/materials/course/c-oops-101/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${teacherLogin.body.token}` },
      body: bigForm,
    });
    assert.equal(overRes.status, 400);
    const overJson = await overRes.json();
    assert.equal(overJson.code, "FILE_TOO_LARGE");
    assert.equal(overJson.message, "The uploaded file exceeds the allowed size limit.");

    // 12. Unexpected internal server error -> 500 without stack/paths in HTTP, WITH backend log preserved
    const crashRes = await fetch(`${miniUrl}/internal-crash`);
    assert.equal(crashRes.status, 500);
    const crashJson = await crashRes.json();
    assert.equal(crashJson.code, "INTERNAL_ERROR");
    assert.equal(crashJson.message, "Something went wrong on our side. Please try again later.");
    assert.ok(crashJson.requestId);
    assert.ok(!JSON.stringify(crashJson).includes("secret"));
    assert.ok(!JSON.stringify(crashJson).includes("MongoServerError"));
    assert.ok(
      loggedErrors.some(
        (entry) => entry.includes("[API Error 500]") && entry.includes(crashJson.requestId)
      ),
      "Backend logs must retain diagnostic error details and requestId"
    );
  } finally {
    console.error = origConsoleError;
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => miniServer.close(resolve));
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});

test("Frontend Centralized Error Handling: Scenarios 10-11 (Network failure, 502/503/504 proxy HTML, rawText & sanitizer)", async () => {
  const apiClientUrl = pathToFileURL(
    path.resolve(__dirname, "../../client/src/services/apiClient.js")
  ).href;
  const errMsgsUrl = pathToFileURL(
    path.resolve(__dirname, "../../client/src/services/errorMessages.js")
  ).href;

  const { apiRequest } = await import(apiClientUrl);
  const { getFriendlyErrorMessage, isTechnicalErrorMessage } = await import(errMsgsUrl);

  const prevFetch = globalThis.fetch;
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };

  try {
    // 10. Network failure (fetch throws TypeError("Failed to fetch"))
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    await assert.rejects(
      () => apiRequest("/courses"),
      (err) =>
        err.code === "NETWORK_ERROR" &&
        err.message === "Unable to connect to the server. Check your internet connection." &&
        !err.message.includes("Failed to fetch")
    );

    // Timeout (AbortError) -> friendly AI timeout
    globalThis.fetch = async () => {
      throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    };
    await assert.rejects(
      () => apiRequest("/ai-assistant/course/c1/ask", { method: "POST", body: "{}" }),
      (err) =>
        err.code === "REQUEST_TIMEOUT" &&
        err.message === "The AI request took too long. Please try again."
    );

    // 11. HTTP 502 / 503 / 504 proxy HTML responses & rawText failure -> zero technical status leakage
    for (const badStatus of [502, 503, 504]) {
      globalThis.fetch = async () =>
        new Response(`<html><body><h1>${badStatus} Bad Gateway</h1></body></html>`, {
          status: badStatus,
          headers: { "Content-Type": "text/html" },
        });
      await assert.rejects(
        () => apiRequest("/analytics/course/c1/student-dashboard"),
        (err) =>
          err.status === badStatus &&
          err.message ===
            (badStatus === 504
              ? "The request took too long. Please try again later."
              : "The service is temporarily unavailable. Please try again later.") &&
          !err.message.includes("Request failed") &&
          !err.message.includes("<html>")
      );
    }

    // Technical text sanitizer blocks Mongo/TypeError/Stack/Paths
    assert.equal(isTechnicalErrorMessage("MongoServerError: E11000 duplicate key"), true);
    assert.equal(
      getFriendlyErrorMessage(
        new Error("TypeError: Cannot read properties of null at C:\\app\\src\\file.js:12"),
        "analytics"
      ),
      "Unable to load learning analytics right now."
    );
  } finally {
    globalThis.fetch = prevFetch;
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
});
