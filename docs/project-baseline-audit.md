# Complete Project Baseline Audit (`Phase 0`)

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Repository:** `https://github.com/sharanu-patil33/Ai-assisted-portal`  
**Audit Commit:** `15f55785b7006fe033e36bfa70084cce0b3dcb01` (`main`)  
**Audit Date:** 2026-12-16 (IST)  
**Scope:** Read-only baseline verification across Repository/Git, Frontend, Backend, Requirements (`FR-01`–`FR-24`), Specification Gaps (`SG-01`–`SG-18`), 5-Layer Architecture (`ADR-001`–`ADR-005`), Security, Persistence & MongoDB Readiness, AI/Ingestion/Quiz/Worker pipelines, Testing, and Course Documentation.

---

## 1. Executive Summary

- **Implemented Core:** A working React + Vite frontend (`client/`) and Node.js CommonJS + Express backend (`server/`) exist, implementing endpoints and UI panels across `FR-01` through `FR-24`, along with verbatim Lab 4 Layer 3 services for `FR-07`–`FR-12`.
- **Verified Subset:** `server/test/lab4.test.js` passes (`8/8`) and `ai-assistant-tests` passes (`80/80` against both `mock-assistant.js` and `real-adapter.js`).
- **Critical & High Findings:**
  1. **[CRITICAL]** `POST /api/auth/register` permits any unauthenticated caller to self-register as `Admin` or `Teacher` (`server/src/modules/auth/authService.js:13,82-109`).
  2. **[HIGH]** Hardcoded `AUTH_SECRET` fallback (`authService.js:14`) and missing token revocation.
  3. **[HIGH]** Express upload route (`materialRoutes.js:48-55`) lacks MIME/magic-byte validation; `real-adapter.js` checks `EXT_TO_MIME`, creating false confidence between test adapter and production HTTP routes.
  4. **[HIGH]** Layer skipping (`ADR-001`, `ADR-002`) in `authMiddleware.js`, `assistantRoutes.js`, `materialRoutes.js`, and `ingestionWorker.js`, plus a swallowed `.catch(() => {})` in `ingestionWorker.js:90`.
  5. **[HIGH]** Zero automated test coverage for `FR-03`, `FR-04`, `FR-13`–`FR-24`, `POST /register`, Admin endpoints, and all React UI components.
  6. **[HIGH]** Local JSON store (`store.js` + `store-data.json`) loads all records in RAM, performs synchronous `fs.writeFileSync`, swallows I/O errors silently, and lacks concurrency/unique-constraint safety.

---

## 2. Project Overview

The system provides role-based workflows for **Students**, **Teachers**, and **Administrators**:
- **Teachers** create courses with units/topics, upload study material (`PDF`, `DOCX`, `PPTX`, `TXT`), monitor ingestion status (`PENDING`, `INDEXED`, `FAILED`), generate/review MCQs, view class performance dashboards, export CSV reports, and resolve student feedback flags.
- **Students** enrol via course code, read materials, ask natural-language questions to a course-scoped AI assistant with `{ fileName, pageNumber }` citations and follow-up modes (`simpler`, `deeper`, `another_example`, `follow_up`), take adaptive quizzes, view topic mastery (`weak`/`moderate`/`strong`) and recommendations, and flag answers/questions.
- **Administrators** manage user roles/activation and inspect governance audit logs.

---

## 3. Repository Structure

*(Verified via recursive directory inspection excluding `node_modules/`, `.git/`, and `dist/`)*:

- **Root:** `.gitignore`, `package.json`, `README.md`, `journal.md` *(created in Phase 0)*, `docs/` *(created in Phase 0)*
- **`client/` (React + Vite):** `index.html`, `package.json`, `package-lock.json`, `vite.config.js`, `src/{App.jsx,main.jsx,index.css}`, `src/services/{apiClient.js,platformService.js}`, `src/components/{Layout.jsx,CourseManagerPanel.jsx,CourseMaterialsPanel.jsx}`, `src/pages/{LoginPage.jsx,CourseWorkspacePage.jsx}`, `src/chatbot/CourseChatbot.jsx`, `src/quizzes/QuizWorkspace.jsx`, `src/dashboards/{StudentDashboard.jsx,TeacherDashboard.jsx,AdminPanel.jsx}`
- **`server/` (Node.js CommonJS + Express):** `package.json`, `package-lock.json`, `test/lab4.test.js`, `src/{app.js,server.js}`, `src/config/{store.js,adapters.js,store-data.json}`, `src/models/domainErrors.js`, `src/middleware/{authMiddleware.js,errorHandler.js}`, `src/workers/ingestionWorker.js`, `src/modules/{ai-assistant,analytics,assessment,auth,courses,feedback,ingestion,materials,notifications,quizzes,recommendations}/*`
- **`ai-assistant-tests/ai-assistant-tests/`:** `ai-assistant.test.js`, `assistant.adapter.js`, `fixtures.js`, `mock-assistant.js`, `real-adapter.js`, `real-adapter.template.js`, `run-report.js`, `results.csv`, `package.json`, `README.md`

