# Phase 7 Stage 0 — Read-Only Final Baseline Audit & Stage 1 Plan

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Repository:** `https://github.com/sharanu-patil33/Ai-assisted-portal`  
**Audit Date:** 2026-12-18  
**Branch Audited:** `abhi` (`0e5c522`; `main` untouched)  
**Mode:** Strict Read-Only Baseline Audit (zero application files modified).

---

## 1. Independent Verification of Historical Baseline

All baseline claims from Phases 1–6 were independently re-executed and observed:

| Check | Command | Result | Observed Output |
| :--- | :--- | :--- | :--- |
| Backend Automated Suite | `npm.cmd --prefix "AI-Personalized-Learning/server" test` | **PASS** | **`42 / 42` passed**, `0` failed (`29067.86ms`, `node --test --test-concurrency=1 test/*.test.js`) |
| AI Assistant Adapter Suite | `node "AI-Personalized-Learning/ai-assistant-tests/ai-assistant-tests/ai-assistant.test.js"` | **PASS** | **`80 / 80` passed**, `0` failed (`57.11ms`) |
| Frontend Production Build | `npm.cmd --prefix "AI-Personalized-Learning/client" run build` | **PASS** | **`1589` modules built** in `1.72s` (`dist/assets/index-BU2x6_ei.js`, `256.51 kB`) |
| Server Dependency Audit | `npm.cmd --prefix "AI-Personalized-Learning/server" audit --json` | **PASS** | **`0` vulnerabilities** across `148` production dependencies |
| Client Dependency Audit | `npm.cmd --prefix "AI-Personalized-Learning/client" audit --json` | **PARTIAL (Dev-only Advisories)** | `2` devDependency advisories (`vite <= 6.4.5` Critical GHSA-p4f5-76q4-ffq7 dev-server advisory; `esbuild <= 0.24.2` Moderate) — **`0` runtime prod vulnerabilities** |
| Browser DOM & Print-Preview E2E | — | **NOT VERIFIED** | Neither Playwright nor Cypress is installed; interactive UI/DOM and print-preview verification remain manual/unautomated |

---

## 2. Area-by-Area Audit Findings

### A. Git, Repository & Secret Hygiene
- **Current Branch:** `abhi` (`0e5c522`, Phase 1–5 commit); `main` is completely untouched.
- **Working Tree State:** Uncommitted Phase 6 implementation (`15` modified files, `5` untracked files: `client/src/components/AnalyticsCharts.jsx`, `server/test/phase6-analytics.test.js`, `docs/engineering/phase-6-*.md`).
- **Secret Tracking Check:** `.gitignore` ignores `.env`, `.env.*`, `*.log`, `server/src/config/store-data.json`, and `server/backups/`. Verified via `git ls-files` that no `.env`, backup JSON, or credential files are tracked (`server/.env.example` uses safe placeholders only).

