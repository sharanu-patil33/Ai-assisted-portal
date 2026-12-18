const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

const { createApp } = require("../src/app");
const { LocalStore } = require("../src/config/store");

function findBrowserExecutable() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

class SimpleCdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result || {});
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          "Browser evaluation error"
      );
    }
    return res.result ? res.result.value : undefined;
  }

  async waitFor(fnExpr, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const ok = await this.evalJs(`return Boolean(${fnExpr});`);
      if (ok) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Timed out waiting for condition: ${fnExpr}`);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore socket close error
    }
  }
}

test("Phase 8 Batch 4 Real Browser E2E: Production Vite build, lazy chunks, workflows, responsive layout & print CSS", async () => {
  const browserPath = findBrowserExecutable();
  assert.ok(browserPath, "Installed Chrome/Edge binary is required for browser verification");

  const distDir = path.resolve(__dirname, "../../client/dist");
  assert.ok(
    fs.existsSync(path.join(distDir, "index.html")),
    "Built client/dist/index.html must exist before browser E2E"
  );

  const prevSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "phase8-browser-test-secret-32-chars!!";
  const store = new LocalStore({ persistToDisk: false });
  const port = await getFreePort();
  const appUrl = `http://127.0.0.1:${port}`;
  const { app: apiApp } = createApp(store, {
    driver: "local",
    corsOrigins: [appUrl],
    authRateLimitMax: 500,
    aiRateLimitMax: 500,
  });

  // Host built Vite SPA alongside the exact /api routes on an ephemeral localhost port
  const outer = express();
  outer.use(express.static(distDir));
  outer.use(apiApp);
  outer.get("*", (_req, res) => res.sendFile(path.join(distDir, "index.html")));

  let httpServer = null;
  let userDataDir = null;
  let chromeProc = null;
  let cdp = null;
  const pageErrors = [];

  try {
    httpServer = outer.listen(port, "127.0.0.1");
    await new Promise((resolve, reject) => {
      httpServer.once("listening", resolve);
      httpServer.once("error", reject);
    });

    userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "phase8-e2e-"));
    const cdpPort = 9300 + Math.floor(Math.random() * 400);
    chromeProc = spawn(
      browserPath,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: "ignore" }
    );
    let targetWs = null;
    for (let i = 0; i < 30; i += 1) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        if (res.ok) {
          const targets = await res.json();
          const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
          if (pageTarget) {
            targetWs = pageTarget.webSocketDebuggerUrl;
            break;
          }
        }
      } catch {
        // Retry until DevTools socket ready
      }
    }
    assert.ok(targetWs, "Headless browser CDP page target must initialize");

    cdp = new SimpleCdpClient(targetWs);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Network.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 860,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await cdp.send("Page.navigate", { url: appUrl });
    await cdp.waitFor('document.body.innerText.includes("Sign in") || document.querySelector("input[type=email]")');

    // Capture runtime uncaught exceptions
    cdp.evalJs(`
      window.__e2eErrors = [];
      window.addEventListener("error", (e) => window.__e2eErrors.push(e.message));
      window.addEventListener("unhandledrejection", (e) => window.__e2eErrors.push(String(e.reason)));
    `);

    const getLoadedJsChunks = () =>
      cdp.events
        .filter(
          (ev) =>
            ev.method === "Network.responseReceived" &&
            ev.params?.response?.url?.includes("/assets/") &&
            ev.params.response.url.endsWith(".js")
        )
        .map((ev) => ev.params.response.url.split("/").pop());

    // Initial login screen only loads entry index chunk (no role chunks yet)
    const initialChunks = getLoadedJsChunks();
    assert.ok(initialChunks.some((c) => c.startsWith("index-")), "Entry JS chunk loaded");
    assert.ok(
      !initialChunks.some((c) => c.startsWith("TeacherDashboard-") || c.startsWith("AdminPanel-")),
      "OPT-3: Heavy role dashboards are NOT downloaded before authentication"
    );

    // 1. Friendly error handling on bad login credentials
    await cdp.evalJs(`
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const email = document.querySelector('input[type="email"]');
      const pwd = document.querySelector('input[type="password"]');
      setter.call(email, "student@edu.local");
      email.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(pwd, "WrongPassword!");
      pwd.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('form button[type="submit"]').click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Invalid email or password.")');

    // 2. Log in as Student and verify lazy StudentDashboard + AnalyticsCharts chunks
    await cdp.evalJs(`
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const pwd = document.querySelector('input[type="password"]');
      setter.call(pwd, "Student@123");
      pwd.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('form button[type="submit"]').click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Topic Mastery Breakdown")');
    await cdp.waitFor('document.querySelectorAll("svg").length >= 2');

    const studentDashChunks = getLoadedJsChunks();
    assert.ok(studentDashChunks.some((c) => c.startsWith("CourseWorkspacePage-")), "Lazy CourseWorkspacePage chunk loaded");
    assert.ok(studentDashChunks.some((c) => c.startsWith("StudentDashboard-")), "Lazy StudentDashboard chunk loaded");
    assert.ok(studentDashChunks.some((c) => c.startsWith("AnalyticsCharts-")), "AnalyticsCharts chunk loaded");
    assert.ok(!studentDashChunks.some((c) => c.startsWith("TeacherDashboard-")), "Teacher chunk NOT loaded for Student");

    // 3. Apply Student filter + check mobile responsive width + print media hides .no-print
    await cdp.evalJs(`
      const sel = document.querySelector(".filter-bar select");
      if (sel && sel.options.length > 1) {
        sel.selectedIndex = 1;
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
      document.querySelector(".filter-bar button[type='submit']").click();
    `);
    await cdp.waitFor('document.body.innerText.includes("OVERALL PROGRESS")');

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 375,
      height: 812,
      deviceScaleFactor: 1,
      mobile: true,
    });
    const mobileOverflow = await cdp.evalJs(
      `return document.documentElement.scrollWidth - window.innerWidth;`
    );
    assert.ok(mobileOverflow <= 24, `Mobile viewport horizontal overflow bounded (got ${mobileOverflow}px)`);

    await cdp.send("Emulation.setEmulatedMedia", { media: "print" });
    const printHeaderVisible = await cdp.evalJs(`
      const header = document.querySelector(".print-only-header");
      const filterBar = document.querySelector(".filter-bar.no-print");
      return Boolean(header && getComputedStyle(header).display !== "none" && filterBar && getComputedStyle(filterBar).display === "none");
    `);
    assert.equal(printHeaderVisible, true, "@media print reveals print header and hides .no-print controls");
    await cdp.send("Emulation.setEmulatedMedia", { media: "" });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 860,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // 4. Open AI Course Assistant tab -> lazy CourseChatbot chunk + grounded answer
    await cdp.evalJs(`
      const btn = [...document.querySelectorAll("button.tab-btn")].find(b => b.innerText.includes("AI Course Assistant"));
      btn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Course AI Assistant")');
    const chatChunks = getLoadedJsChunks();
    assert.ok(chatChunks.some((c) => c.startsWith("CourseChatbot-")), "Lazy CourseChatbot chunk loaded on tab switch");

    // Verify grounded question flow in CourseChatbot
    await cdp.evalJs(`
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const askInput = document.querySelector("input[placeholder*='Ask a course question']");
      if (askInput) {
        setter.call(askInput, "What is encapsulation in Java?");
        askInput.dispatchEvent(new Event("input", { bubbles: true }));
        askInput.form.querySelector("button[type='submit']").click();
      }
    `);
    await cdp.waitFor('document.body.innerText.includes(".pdf")');

    // Also open Course Materials tab -> lazy CourseMaterialsPanel chunk
    await cdp.evalJs(`
      const btn = [...document.querySelectorAll("button.tab-btn")].find(b => b.innerText.includes("Course Materials"));
      btn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Course Materials & Ingestion Status")');
    assert.ok(getLoadedJsChunks().some((c) => c.startsWith("CourseMaterialsPanel-")), "Lazy CourseMaterialsPanel chunk loaded");

    // 5. Open Adaptive Quizzes tab -> lazy QuizWorkspace -> start quiz -> inline flag (OPT-11) -> submit
    await cdp.evalJs(`
      const btn = [...document.querySelectorAll("button.tab-btn")].find(b => b.innerText.includes("Adaptive Quizzes"));
      btn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Start Adaptive Quiz")');
    assert.ok(getLoadedJsChunks().some((c) => c.startsWith("QuizWorkspace-")), "Lazy QuizWorkspace chunk loaded");

    await cdp.evalJs(`
      const startBtn = [...document.querySelectorAll("button")].find(b => b.innerText.includes("Start Adaptive Quiz"));
      startBtn.click();
    `);
    await cdp.waitFor('document.querySelectorAll("button[title=\'Flag question\']").length > 0');

    // Verify inline flag form opens cleanly without blocking window.prompt
    await cdp.evalJs(`document.querySelector("button[title='Flag question']").click();`);
    await cdp.waitFor('document.body.innerText.includes("Describe the issue with this question")');
    await cdp.evalJs(`
      const flagSubmit = [...document.querySelectorAll("button")].find(b => b.innerText.includes("Submit Flag"));
      flagSubmit.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Question flagged for teacher review.")');

    // Select answers and submit quiz -> review expandable attempt history row
    await cdp.evalJs(`
      const radios = document.querySelectorAll('form input[type="radio"]');
      for (let i = 0; i < radios.length; i += 4) radios[i].click();
      const submitBtn = [...document.querySelectorAll("button")].find(b => b.innerText.includes("Submit & Auto-Grade Quiz"));
      submitBtn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Quiz Result:")');

    // 6. Sign out and sign in as Teacher -> verify TeacherDashboard + inline feedback review
    await cdp.evalJs(`
      const logoutBtn = [...document.querySelectorAll("button")].find(b => b.innerText.includes("Sign out"));
      logoutBtn.click();
    `);
    await cdp.waitFor('document.querySelector("input[type=email]")');

    await cdp.evalJs(`
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const email = document.querySelector('input[type="email"]');
      const pwd = document.querySelector('input[type="password"]');
      setter.call(email, "teacher@edu.local");
      email.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(pwd, "Teacher@123");
      pwd.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('form button[type="submit"]').click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Class Performance")');
    assert.ok(getLoadedJsChunks().some((c) => c.startsWith("TeacherDashboard-")), "Lazy TeacherDashboard chunk loaded for Teacher");

    // Check inline feedback review drawer works cleanly without window.prompt on Quizzes & Feedback Review tab
    await cdp.evalJs(`
      const btn = [...document.querySelectorAll("button.tab-btn")].find(b => b.innerText.includes("Quizzes & Feedback Review"));
      btn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Student Feedback & Flagged Items Review Queue") && [...document.querySelectorAll("button")].some(b => b.innerText.trim() === "Resolve")');
    await cdp.evalJs(`
      const resolveBtn = [...document.querySelectorAll("button")].find(b => b.innerText.trim() === "Resolve");
      resolveBtn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Optional teacher resolution note")');
    await cdp.evalJs(`
      const confirmBtn = [...document.querySelectorAll("button")].find(b => b.innerText.includes("Confirm Review"));
      confirmBtn.click();
    `);

    // 7. Sign out and sign in as Admin -> open Admin Governance view -> verify AdminPanel lazy chunk
    await cdp.evalJs(`
      const logoutBtn = [...document.querySelectorAll("button")].find(b => b.innerText.includes("Sign out"));
      logoutBtn.click();
    `);
    await cdp.waitFor('document.querySelector("input[type=email]")');

    await cdp.evalJs(`
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      const email = document.querySelector('input[type="email"]');
      const pwd = document.querySelector('input[type="password"]');
      setter.call(email, "admin@edu.local");
      email.dispatchEvent(new Event("input", { bubbles: true }));
      setter.call(pwd, "Admin@123");
      pwd.dispatchEvent(new Event("input", { bubbles: true }));
      document.querySelector('form button[type="submit"]').click();
    `);
    await cdp.waitFor('document.querySelector("button.tab-btn") || document.body.innerText.includes("Admin Governance")');
    await cdp.evalJs(`
      const btn = [...document.querySelectorAll("button.tab-btn, button")].find(b => b.innerText.includes("Admin Governance"));
      if (btn) btn.click();
    `);
    await cdp.waitFor('document.body.innerText.includes("Provision Teacher / Admin / Student Account")');
    assert.ok(getLoadedJsChunks().some((c) => c.startsWith("AdminPanel-")), "Lazy AdminPanel chunk loaded cleanly");

    const runtimeErrors = await cdp.evalJs("return window.__e2eErrors || [];");
    assert.deepEqual(runtimeErrors, [], "Zero uncaught browser runtime errors");
    assert.deepEqual(pageErrors, []);
  } finally {
    if (cdp) cdp.close();
    try {
      if (process.platform === "win32" && chromeProc && chromeProc.pid) {
        spawnSync("taskkill", ["/PID", String(chromeProc.pid), "/T", "/F"], { stdio: "ignore" });
      } else if (chromeProc) {
        chromeProc.kill("SIGKILL");
      }
    } catch {
      // Ignore already exited
    }
    if (httpServer) {
      if (typeof httpServer.closeAllConnections === "function") {
        httpServer.closeAllConnections();
      }
      await new Promise((resolve) => httpServer.close(resolve));
    }
    if (userDataDir) {
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Ignore temporary OS handle delay in temp dir cleanup
      }
    }
    if (prevSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = prevSecret;
  }
});