---

## 4. Technology Stack

- **Node.js / npm:** `v24.14.0` / `11.9.0` (verified at runtime).
- **Frontend (`client/package.json`):** `react` `^18.3.1`, `react-dom` `^18.3.1`, `lucide-react` `^0.460.0`, `vite` `^5.4.11`, `@vitejs/plugin-react` `^4.3.4`.
- **Backend (`server/package.json`):** `express` `^4.21.2`, `cors` `^2.8.5`, `multer` `^1.4.5-lts.1` (note: npm warns `multer@1.4.5-lts.2` has known 1.x vulnerabilities).
- **Persistence:** `LocalStore` (`server/src/config/store.js`) using in-memory JS object + synchronous `store-data.json`. **MongoDB/Mongoose is NOT installed or connected.**
- **AI / OCR / Extraction:** Local deterministic adapters inside `server/src/config/adapters.js` (no external LLM/vector/OCR SDKs).
- **Environment Variables (by NAME only):** `PORT`, `AUTH_SECRET` (secret-like fallback configured in source; value redacted), `NODE_ENV`, `ASSISTANT_IMPL`. No `.env` files exist.

---

## 5. Frontend Audit (`client/src/`)

### Architecture & Routing
- Entry: `client/src/main.jsx` → `client/src/App.jsx`.
- **No URL router** (`react-router-dom` absent); navigation uses React state (`activeTab`, `showManageCourses`). Browser refresh resets selected course and active tab.
- **API Transport:** `client/src/services/apiClient.js` injects `Authorization: Bearer <token>` from `localStorage` (`ai_learning_token`) and proxies `/api` to `http://localhost:5000` (`client/vite.config.js`). All API calls go through `client/src/services/platformService.js` (zero direct `fetch` calls inside UI components).

### Component-by-Component Findings