### B. Frontend (`client/src/`)
- **Functional Coverage:** All Student (`LoginPage`, `CourseManagerPanel`, `CourseMaterialsPanel`, `CourseChatbot`, `QuizWorkspace`, `StudentDashboard`), Teacher (`TeacherDashboard`, `CourseMaterialsPanel`, `QuizWorkspace` review queue), and Admin (`AdminPanel` governance: user provisioning, role/active updates, audit logs) views exist and compile cleanly.
- **Verified Frontend Defects & UX/Performance Issues:**
  1. **Missing CSS Utility Classes in `AnalyticsCharts.jsx` (Low/Medium Bug):** `ActivitySeriesChart` legend uses `.row`, `.wrap`, `.mt-2`, and `.text-muted` classes that do not exist in [index.css](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/index.css), breaking legend horizontal alignment and spacing.
  2. **Mobile Horizontal Overflow & Clipping (Medium UX Bug):**
     - `.grid-2` in [index.css](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/index.css#L87-L91) uses `minmax(320px, 1fr)`, overflowing screens narrower than `360px`.
     - Wide tables in [TeacherDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/TeacherDashboard.jsx) and [QuizWorkspace.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/quizzes/QuizWorkspace.jsx) lack responsive horizontal scroll wrappers (`overflow-x: auto`).
     - Notification dropdown in [Layout.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/components/Layout.jsx#L49) hardcodes `width: 340` instead of `min(340px, calc(100vw - 24px))`.
     - Active Course `<select>` in [App.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/App.jsx#L151) has `minWidth: 280` without `maxWidth: "100%"`, and its parent card omits `no-print` so it renders inside printed PDF reports.
  3. **Duplicate / Redundant API Fetches on Navigation & Course Switching (Medium Performance):**
     - Both [StudentDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/StudentDashboard.jsx) and [TeacherDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/TeacherDashboard.jsx) trigger `setAppliedFilters({})` in one `useEffect` and fetch in another depending on `[course.id, refreshKey, appliedFilters]`, firing duplicate API fetches when switching courses after filtering.
     - `bumpRefresh()` in [CourseWorkspacePage.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/pages/CourseWorkspacePage.jsx) triggers `loadWorkspaceData()` in `App.jsx` (re-fetching `/api/courses` + `/api/notifications`) even after AI chat messages or material-read actions where the course catalog has not changed.

### C. Backend (`server/src/`)
- **Layering & Security Controls:** 5-layer downward dependency boundaries (`ADR-001`), Lab 4 verified functions (`0` diff), centralized JWT + `tokenVersion` revocation, RBAC, course ownership/enrolment isolation, magic-byte upload checks, prompt-injection detection, CSP/security headers, rate limiters, CSV formula neutralization, and Gemini timeouts/retries are active.
- **Verified Backend Defects, Security & Performance Findings:**
  1. **Security — Untrusted HTTP Client Override of `minRelevanceScore` (`Medium`):** [assistantRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/ai-assistant/assistantRoutes.js#L28-L37) passes client-supplied `req.body.minRelevanceScore` directly to `askCourseAssistant`, allowing any enrolled user to submit `0.0001` or `-1` and bypass the configured `AI_RELEVANCE_THRESHOLD` (`0.15`). *(Unit tests pass `minRelevanceScore` directly to Layer 3, never over HTTP.)*
  2. **Security/Reliability — Un-gated `simulateFailure` Test Hook on Upload Route (`Low`):** [materialRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/materials/materialRoutes.js#L40-L41) accepts `body.simulateFailure` unconditionally regardless of `NODE_ENV === "production"`.
  3. **Performance — N+1 Quiz Attempt Queries in Recommendation Engine (`Medium`):** [recommendationService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/recommendations/recommendationService.js#L91-L94) awaits `determineAdaptiveDifficulty(...)` per topic candidate (`buildRecEntry`), re-querying `repos.attempts.listByStudentAndCourse(studentId, courseId)` repeatedly for each topic in a course.
  4. **Reliability — Shallow `/api/health`, Dev CORS Port Coverage, & Shutdown Timeout (`Low`):**
     - `/api/health` in [app.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/app.js#L102-L110) reports `"status": "ok"` without verifying live MongoDB connectivity when `PERSISTENCE_DRIVER=mongo`.
     - Dev CORS fallback origins (`parseAllowedOrigins`) omit Vite fallback port `5174` and preview port `4173`.
     - Graceful shutdown in [server.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/server.js#L34-L42) lacks a fallback timeout guard if keep-alive sockets linger.
  5. **Reliability — `TypeError` Blanket Mapping to `400` (`Low`):** [errorHandler.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/middleware/errorHandler.js#L31) maps every JavaScript `TypeError` to `400 INVALID_INPUT`, risking masking internal null/undefined runtime bugs as client errors. *(Need to keep Layer 3 direct `TypeError` tests working while distinguishing unexpected Express runtime bugs safely.)*

### D. Database (`MongoDB 9.0.4`, Port `27018`, Replica Set `rs0`)
- **Live Collection & Index Audit:** Verified `17` physical collections with exact non-TTL indexes and `0` live TTL indexes:
  - `users` (`6` docs, `3` idx), `courses` (`3` docs, `4` idx), `enrolments` (`7` docs, `3` idx), `materials` (`5` docs, `2` idx), `material_versions` (`5` docs, `3` idx), `material_chunks` (`9` docs, `5` idx), `ingestion_jobs` (`0` docs, `3` idx), `conversations` (`1` doc, `2` idx), `messages` (`0` docs, `3` idx), `questions` (`6` docs, `2` idx), `quiz_attempts` (`6` docs, `4` idx), `activities` (`7` docs, `3` idx), `mastery_records` (`1` doc, `2` idx), `recommendations` (`10` docs, `2` idx), `notifications` (`3` docs, `3` idx), `feedback` (`1` doc, `2` idx), `audit_logs` (`62` docs, `2` idx).
- **PatentFind Isolation (`27017`):** Windows `MongoDB` service confirmed `Running` and untouched.
- **Unresolved Governance Decisions Preserved:** `SG-06` (Admin course-access policy), `SG-16` (Privacy/retention & 365-day TTL activation), and `SG-12` (`low_sample` `< 3` attempts / `< 2` students **PROPOSED**).

### E. Security Dependency Advisories (`client/package.json`)
- **Vite Dev Server Advisories (`Critical / Dev-Only`):** `client` uses `vite@^5.4.11` (`5.4.21`), which triggers `npm audit` `vite <= 6.4.5` (`GHSA-p4f5-76q4-ffq7` & related dev-server/Windows `launch-editor` advisories) and `esbuild <= 0.24.2` (`GHSA-67mh-4wv8-2f99`, Moderate). Does **not** affect the static production bundle or backend runtime; remediation requires semver-major upgrade to `vite@8.4.4` (held pending explicit approval).

### F. Documentation & Submission-Readiness Gaps
- **Root `README.md` Critically Outdated (High Submission Gap):** Lines `120–206` still contain placeholder text (`Frontend | To be specified`, `Database | To be specified`, `58` test cases instead of `80` AI + `42` backend tests, Python `pip install -r requirements.txt` instructions, and fictional `frontend/`/`backend/` folder tree conflicting with the actual `client/` + `server/` + MongoDB + Gemini implementation appended below at line 249).
- **Missing Consolidated Submission Package:** Requires unified API reference, MongoDB startup guide, troubleshooting guide (e.g., port `5000` `EADDRINUSE` recovery), demo workflow, viva preparation notes, `phase-7-implementation-report.md`, `phase-7-final-verification.md`, and `final-project-readiness-report.md`.

---

## 3. Proposed Phase 7 Stage 1 Implementation Plan (Awaiting Approval)

1. **Stage 7.1 & 7.3 — Backend Security & Reliability Hardening:**
   - Remove HTTP `minRelevanceScore` client override from [assistantRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/ai-assistant/assistantRoutes.js) (while keeping Layer 3 signature intact + adding `[0.05, 0.95]` sanity bounds if internally supplied).
   - Gate `simulateFailure` on `NODE_ENV !== "production"` in [materialRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/materials/materialRoutes.js).
   - Upgrade `/api/health` in [app.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/app.js) with live MongoDB readiness status (`503` when `driver === "mongo"` and disconnected), add `5174`/`4173` to dev CORS fallback origins, add bounded `5s` socket drain timeout on `SIGINT`/`SIGTERM` in [server.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/server.js), and inspect/safely scope `errorHandler.js` `TypeError` handling.
2. **Stage 7.4 — Backend & Frontend Performance Optimizations (with Before/After Measurement):**
   - Eliminate N+1 `determineAdaptiveDifficulty` queries in [recommendationService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/recommendations/recommendationService.js) by passing preloaded `attempts` (reducing DB queries from $3 + K$ to constant `3`).
   - Eliminate duplicate API refetches on course change in [StudentDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/StudentDashboard.jsx) and [TeacherDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/TeacherDashboard.jsx), and decouple activity-log refreshes from full `/api/courses` reloads in [App.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/App.jsx) / [CourseWorkspacePage.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/pages/CourseWorkspacePage.jsx).
3. **Stage 7.2 — Frontend Polish & Responsive Accessibility Fixes:**
   - Add missing utility classes (`.row`, `.wrap`, `.mt-2`, `.text-muted`, `.table-responsive`), fix `.grid-2` mobile minimum width in [index.css](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/index.css), add `.table-responsive` wrappers in [TeacherDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/TeacherDashboard.jsx) and [QuizWorkspace.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/quizzes/QuizWorkspace.jsx), fix mobile width of the notification popover in [Layout.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/components/Layout.jsx), and add `no-print` + mobile width cap to the course bar in [App.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/App.jsx).
4. **Stage 7.5–7.7 — End-to-End Integration & Integrity Test Suite (`server/test/phase7-integration.test.js`):**
   - Full HTTP Student (register -> login -> enrol -> read material -> AI ask/follow-up + threshold security block -> quiz build/submit -> adaptive progression -> mastery -> recommendations -> reminders -> filtered dashboard -> CSV) & Teacher (create course -> topic/prereq -> upload -> generate/approve MCQ -> analytics -> gap diagnostics -> filtered export) E2E workflows across `LocalStore` and live `MongoDB rs0`.
5. **Stage 7.8–7.9 — Clean Documentation, Submission & Readiness Package:**
   - Rewrite [README.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/README.md) accurately (removing legacy Python/"To be specified" contradictions), create `phase-7-implementation-report.md`, `phase-7-final-verification.md`, `final-project-readiness-report.md` (with API reference, demo script, troubleshooting & viva notes), and update `journal.md`.
6. **Optional Decision Gates Requiring Your Input Before Proceeding:**
   - **Browser E2E:** Playwright/Cypress is not installed (`package.json` unchanged). Confirm whether Phase 7 browser checks should remain manual checklist-based (zero new dependencies) or if you want Playwright installed after approval.
   - **Vite Dev Dependency Advisory (`GHSA-p4f5-76q4-ffq7`):** Confirm whether to leave `vite@^5.4.11` as a dev-only accepted risk (recommended to avoid breaking Vite 8 build config changes before submission) or attempt an upgrade to Vite 8.
