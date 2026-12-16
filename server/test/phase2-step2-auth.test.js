const test = require("node:test");
const assert = require("node:assert/strict");

const { createApp } = require("../src/app");
const { LocalStore, createInitialData } = require("../src/config/store");
const { resolveTokenSecret } = require("../src/modules/auth/authService");

async function request(baseUrl, path, opts = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test("Step 2: resolveTokenSecret fails fast without AUTH_SECRET in dev/prod or when < 32 chars", () => {
  assert.throws(
    () => resolveTokenSecret({ NODE_ENV: "production" }),
    /AUTH_SECRET environment variable/
  );
  assert.throws(
    () => resolveTokenSecret({ NODE_ENV: "development" }),
    /AUTH_SECRET environment variable/
  );
  assert.throws(
    () => resolveTokenSecret({ AUTH_SECRET: "too-short-secret", NODE_ENV: "test" }),
    /at least 32 characters/
  );
  const valid = "x".repeat(32);
  assert.equal(resolveTokenSecret({ AUTH_SECRET: valid, NODE_ENV: "production" }), valid);
});

test("Step 2: HTTP Auth hardening — Student-only signup, Admin provisioning, password strength, revocation & audit", async () => {
  const store = new LocalStore({ persistToDisk: false });
  store.reset(createInitialData());
  const { app } = createApp(store);
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    // 1. Public registration blocks Admin/Teacher role escalation
    const adminReg = await request(baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Mallory",
        email: "mallory@edu.local",
        password: "Password123",
        role: "Admin",
      }),
    });
    assert.equal(adminReg.status, 403);

    const teacherReg = await request(baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Mallory2",
        email: "mallory2@edu.local",
        password: "Password123",
        role: "Teacher",
      }),
    });
    assert.equal(teacherReg.status, 403);

    // 2. Weak password rejected
    const weakReg = await request(baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "New Student",
        email: "newstudent@edu.local",
        password: "short",
      }),
    });
    assert.equal(weakReg.status, 400);

    // 3. Valid Student self-registration succeeds & omits passwordHash
    const validStudent = await request(baseUrl, "/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: "Priya Nair",
        email: "priya@edu.local",
        password: "Password123",
      }),
    });
    assert.equal(validStudent.status, 201);
    assert.equal(validStudent.body.user.role, "Student");
    assert.equal(validStudent.body.user.passwordHash, undefined);
    const studentToken = validStudent.body.token;

    // 4. Student cannot provision users
    const studentProvision = await request(baseUrl, "/auth/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${studentToken}` },
      body: JSON.stringify({
        name: "Fake Teacher",
        email: "fake@edu.local",
        password: "Password123",
        role: "Teacher",
      }),
    });
    assert.equal(studentProvision.status, 403);

    // 5. Logout revokes token immediately
    const logoutRes = await request(baseUrl, "/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(logoutRes.status, 200);

    const afterLogoutMe = await request(baseUrl, "/auth/me", {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(afterLogoutMe.status, 401);

    // 6. Failed login + Admin login + Admin provisions Teacher + deactivation revokes token
    const badLogin = await request(baseUrl, "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "priya@edu.local", password: "WrongPassword99" }),
    });
    assert.equal(badLogin.status, 401);

    const adminLogin = await request(baseUrl, "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "admin@edu.local", password: "Admin@123" }),
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.body.token;

    const provisionRes = await request(baseUrl, "/auth/users", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: "Prof. Vikram Rao",
        email: "vikram@edu.local",
        password: "Password123",
        role: "Teacher",
      }),
    });
    assert.equal(provisionRes.status, 201);
    assert.equal(provisionRes.body.user.role, "Teacher");
    assert.equal(provisionRes.body.user.passwordHash, undefined);

    // Teacher logs in, then Admin deactivates -> Teacher token fails immediately
    const teacherLogin = await request(baseUrl, "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "vikram@edu.local", password: "Password123" }),
    });
    assert.equal(teacherLogin.status, 200);
    const teacherToken = teacherLogin.body.token;

    const deactivateRes = await request(
      baseUrl,
      `/auth/users/${provisionRes.body.user.id}`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ active: false }),
      }
    );
    assert.equal(deactivateRes.status, 200);

    const afterDeactivateMe = await request(baseUrl, "/auth/me", {
      headers: { Authorization: `Bearer ${teacherToken}` },
    });
    assert.equal(afterDeactivateMe.status, 401);

    // Admin cannot deactivate self
    const selfDeactivate = await request(
      baseUrl,
      `/auth/users/${adminLogin.body.user.id}`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ active: false }),
      }
    );
    assert.equal(selfDeactivate.status, 403);

    // Audit logs recorded escalation block, failed login, and 403 denial without passwords
    const auditRes = await request(baseUrl, "/auth/audit-logs", {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(auditRes.status, 200);
    const actions = new Set(auditRes.body.logs.map((l) => l.action));
    assert.ok(actions.has("ROLE_ESCALATION_BLOCKED"));
    assert.ok(actions.has("LOGIN_FAILED"));
    assert.ok(actions.has("ACCESS_DENIED_403"));
    assert.ok(actions.has("USER_PROVISIONED_BY_ADMIN"));
    assert.ok(!JSON.stringify(auditRes.body.logs).includes("WrongPassword99"));
  } finally {
    server.close();
  }
});