| Component | Purpose & API Calls | Loading / Error / Role Controls | Identified Bugs & Limitations |
|---|---|---|---|
| `pages/LoginPage.jsx` | Sign in & register (`authApi.login`, `register`) | Has `error` & `loading` states; no role check (public) | **[CRITICAL/HIGH]** Registration `<select>` (`lines 122-126`) exposes `Teacher` and `Admin` roles; initial state (`lines 11-12`) and quick-demo buttons (`lines 172-186`) hardcode demo credentials in frontend bundle; no password/name length feedback beyond `required`. |
| `App.jsx` | Session restore (`authApi.me`), course list, notifications | Has `booting` state | **[MEDIUM]** `loadWorkspaceData` (`lines 19-37`) and `handleMarkNotificationRead` (`lines 73-78`) lack `try/catch` and user-visible error handling; unhandled rejections possible. |
| `components/Layout.jsx` | Topbar, role badge, notification popover, logout | Notification read toggle | **[LOW]** Accessible `aria-expanded` / keyboard Escape handling missing on notification dropdown (`lines 25-104`). |
| `components/CourseManagerPanel.jsx` | Student enrolment (`coursesApi.enrol`), Teacher/Admin course create (`coursesApi.create`) | Has `error` & `notice`; role-gated UI | **[LOW]** Missing loading/disabled state during submit (`handleEnrol`, `handleCreateCourse`), allowing double-clicks. |
| `components/CourseMaterialsPanel.jsx` | Teacher upload/version/hide (`materialsApi.upload`, `setVisibility`); Student mark studied (`recordRead`) | Has `loading`, `uploading`, `error`, `notice`; role-gated | **[MEDIUM]** Single 350ms `setTimeout(loadMaterials, 350)` (`line 95`) misses slower background jobs; no `Delete` UI/API; no client file-size (`15 MB`) validation; accepts `contentText` workaround instead of parsing real binary PDF/DOCX/PPTX. |
| `pages/CourseWorkspacePage.jsx` | Course tabs (`dashboard`, `assistant`, `quizzes`, `materials`, `admin`) | Hides `admin` tab unless `user.role === "Admin"` | **[LOW]** `activeTab` is not reset when switching `course.id` (e.g., stays on `quizzes` with stale `quizTopicId` if changed externally). |
| `chatbot/CourseChatbot.jsx` | Course Q&A, levels, citations, out-of-scope alert, follow-ups, feedback flag | Has `loading`, `error`, `flagStatus` | **[MEDIUM]** `handleClear` (`lines 110-114`) lacks `try/catch`; `handleFeedback` (`line 89`) uses blocking `window.prompt`; sample buttons (`lines 169-171`) hardcode OOP/Java questions regardless of selected course. |
| `quizzes/QuizWorkspace.jsx` | Student quiz runner & history; Teacher MCQ gen, review queue & feedback review | Has `error`, `notice`; role-split UI | **[MEDIUM]** `handleSubmitQuiz` (`line 124`) silently submits `-1` for unanswered questions; Teacher edit (`lines 522-538`) edits `prompt` only (cannot edit `options`, `correctIndex`, `explanation`, `difficulty`); uses `window.prompt`; `pastAttempts` table lacks `overflowX: "auto"`. |
| `dashboards/StudentDashboard.jsx` | Progress, score trend, topic mastery, recommendations | Has `error` & loading text | **[LOW]** Recommendation material button (`line 243`) opens general `materials` tab without highlighting the specific recommended file; score trend chart has no overflow cap for many attempts. |
| `dashboards/TeacherDashboard.jsx` | Class avg, score buckets, topic stats, struggling alerts, doubts, CSV export, add topic | Has `error`, `notice`, loading text | **[MEDIUM]** **PDF export missing** (`FR-22`); **no topic/date-range filters** (`FR-22`); bare `<table>` elements (`lines 190, 229`) overflow on narrow viewports. |
| `dashboards/AdminPanel.jsx` | User role/status management & audit logs | Has `error` state | **[MEDIUM]** No confirmation before deactivating a user (Admin can deactivate themselves); bare `<table>` elements (`lines 54, 110`) lack `overflowX: "auto"`. |

- **Unused / Broken Imports Check:** No broken imports or completely unused files found in `client/src/`.
- **Frontend Tests:** **None (0 files)**.

---

## 6. Backend Audit (`server/src/`)

- **Composition Root:** `server/src/app.js` wires `createAdapters()`, `createAuthMiddleware()`, 10 Express routers under `/api/*`, `/api/health`, 404 handler, and `errorHandler`. `server/src/server.js` listens on `PORT || 5000`.
- **Module Inventory (11 Modules):**
  - `auth` (`authService.js`, `authRoutes.js`): registration, login, token sign/verify, user listing/updating, audit logs.
  - `courses` (`courseService.js`, `courseRoutes.js`): `assertCourseAccess`, course CRUD, topic addition, student enrolment.
  - `materials` (`materialService.js`, `materialRoutes.js`): list, versioned upload + job creation, soft hide/restore, material read tracking.
  - `ingestion` (`ingestionService.js` — Lab 4 verbatim): `ingestAndIndexMaterial` (no routes; called by `ingestionWorker.js`).
  - `ai-assistant` (`assistantService.js` — Lab 4 verbatim, `assistantRoutes.js`): `retrieveCourseContext`, `generateGroundedAnswer`, `attachSourceCitations`, `handleFollowUpRequest`.
  - `quizzes` (`quizService.js`, `quizRoutes.js`): MCQ generation, teacher review queue, student quiz builder.
  - `assessment` (`assessmentService.js`, `assessmentRoutes.js`): duplicate-checked attempt submission, auto-grading, attempt history.
  - `analytics` (`analyticsService.js`, `analyticsRoutes.js`): topic mastery, adaptive difficulty, student/teacher dashboards, CSV export.
  - `recommendations` (`recommendationService.js`, `recommendationRoutes.js`): prerequisite-aware recommendations.
  - `feedback` (`feedbackService.js`, `feedbackRoutes.js`): feedback submission & teacher review.
  - `notifications` (`notificationService.js`, `notificationRoutes.js`): list & mark read (`createNotification` unused).
