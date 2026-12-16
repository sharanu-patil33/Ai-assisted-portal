const test = require("node:test");
const assert = require("node:assert/strict");

const { createApp } = require("../src/app");
const { LocalStore, createInitialData } = require("../src/config/store");

async function httpJson(baseUrl, path, opts = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch (_err) {
    body = text;
  }
  return { status: res.status, headers: res.headers, body, text };
}

test("Step 3: HTTP RBAC, Student/Teacher course ownership, course code & CSV formula escaping", async () => {
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());
  const { app } = createApp(store);
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // Unauthenticated rejected across endpoints
    const unauth = await httpJson(baseUrl, "/courses");
    assert.equal(unauth.status, 401);

    const sLogin = await httpJson(baseUrl, "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "student@edu.local", password: "Student@123" }),
    });
    const tLogin = await httpJson(baseUrl, "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "teacher@edu.local", password: "Teacher@123" }),
    });
    const studentToken = sLogin.body.token;
    const teacherToken = tLogin.body.token;

    // 1. Cross-course Student isolation (enrolled in c-oops-101, NOT c-os-301)
    const studentCrossCoursePaths = [
      { method: "GET", path: "/courses/c-os-301" },
      { method: "GET", path: "/materials/course/c-os-301" },
      { method: "GET", path: "/quizzes/course/c-os-301/questions" },
      { method: "GET", path: "/assessment/course/c-os-301/attempts" },
      { method: "GET", path: "/recommendations/course/c-os-301" },
      { method: "GET", path: "/analytics/course/c-os-301/student-dashboard" },
    ];
    for (const target of studentCrossCoursePaths) {
      const r = await httpJson(baseUrl, target.path, {
        method: target.method,
        headers: { Authorization: `Bearer ${studentToken}` },
      });
      assert.equal(r.status, 403, `Expected 403 on ${target.method} ${target.path}`);
    }

    // 2. Enrolled Student blocked from teacher actions on c-oops-101
    const studentTeacherActions = [
      { method: "POST", path: "/courses", body: JSON.stringify({ code: "CS999", title: "Unauthorized" }) },
      { method: "POST", path: "/courses/c-oops-101/topics", body: JSON.stringify({ topicTitle: "Hack" }) },
      { method: "POST", path: "/quizzes/course/c-oops-101/generate", body: JSON.stringify({ topicId: "t-oops-1" }) },
      { method: "GET", path: "/feedback/course/c-oops-101" },
      { method: "GET", path: "/analytics/course/c-oops-101/teacher-export" },
    ];
    for (const target of studentTeacherActions) {
      const r = await httpJson(baseUrl, target.path, {
        method: target.method,
        headers: { Authorization: `Bearer ${studentToken}` },
        body: target.body,
      });
      assert.equal(r.status, 403, `Expected 403 for student on ${target.method} ${target.path}`);
    }

    // 3. Cross-course Teacher ownership (teacher@edu.local owns c-oops-101, NOT c-os-301)
    const teacherCrossCourse = [
      { method: "POST", path: "/courses/c-os-301/topics", body: JSON.stringify({ topicTitle: "Hijack" }) },
      { method: "GET", path: "/materials/course/c-os-301" },
      { method: "POST", path: "/quizzes/course/c-os-301/generate", body: JSON.stringify({ topicId: "t-os-1" }) },
      { method: "GET", path: "/feedback/course/c-os-301" },
      { method: "GET", path: "/analytics/course/c-os-301/teacher-export" },
    ];
    for (const target of teacherCrossCourse) {
      const r = await httpJson(baseUrl, target.path, {
        method: target.method,
        headers: { Authorization: `Bearer ${teacherToken}` },
        body: target.body,
      });
      assert.equal(r.status, 403, `Expected 403 for non-owner teacher on ${target.method} ${target.path}`);
    }

    // 4. Invalid course code rejected (header injection prevention SEC-05)
    const badCode = await httpJson(baseUrl, "/courses", {
      method: "POST",
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        code: "CS101\r\nX-Injected: bad",
        title: "Header Injection Course",
      }),
    });
    assert.equal(badCode.status, 400);

    // 5. Formula-injected topic title safely escaped in HTTP CSV export (SEC-05)
    const formulaTopic = await httpJson(baseUrl, "/courses/c-oops-101/topics", {
      method: "POST",
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: JSON.stringify({
        unitTitle: "=SUM(A1:A2)",
        topicTitle: "=CMD('calc')",
      }),
    });
    assert.equal(formulaTopic.status, 201);

    const csvRes = await httpJson(baseUrl, "/analytics/course/c-oops-101/teacher-export", {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes(`"'=CMD('calc')"`));
    assert.ok(csvRes.text.includes(`"'=SUM(A1:A2)"`));
  } finally {
    server.close();
  }
});
