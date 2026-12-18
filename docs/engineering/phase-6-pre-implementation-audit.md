# Phase 6 Pre-Implementation Audit — Advanced Dashboards, Learning Analytics & Performance Insights

- **Project:** AI-Assisted Personalized Learning System for Engineering Courses
- **Phase:** 6 — Stage 0 Read-Only Audit & Implementation Plan
- **Git Branch & Commit:** `abhi` at `0e5c522e8a660c4a9c643b3bbd0fe2b3fa42947c` (`Complete AI personalized learning system phases 1-5`); working tree clean; `main` untouched at `15f55785b7006fe033e36bfa70084cce0b3dcb01`
- **Date:** 2026-12-18
- **Environment Observed:**
  - `client/package.json`: `react@^18.3.1`, `react-dom@^18.3.1`, `lucide-react@^0.460.0`, `vite@^5.4.11` (zero charting or PDF libraries installed).
  - `server/package.json`: `@google/genai@^3.10.0`, `cors@^2.8.5`, `express@^4.21.2`, `mongoose@^9.13.6`, `multer@^1.4.5-lts.1`; test command `node --test --test-concurrency=1 test/*.test.js`.
  - PatentFind Windows service `MongoDB` (`27017`): `Running`; dev `mongod` on `27018` currently stopped after prior session restart (restartable separately when running live Mongo integration tests).

---

## 1. Existing Analytics Functionality & APIs (Reused In-Place)