- **Error Handling Assessment:** Centralized `errorHandler.js` maps `DomainError` subclasses + `TypeError` + `MulterError` to `{ error: { code, message, details } }`. **Defects:** (1) `ingestionWorker.js:90` swallows rejections via `.catch(() => {})`; (2) `store.js` swallows `fs` read/write errors; (3) no `InfrastructureError` / 502–504 mapping; (4) malformed JSON `SyntaxError` from `express.json()` maps to `500` instead of `400`; (5) `OutOfScopeError` is dead code; (6) 33 repeated `try/catch` blocks across routes.

---

## 7. Functional Requirement Status (`FR-01`–`FR-24`)

*(Full 13-column matrix in [docs/requirements/functional-requirements.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/requirements/functional-requirements.md))*
- **IMPLEMENTED AND VERIFIED (4):** `FR-08`, `FR-10`, `FR-11`, `FR-12` (with route-vs-adapter threshold nuance on `FR-08`).
- **IMPLEMENTED BUT NOT VERIFIED (4):** `FR-03`, `FR-16`, `FR-17`, `FR-18`, `FR-21` → *count: 5* (`FR-03`, `FR-16`, `FR-17`, `FR-18`, `FR-21`).
- **PARTIALLY IMPLEMENTED (15):** `FR-01`, `FR-02`, `FR-04`, `FR-05`, `FR-06`, `FR-07`, `FR-09`, `FR-13`, `FR-14`, `FR-15`, `FR-19`, `FR-20`, `FR-22`, `FR-23`, `FR-24`.
- **NOT IMPLEMENTED (0)** at module level, though specific sub-features (PDF export, dynamic reminders, material delete API, real binary OCR, SSO) are missing.

---

## 8. Specification Gap Status (`SG-01`–`SG-18`)

*(Full register in [docs/requirements/specification-gaps.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/requirements/specification-gaps.md))*
- **Resolved:** `SG-06` (with Admin bypass nuance), `SG-07` (Lab 4).
- **Implemented Without Formal Approval:** `SG-03` (`15 MB` vs `20 MB`), `SG-05`, `SG-08` (partial), `SG-09` (`80/55`), `SG-10` (`75/50`, weights), `SG-11`, `SG-12` (`40% < 60%`), `SG-14`, `SG-15` (24h HMAC).
- **Unresolved Decisions Needed:** `SG-01` (`0.15` vs `0.60`), `SG-02` (5s SLA), `SG-04` (real OCR), `SG-12` (min class size & reminder schedule), `SG-13` (PDF & filters), `SG-16` (privacy/retention/Admin scope), `SG-17` (worker recovery), `SG-18` (scale/NFRs).

---

## 9. Architecture Compliance Summary

*(Full matrix & dependency map in [docs/architecture/architecture-audit.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/architecture-audit.md))*
- **Layer 3 Purity & Cycles:** Zero circular dependencies in Layer 3 and zero Express/DB imports inside `*Service.js`.
- **Violations:** Layer 2 (`authMiddleware.js:13`, `assistantRoutes.js:15,60,89,92,125,165,185`, `materialRoutes.js:69`) and Background Worker (`ingestionWorker.js:16-76`) bypass Layer 3 and mutate/query `adapters.repos` directly. `adapters.js` mixes integration adapters with repositories and exposes raw `store`. `store.js` duplicates `hashPassword`.

---

## 10. Security Findings & F1–F7 Comparison

### Vulnerability Register

| ID | Severity | File & Location | Description & Attack Scenario | Required Verification Test | Status |
|---|---|---|---|---|---|
| **SEC-01** | **CRITICAL** | `authService.js:13,82-109`, `authRoutes.js:10-17` | Public `/register` accepts `role: "Admin"` or `"Teacher"`. Unauthenticated attacker registers as `Admin`, lists all users, or suspends accounts. | `POST /auth/register` with `role: "Admin"` must return `403`/`400` or force `"Student"`. | **OPEN** |
| **SEC-02** | **HIGH** | `authService.js:14,32-75` | Hardcoded fallback `AUTH_SECRET` (`"ai-learning-platform-dev-secret"` — value redacted in public docs; observable in source). Attacker forges HMAC tokens for any user. No token revocation on logout. | Startup fail-fast check in prod + token rejection after logout/revocation. | **OPEN** |
| **SEC-03** | **HIGH** | `materialRoutes.js:48-55`, `materialService.js:12-64` | Express upload trusts file extension / `body.fileType` without checking `req.file.mimetype` or file magic bytes (`%PDF-`, `PK`). Renamed `.exe` passes validation. | Upload `evil.pdf` with `MZ` header / `application/x-msdownload` to HTTP endpoint -> `400`. | **OPEN** |
| **SEC-04** | **MEDIUM** | `assistantRoutes.js:25-41` | Production AI route omits prompt-injection check (`INJECTION_Q`), `maxQuestionChars` cap, and XSS `<script>` rejection (only `real-adapter.js` enforces these). | `POST /ai-assistant/.../ask` with injection string / `>1000` chars / `<script>` -> refused/rejected. | **OPEN** |
| **SEC-05** | **MEDIUM** | `courseService.js:80,109`, `analyticsRoutes.js:55`, `analyticsService.js:283` | Non-alphanumeric `courseCode` allows `Content-Disposition` header injection; CSV export lacks formula-injection prefix escaping (`=`, `+`, `-`, `@`). | Course creation rejects special chars in `code`; CSV cells starting with `=` are prefixed. | **OPEN** |
| **SEC-06** | **MEDIUM** | `app.js:27-28`, `errorHandler.js:38-42` | Wildcard `cors()`, no rate limiting on `/auth/*` or `/ai-assistant/*`, no Helmet headers, and `500` errors expose `err.message` when `NODE_ENV !== "production"`. | Rate-limit 429 test + header assertions + masked 500 error test. | **OPEN** |
| **SEC-07** | **MEDIUM** | `courseService.js:20-26`, `store.js:8,648`, `LoginPage.jsx:172-186` | Admin bypasses `requireTeacherOwnership`; `store-data.json` stores plaintext chats/grades/emails inside `src/config/`; demo passwords embedded in client UI. | Admin course-access policy test (`SG-16`); remove prod demo credentials. | **OPEN** |
| **SEC-08** | **LOW** | `authService.js:89,113` | Min password length 6; `Date.now()` audit ID collision; failed logins and 403 denials not audited. *(Positive: `scrypt` + 16B random salt + `timingSafeEqual`; `memoryStorage` avoids disk traversal.)* | Password complexity test + failed-login audit log test. | **OPEN** |

### Comparison Against Earlier Findings (`F1`–`F7`)
> **Audit Note:** No document defining an earlier `F1`–`F7` list exists in the repository or workspace. Therefore, mapping `F1`–`F7` cannot be verified against a named baseline list (`NOT VERIFIED` — do not invent `F1`–`F7` definitions). Above **SEC-01..SEC-08** capture all source-verified findings directly observed in the code.

---

## 11. Database and Persistence Assessment

*(Full MongoDB design & migration assessment in [docs/architecture/mongodb-design-proposal.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/mongodb-design-proposal.md))*
- **Actual Implementation:** `LocalStore` (`server/src/config/store.js`) loads `store-data.json` synchronously at startup (`fs.readFileSync`) and rewrites the entire file synchronously (`fs.writeFileSync`) on every `save()`, silently ignoring read/write errors (`lines 634-636, 649-651`). When `NODE_ENV === "test"` (`line 665`), persistence is disabled (in-memory only).
- **Limitations:** No atomic transactions, no unique indexes (race conditions can create duplicate emails/course codes/attempts), blocks event loop on large JSON writes, no schema validation, no migration framework, and corrupted JSON silently resets to initial seed data (`line 638`).

---

## 12. AI Assistant Audit & 13. Ingestion Audit

### Pipeline Trace
`POST /api/materials/course/:courseId/upload` (`materialRoutes.js`) → `materialService.createOrUpdateMaterial` → `enqueueIngestionJob` (`setTimeout(..., 50)`) → `processIngestionJob` (`ingestionWorker.js`) → `ingestAndIndexMaterial` (Lab 4 `ingestionService.js`) → `textExtractor` / `ocrAdapter` → `indexAdapter.upsertChunks` → `store.data.chunks`.  
`POST /api/ai-assistant/course/:courseId/ask` (`assistantRoutes.js`) → `assertCourseAccess` → `retrieveCourseContext` (Lab 4) → `generateGroundedAnswer` (Lab 4) → `attachSourceCitations` (Lab 4) → `repos.conversations.upsert` + `repos.activities.create`.