### 1.1 Existing Backend Endpoints & Services
- **`GET /api/analytics/course/:courseId/student-dashboard`** ([analyticsRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsRoutes.js) -> [analyticsService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsService.js#L414-L456)):
  - Enforces `assertCourseAccess(courseId, user, repos)`.
  - Computes per-course `overallProgress`, `completedTopics`, `totalTopics`, `avgQuizScore`, `totalAttempts`, `topicMastery[]` (Phase 5 `v2.0` formula with `factorBreakdown`, `lastActivityAt`, `latestScore`, `attemptsCount`, `doubtCount`, `followUpCount`, `materialReads`), `weakAreas`, `strongAreas`, and `scoreTrend[]`.
- **`GET /api/analytics/course/:courseId/activities`** ([analyticsRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsRoutes.js) -> `listStudentActivities`):
  - Student-scoped (`req.user.id` only; explicit `403` on foreign `?studentId`), supports `{ topicId, type, limit, offset }`.
- **`GET /api/analytics/course/:courseId/teacher-dashboard`** ([analyticsService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsService.js#L458-L562)):
  - Enforces `requireRole("Teacher", "Admin")` + `requireTeacherOwnership: true`.
  - Computes `enrolledStudents`, `totalAttempts`, `classAverage`, `scoreDistribution` (`0-39`, `40-59`, `60-79`, `80-100`), `topicPerformance[]`, `strugglingTopics`, `studentsNeedingAttention[]`, and `mostAskedDoubts[]`.
- **`GET /api/analytics/course/:courseId/teacher-export`** (`buildTeacherCsvExport`):
  - Returns formula-escaped (`escapeCsvCell`) CSV with slug-sanitized `Content-Disposition` filename.
- **`GET /api/assessment/course/:courseId/attempts`** ([assessmentRoutes.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/assessment/assessmentRoutes.js)):
  - Returns student's attempts sorted newest-first (including `answers[]` snapshots with `complete` vs `legacy_incomplete` markers).

### 1.2 Existing Database Fields Available (Zero New Collections Needed)
All Phase 6 metrics derive from the existing **17 physical collections** (and equivalent `LocalStore` structures):
- `activities`: `studentId`, `courseId`, `topicId`, `type` (`MATERIAL_READ`, `AI_DOUBT`, `AI_FOLLOW_UP`, `QUIZ_ATTEMPT`), `materialId`, `attemptId`, `interactionKind`, `mode`, `difficulty`, `correctCount`, `totalQuestions`, `scorePercent`, `createdAt` (indexes `#25`, `#26`).
- `mastery_records`: `courseId`, `studentId`, `topicId`, `masteryScore`, `classification` (`strong`/`moderate`/`weak`/`not_started`), `attemptsCount`, `doubtCount`, `materialReads`, `completed`, `formulaVersion`, `factorBreakdown`, `lastActivityAt`, `computedAt` (unique index `#27`).
- `quiz_attempts`: `courseId`, `topicId`, `studentId`, `difficulty`, `totalQuestions`, `correctCount`, `scorePercent`, `timeTakenSec`, `answers[]`, `submittedAt` (indexes `#22`, `#23`, `#24`).
- `courses`: `code`, `title`, `teacherId`, `units[].topics[]` (`topicId`, `title`, `prerequisiteTopicIds`).
- `enrolments`, `materials` (`active`, `status`, `version`, `topicId`), `recommendations`, `notifications`, `users` (`name`, `email`, `role`).

### 1.3 Existing Frontend Dashboards
- [StudentDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/StudentDashboard.jsx): 4 KPI cards, Topic Mastery Breakdown (expandable `factorBreakdown` + formula tooltip), basic flexbox vertical bars (`scoreTrend`), Recommendations with deep links, filterable Recent Learning Activity timeline.
- [TeacherDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/TeacherDashboard.jsx): Struggling Topic alert, 4 KPI cards, CSS progress-track `scoreDistribution`, Most-Asked Doubts, Topic-Wise Class Performance table, Students Needing Attention table, CSV export, Syllabus Topic creation form.
- [AdminPanel.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/AdminPanel.jsx): Account provisioning, role/status management, audit logs (governance only).

---

## 2. Missing Functionality & Code Findings (By Stage)

| Stage | Missing / Incomplete Capability Verified in Audit |
|---|---|
| **6.1 Advanced Student Analytics** | `getStudentDashboard` is single-course only without `totalCoursesEnrolled`, `topicsInProgressCount`, `topicsNotStartedCount`, cross-course overview summary, or **study consistency** (active study days in last 7d/30d & streak computed from real timestamps — never fabricated minutes). |
| **6.2 Topic-Wise Analytics** | `topicMastery[]` exposes `masteryScore` and `latestScore`, but omits unweighted `averageAccuracy`, `bestScore`, and explicit `performanceTrendDirection` (`improving` / `declining` / `stable` / `insufficient_data`). |
| **6.3 Quiz Performance Analytics** | Lacks difficulty-level breakdown (`easy`/`medium`/`hard` counts & accuracy), cumulative `totalCorrect`/`totalAnswered` accuracy stats, difficulty/date filters on history, and **expandable historical attempt review** inside [QuizWorkspace.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/quizzes/QuizWorkspace.jsx) (must guard `legacy_incomplete` rows where prompts/options are null). |
| **6.4 Learning Activity Analytics** | Lacks daily/weekly activity frequency series (grouped by `MATERIAL_READ`, `AI_DOUBT`, `AI_FOLLOW_UP`, `QUIZ_ATTEMPT`) and material study coverage count (`studiedMaterials / activeIndexedMaterials`), explicitly separating tracked interactions from timed quiz seconds (`timeTakenSec`). |
| **6.5 Teacher Class Analytics & N+1 Fix** | **Performance Defect ([analyticsService.js:513-534](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsService.js#L513-L534)):** loops `enrolments.map(...)` calling `computeTopicMasteryForStudent` + `users.findById` per student (**N+1 queries**). Missing: `activeStudentsCount`, `lowMasteryStudentsCount`, `quizParticipationPercent`, material engagement effectiveness per topic, class trend over time, and a complete enrolled student performance table (not just weak students). |
| **6.6 Difficulty & Learning Gap Analysis** | Current `struggling` boolean (`attemptsCount > 0 && lowRatio >= 0.4`) ignores minimum sample size (`1` attempt triggers "struggling" class alert). Missing multi-signal insights (low mastery, low participation, declining score slope, high doubt ratio) + explicit `confidence: "low_sample" | "sufficient"` (`minAttempts = 3` / `minStudents = 2` **`PROPOSED`**) separating measured facts from inferred insights. |
| **6.7 Visualizations** | No charting library is installed; existing UI uses flexbox bars (`scoreTrend`) and progress tracks only. Missing responsive **Line**, **Bar**, **Doughnut**, and **Daily/Weekly Activity** charts with tooltips, loading/empty/error states, built in pure lightweight SVG (0 new npm packages). |
| **6.8 Filtering & Reporting (`SG-13` / `FR-22`)** | Missing `topicId`, `fromDate`, `toDate`, and Teacher-only `studentId` query filters on dashboards & CSV export. PDF export (`SG-13`) has no library approved yet; cleanest zero-dependency solution is a dedicated Print/PDF summary view (`window.print()` with `@media print` CSS), flagged for confirmation. |

---

## 3. Duplicate Functionality Risks & How Phase 6 Avoids Them

1. **Mastery Formula Risk:** Never create a second mastery calculation! Reuse `analyticsService.computeSingleTopicMastery` / `computeTopicMasteryForStudent` (`v2.0`) everywhere and batch-load `attempts`, `activities`, and `masteryRecords` once in `getTeacherDashboard`.
2. **Duplicate Dashboards / Routes Risk:** Do not create `StudentDashboardV2.jsx` or duplicate routes. Extend `analyticsService.js`, `analyticsRoutes.js`, `StudentDashboard.jsx`, `TeacherDashboard.jsx`, and `QuizWorkspace.jsx` in-place; add only `GET /api/analytics/student/overview` (genuinely missing cross-course student rollup) and additive query params/fields on existing endpoints.
3. **Unnecessary Collections / Indexes Risk:** Reuse all **17 physical collections** and **31 non-TTL indexes** (indexes `#23`, `#24`, `#25`, `#26`, `#27` already support `(courseId, studentId, submittedAt)` & `(courseId, type, createdAt)`). Zero new collections or TTL indexes required.

---

## 4. Proposed Additions & Architecture Design

### 4.1 Backend Extensions (Layer 3 & Layer 4)
- **Repositories (`analyticsAndGovernanceRepositories.js`, `quizAndAssessmentRepositories.js`, `localRepositories.js`):**
  - Add optional `{ topicId, studentId, fromDate, toDate }` date-range filters on `QuizAttemptRepository.listByCourse` / `listByStudentAndCourse` and `ActivityRepository.listByCourse` / `listByStudentAndCourse`, always enforcing mandatory `courseId` scoping (`ADR-003`).
- **`analyticsService.js`:**
  - `getStudentOverview(user, repos)`: cross-course summary (`totalCoursesEnrolled`, per-course mastery progress, total attempts, avg quiz score, study consistency active days & streak) using strictly real records for `user.id`.
  - Extend `getStudentDashboard(courseId, user, repos, filters)`:
    - Accepts `{ topicId, fromDate, toDate }` cleanly; returns additive `totalCoursesEnrolled`, `topicsInProgressCount`, `topicsNotStartedCount`, `studyConsistency` (`activeDays7d`, `activeDays30d`, `currentStreakDays`, `lastStudiedAt`), `quizAnalytics` (`totalCorrect`, `totalAnswered`, `overallAccuracy`, `difficultyBreakdown`, `recentAttempts` with safe summary), `activityAnalytics` (`dailySeries14d`, `weeklySeries4w`, `materialCoverage`), and enriches `topicMastery[]` with `averageAccuracy`, `bestScore`, `performanceTrendDirection` — while keeping `masteryScore` / `classification` / `factorBreakdown` 100% consistent with Phase 5!
  - Refactor `getTeacherDashboard(courseId, user, repos, filters)`:
    - Eliminates N+1 queries by loading `enrolments`, `courses` topic map, course `attempts`, course `activities`, course `materials`, and `users` once cleanly!
    - Accepts `{ topicId, fromDate, toDate, studentId }` (validating `studentId` belongs to `enrolments` or returning `404`/`ValidationError`!).
    - Adds `activeStudentsCount`, `lowMasteryStudentsCount`, `quizParticipationPercent`, `classMasteryAverage`, `classTrendSeries[]`, `materialEffectiveness[]`, `studentPerformanceTable[]` (for all enrolled students), and `difficultyGaps[]` (separating `measuredFacts` from `inferredInsight` + `sampleConfidence`).
  - Extend `buildTeacherCsvExport(dashboard, { section = "topics" })` to preserve 7-column `topics` CSV default (plus optional filter metadata header or `?section=students` CSV export) with formula escaping.

### 4.2 API Contract Changes (Additive Only)
- `GET /api/analytics/student/overview` *(New — authenticated `Student` self-only)*
- `GET /api/analytics/course/:courseId/student-dashboard?topicId=&fromDate=&toDate=` *(Extended cleanly; rejects foreign `?studentId` with `403`)*
- `GET /api/analytics/course/:courseId/teacher-dashboard?topicId=&fromDate=&toDate=&studentId=` *(Extended cleanly; `Teacher`/`Admin` course ownership enforced)*
- `GET /api/analytics/course/:courseId/teacher-export?topicId=&fromDate=&toDate=&section=topics|students` *(Extended cleanly)*

### 4.3 Frontend Extensions (Layer 1 — Pure SVG Charts, 0 Extra Packages)
- New reusable visualization module `client/src/components/AnalyticsCharts.jsx` providing responsive accessible SVG `LineTrendChart`, `VerticalBarChart`, `DoughnutChart`, and `ActivitySeriesChart` (with inline SVG `<title>` / hover tooltips, empty states, navy/blue/green/amber/red theme vars).
- Extend `StudentDashboard.jsx`: cross-course KPI summary, study consistency card, charts (Completion Doughnut, Topic Mastery Bar, Performance Trend Line, 14-Day Activity Chart), Quiz Difficulty & Accuracy breakdown, date/topic filter bar.
- Extend `QuizWorkspace.jsx`: clickable `Inspect Answers` modal/drawer on `Recent Quiz History` rows (respecting `legacy_incomplete` snapshots safely & existing permission rules).
- Extend `TeacherDashboard.jsx`: filter bar (`topicId`, `fromDate`, `toDate`, `studentId`), Class Analytics Charts (Distribution, Topic Class Mastery vs Score, Class Weekly Trend), Material Engagement Effectiveness & Learning Gap Insights panel (`low_sample` warnings), full Enrolled Student Performance table, CSV Export (`Topics CSV` / `Students CSV`), and printable PDF Report button (`@media print` structured academic summary — no unapproved PDF package).

---

## 5. Security, Governance & Testing Requirements

- **Security:**
  - Every new/updated route uses `authMiddleware.authenticate` + `assertCourseAccess`.
  - Students calling `student/overview` or `student-dashboard` are hard-bound to `req.user.id` (`403` if passing foreign `studentId`).
  - Teachers only view enrolled students inside courses they own (`requireTeacherOwnership: true`); passing an unenrolled `studentId` returns `404`/`400` without leaking platform users.
  - Cross-course isolation enforced at Layer 4 (`requireCourseId`).
- **Unresolved Governance Decisions Flagged (Do Not Silently Invent Policy):**
  - **Low-Sample Class Alert Threshold (`SG-12`):** Label insights with `< 3` attempts or `< 2` students explicitly as `"low_sample"` rather than emitting authoritative struggling flags (`PROPOSED`, awaiting team approval).
  - **PDF Export Mechanism (`SG-13`):** Implement print-ready `@media print` academic report (`window.print()`) cleanly instead of installing an external server PDF library unless approved.
  - **Admin Scope (`SG-06`) & Retention TTL (`SG-16`):** Preserved unchanged (`LIVE_TTL_INDEX_COUNT=0`).
- **Testing Scope (Stage 6/7):**
  - New `server/test/phase6-analytics.test.js` covering: multi-course student overview, topic accuracy/trend, study consistency without fabricated time, quiz difficulty/accuracy breakdowns, 14-day/weekly activity aggregations, N+1-free teacher dashboard + gap sample-confidence guards, date-range/topic/student filtering, CSV export (`topics` & `students` with formula escaping), empty datasets, pagination/invalid dates (`400`), student cross-access (`403`), and cross-course teacher isolation (`403`) on both `LocalStore` and live MongoDB.
  - Regression: run full `server/test/*.test.js`, `ai-assistant-tests` (`80/80`), `vite build`, `LAB4_DIFF_LINES=0`, `CLIENT_SECRET_MATCHES=0`.