### Key Findings
- **PDF/DOCX/PPTX Extraction (`adapters.js:53-98`):** Only `TXT` and XML-based uncompressed `.docx`/`.pptx` or uncompressed `(text) Tj` PDFs parse cleanly from `Buffer`. Compressed binary Office ZIP archives and FlateDecode PDFs require the teacher to paste `contentText` or pass `pages` (`CourseMaterialsPanel.jsx:205`).
- **OCR (`adapters.js:122-144`):** No real OCR engine is integrated; `ocrAdapter` reads `material.ocrPages`, `material.pages`, `contentText`, or ASCII fallback.
- **Course Isolation & Grounding:** Enforced cleanly in `retrieveCourseContext` + `retrievalAdapter` + `generateGroundedAnswer` + `attachSourceCitations`.
- **Production Route vs. `real-adapter.js` Divergence (`HIGH`):** `real-adapter.js` implements greedy multi-chunk set-cover scoring, `0.60` threshold, `INJECTION_Q`, `maxQuestionChars`, conflict detection, and `EXT_TO_MIME` checks inside the test adapter—**none of which exist in `assistantRoutes.js` (uses `0.15`) or `materialRoutes.js`**.

---

## 14. Quiz, Assessment & Personalization Audit

- **Quiz Generation (`quizService.js:13-78`):** Excludes duplicate prompt strings, gates student visibility to `status === "APPROVED"`, and tags `sourceFile`/`sourcePage`. **Defect:** `llmAdapter.generateMcqs` (`adapters.js:390-395`) creates 3 static boilerplate wrong options.
- **Assessment (`assessmentService.js:11-92`):** Prevents duplicate submission via `clientAttemptId` (`ConflictError`), auto-grades against approved questions, and logs `QUIZ_ATTEMPT`. **Defect:** `buildQuizForStudent` (`quizService.js:181`) takes `.slice(0, count)` deterministically without shuffling or excluding recently mastered/attempted questions; UI submits `-1` silently for blank answers.
- **Analytics & Recommendations (`analyticsService.js`, `recommendationService.js`):** Implements weighted accuracy, trend, doubt penalty, cold start, adaptive difficulty, struggling topic detection, CSV export, and prerequisite swapping. **Gaps:** All formulas/thresholds unapproved (`SG-09`–`SG-13`), prerequisite swap can hide the original weak topic (`recommendationService.js:24,87`), PDF export & filters missing (`FR-22`), and **0 automated tests** exist.

---

## 15. Worker and Reliability Audit

- **Implementation:** `server/src/workers/ingestionWorker.js` manages `PENDING` → `PROCESSING` → `INDEXED` / `FAILED` with idempotency check (`if (job.status === "INDEXED") return ...`, `line 20`) and recursive retry up to `maxRetries = 2` (`line 60`).
- **Critical Reliability Defects:**
  1. `enqueueIngestionJob` uses volatile in-memory `setTimeout(..., 50)` (`line 89-91`); server restart strands `PENDING`/`PROCESSING` jobs permanently.
  2. `.catch(() => {})` (`line 90`) silently drops unexpected rejections without logging or setting `FAILED`.
  3. Synchronous recursive retry (`line 66`) has zero backoff delay.
  4. Directly mutates Layer 4 `adapters.repos` instead of calling Layer 3 lifecycle services.

---

## 16. Test Audit

| Test Suite / File | Cases | Target Exercised | Executed in Phase 0? | Actual Result | Classification | Coverage Gaps |
|---|---|---|---|---|---|---|
| `server/test/lab4.test.js` (Part A: 7 unit tests) | 7 | `ingestionService.js` & `assistantService.js` (real Layer 3 + mock adapters) | **Yes** (`2026-12-16T11:39:50+05:30`) | `7 pass, 0 fail` | **PASS** | Does not test `authService`, `courseService`, `quizService`, `assessmentService`, `analyticsService`, `recommendationService`, `feedbackService`, `notificationService`, or `ingestionWorker` |
| `server/test/lab4.test.js` (Part B: 1 E2E API test) | 1 | Real Express app + in-memory `LocalStore` (login, 403, TXT upload, ask, follow-up, OOS, hide) | **Yes** (`2026-12-16T11:39:50+05:30`) | `1 pass, 0 fail` (`486ms`) | **PASS** | Misses `register`, `Admin`, `courses`, `quizzes`, `assessment`, `analytics`, `recommendations`, `feedback`, `notifications`, binary uploads, malformed JSON |
| `ai-assistant-tests` (Mock mode) | 80 | `mock-assistant.js` | **Yes** (`2026-12-16T11:39:50+05:30`) | `80 pass, 0 fail` (`151ms`) | **MOCK PASS** | Reference mock only |
| `ai-assistant-tests` (`real-adapter.js`) | 80 | Layer 3 (`ingestionService`, `assistantService`) + Layer 4 (`adapters.js`) + in-adapter rules | **Yes** (`2026-12-16T11:39:50+05:30`) | `80 pass, 0 fail` (`11.25s`) | **PASS (Adapter-Scoped)** | Bypasses Express HTTP routes (`app.js`, `authMiddleware`, `materialRoutes`, `assistantRoutes`); duplicates MIME/injection/conflict logic inside adapter |
| `client/` UI & `TC-AI-NF-07` UI Accessibility | — | React UI | **No** (no tests exist) | — | **NOT RUN** | Zero automated frontend/Playwright tests |
| Project-wide 84-case register | 84 | — | **No** (document not in repo) | — | **NOT RUN** | External register document not available in workspace |

*(Note: The 58-case subset described in `README.md:149-156` overlaps with the 80-case TDR suite and is not additive.)*

---

## 17. Course & Project Documentation Review

- **Available & Inspected:**
  - Lab 3 Architecture Design (`FR-01`–`FR-24`, `SG-01`–`SG-18`, `ADR-001`–`ADR-005`, `AFM-1`–`AFM-5`, `FM-01`–`FM-10`).
  - Lab 4 Code Generation Verification (`FR-07`–`FR-12`, Q1–Q5, IR-01–IR-05).
  - Repository `README.md` (note: lines 1–247 contain an older generic Python/SRS template claiming `requirements.txt` and `test_*.py`, conflicting with lines 249–283 which document the actual Node/React app) and `ai-assistant-tests/README.md` + `results.csv`.
- **Not Available in Workspace (`NOT VERIFIED`):**
  - Chapters 1, 2, and 3 course textbooks/slides; Lab 8: Agentic AI in Practice; 84-case project-wide test register; Prompt Records (PR), Debugging Records (DBG), Review Records (REV), formal API OpenAPI docs, Deployment Guide, and Viva/Demo evidence.

---

## 18. Known Defects Summary

1. **[CRITICAL]** Unauthenticated Admin/Teacher self-registration (`authService.js:82-109`).
2. **[HIGH]** Hardcoded `AUTH_SECRET` fallback (`authService.js:14`).
3. **[HIGH]** Missing MIME/magic-byte check on Express uploads (`materialRoutes.js:48-55`).
4. **[HIGH]** Swallowed async errors in `ingestionWorker.js:90` + Layer 2/Worker direct `repos` access.
5. **[HIGH]** `real-adapter.js` security/scoring divergence from `assistantRoutes.js` (`0.15` vs `0.60`, missing `INJECTION_Q` & `maxQuestionChars`).
6. **[MEDIUM]** Malformed JSON returns `500` in `errorHandler.js`; `store.js` swallows disk errors; missing `DELETE` material endpoint, PDF export, and dynamic notifications; `CourseChatbot` & `App.jsx` missing `try/catch` on clear/load/notification actions; `QuizWorkspace` submits `-1` silently and edits `prompt` only.

---

## 19. Risks and Limitations

- **Security Exposure:** Public `Admin` registration and default secret make the current server unsafe outside isolated localhost demos.
- **Persistence Fragility:** Single JSON file rewrite is unsuitable for multi-user concurrency or production deployment.
- **Test Blind Spots:** `FR-13`–`FR-24` and HTTP routes for `materialRoutes`/`assistantRoutes` guardrails lack direct Express tests.

---

## 20. Recommended Next Steps

1. Review and approve `SG-01`–`SG-18` decisions and the MongoDB design proposal (`docs/architecture/mongodb-design-proposal.md`).
2. Execute Phase 1/2 security & error-handling hardening (`register` restriction, `AUTH_SECRET`, upload MIME checks, worker `.catch()`, `SyntaxError`/`InfrastructureError`, route guardrails).
3. Refactor Layer 2/Worker/Layer 4 boundaries cleanly before swapping Layer 4/5 from `LocalStore` to MongoDB + Mongoose.
4. Add full HTTP integration tests (`FR-01`–`FR-24`) and architecture boundary tests.
