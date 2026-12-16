# Phase 5 Implementation Roadmap — Adaptive Learning & Personalization

- **Project:** AI-Assisted Personalized Learning System
- **Branch:** `abhi` (`d726cef3cb6957a223a90d4d6d91a676e9bd3294`)
- **Date:** 2026-12-16
- **Architecture Rule:** Strict 5-layer downward dependency (`Layer 1 -> Layer 2 -> Layer 3 -> Layer 4 -> Layer 5`); Workers call **Layer 3 only**. Lab 4's 5 functions stay **100% untouched**.
- **Development Approach (NON-NEGOTIABLE — Modify + Extend, Never Rebuild):**
  1. Reuse and extend existing files, functions, services, routes, schemas, repositories, and React components in-place.
  2. Fix defects in existing functions directly (e.g., `recommendationService.generateRecommendations`, `analyticsService.computeTopicMasteryForStudent`, `analyticsService.determineAdaptiveDifficulty`, `quizService.buildQuizForStudent`, `notificationService.createNotification`).
  3. **Zero parallel `V2` services, duplicate endpoints, duplicate collections, or duplicate UI panels.** Write new files/functions only for genuinely missing capabilities (such as dedicated tests or an optional background sweep helper).
  4. Maintain full backward compatibility for existing API response fields and persisted records.

---

## Architecture & Data-Flow Dependency Diagram

```mermaid
flowchart TD
    QSubmit["Quiz Attempt Submitted (Layer 2 -> assessmentService)"] --> ActivityEmit["Stage 1: Learning Activity Tracking (activities + quiz_attempts)"]
    MatRead["Material Studied (materialService)"] --> ActivityEmit
    AIDoubt["AI Question / Follow-Up (assistantWorkflowService)"] --> ActivityEmit

    ActivityEmit --> MasteryEngine["Stage 2: Topic Mastery Service (analyticsService -> mastery_records)"]
    MasteryEngine --> AdaptiveDiff["Stage 3: Adaptive Quiz Difficulty Engine (determineAdaptiveDifficulty + buildAdaptiveQuizForStudent)"]
    MasteryEngine --> RecEngine["Stage 4: Prerequisite-Aware Recommendation Engine (recommendationService -> recommendations)"]
    MasteryEngine --> ReminderHook["Stage 6: Idempotent Revision Reminder Service (notificationService -> notifications + dedupKey)"]
    RecEngine --> ActionLinks["Stage 5: Material, Topic, AI Tutor & Practice Quiz Deep Links"]

    Worker["Periodic / Event Reminder Worker (server/src/workers/ -> Layer 3 ONLY)"] --> ReminderHook
    StudentUI["Stage 7: StudentDashboard, QuizWorkspace, CourseMaterialsPanel, Layout Bell"] --> AdaptiveDiff
    StudentUI --> RecEngine
    StudentUI --> ReminderHook
```

---

## Eight-Stage Implementation Plan

### Stage 1: Learning Activity Tracking (`FR-17`)
1. **Objective:** Capture clean, deduplicated, metadata-rich student learning signals across materials, AI doubts/follow-ups, and quizzes.
2. **Features to Implement:**
   - Optional `materialId`, `attemptId`, `interactionKind` (`"INITIAL_DOUBT"` vs `"FOLLOW_UP"`), `correctCount`, `totalQuestions` on `Activity`.
   - `30-minute` cooldown deduplication (`PROPOSED`) on `MATERIAL_READ` per `(studentId, courseId, topicId, materialId)`.
   - Distinguish `AI_FOLLOW_UP` (non-penalizing refinement) vs `AI_DOUBT` (`INITIAL_DOUBT`).
   - Student-scoped `GET /api/analytics/course/:courseId/activities` endpoint.
3. **Existing Files to Modify:** `server/src/config/repositories/mongo/models/analyticsAndGovernanceModels.js`, `analyticsAndGovernanceRepositories.js`, `localRepositories.js`, `materialService.js`, `materialRoutes.js`, `assistantWorkflowService.js`, `assessmentService.js`, `analyticsService.js`, `analyticsRoutes.js`.
4. **New Files Required:** None (or `server/test/phase5-stage1-activity.test.js` for tests).
5. **Database Changes:** Backward-compatible optional fields on `activities` + enum expansion (`"AI_FOLLOW_UP"`) + optional index refinement if needed (no TTL change).
6. **API Endpoints:** `POST /api/materials/course/:courseId/read` (accept optional `materialId`), `GET /api/analytics/course/:courseId/activities`.
7. **Frontend Changes:** Pass `materialId` from `CourseMaterialsPanel.jsx`.
8. **Unit Tests:** Cooldown dedup logic, follow-up vs doubt classification, cross-student isolation.
9. **Integration Tests:** Real HTTP activity creation & scoped retrieval on both `LocalStore` and MongoDB.
10. **Acceptance Criteria:** Duplicate rapid "Mark Studied" clicks do not inflate count; cross-student activity reads return `403` / only caller's own records.
11. **Dependencies:** Phase 4 complete; pending team confirmation of cooldown window (`SG-10`/`FR-17`).

---

### Stage 2: Topic Mastery Calculation (`FR-18`)
1. **Objective:** Replace unsmoothed index-weighted heuristics with configurable, explainable, persisted mastery computation (`v2.0`).
2. **Features to Implement:**
   - Implement proposed configurable mastery formula (`formulaVersion: "v2.0"`) with time-decay half-life, trend bonus, material engagement, and recent-window doubt penalty (`PROPOSED` pending sign-off).
   - Store `factorBreakdown` inside `mastery_records`.
   - Persist `mastery_records` consistently across `QUIZ_ATTEMPT`, `MATERIAL_READ`, and `AI_DOUBT` updates (for both MongoDB and `LocalStore`).
3. **Existing Files to Modify:** `analyticsService.js`, `analyticsAndGovernanceModels.js`, `analyticsAndGovernanceRepositories.js`, `localRepositories.js`, `assessmentService.js`, `materialService.js`, `assistantWorkflowService.js`.
4. **New Files Required:** `server/test/phase5-stage2-mastery.test.js`.
5. **Database Changes:** Additive optional `factorBreakdown` object and `lastActivityAt` field on `mastery_records` schema.
6. **API Endpoints:** Enrich `GET /api/analytics/course/:courseId/student-dashboard` `topicMastery[]` items with `factorBreakdown` and `lastActivityAt`.
7. **Frontend Changes:** Tooltips / expandable breakdown on `StudentDashboard.jsx` topic mastery cards (Stage 7).
8. **Unit Tests:** Cold-start, decay weighting, improvement/decline trends, repeated doubts, non-penalizing follow-ups, classification cutoffs.
9. **Integration Tests:** Parity of `mastery_records` across MongoDB and `LocalStore` after reads, doubts, and quizzes.
10. **Acceptance Criteria:** Recomputing mastery from stored activities & attempts is 100% deterministic and reproducible; `mastery_records` stays synchronized on `ai_personalized_learning`.
11. **Dependencies:** Stage 1 (`FR-17` clean signals) + faculty approval of `SG-10` thresholds/weights.

---

### Stage 3: Adaptive Quiz Difficulty (`FR-16`)
1. **Objective:** Smooth adaptive difficulty selection using multi-attempt history, avoid recently answered questions, and surface difficulty metadata cleanly.
2. **Features to Implement:**
   - Configurable `SG-09` Option B rolling 2-attempt adaptive calculator (`>=80% hard`, `50-79% medium`, `<50% easy`, cold start `easy` — **`PROPOSED`**).
   - Shuffle eligible `APPROVED` questions and exclude questions answered correctly within last `2` topic attempts (`SG-08`), falling back safely only when exhausted.
   - Return `{ requestedDifficulty, deliveredDifficulties, fallbackApplied, adaptiveReason }` from `buildAdaptiveQuizForStudent`.
3. **Existing Files to Modify:** `analyticsService.js`, `quizService.js`, `quizRoutes.js`.
4. **New Files Required:** `server/test/phase5-stage3-adaptive-quiz.test.js`.
5. **Database Changes:** None (uses existing `quiz_attempts` & `questions` indexes).
6. **API Endpoints:** Update response contract (backward-compatible fields) on `POST /api/quizzes/course/:courseId/build`.
7. **Frontend Changes:** Display transparent difficulty & fallback badge in `QuizWorkspace.jsx` (Stage 7).
8. **Unit Tests:** Cold start, step-up (`easy -> medium -> hard`), step-down, fallback when `hard` bank empty, recent-correct repeat avoidance.
9. **Integration Tests:** Multi-attempt HTTP progression (`POST /build` + `POST /submit`) across both drivers.
10. **Acceptance Criteria:** Student consecutive quizzes avoid repeated passing questions while alternatives exist; cross-topic & cross-course scores never bleed.
11. **Dependencies:** Stage 2 mastery/attempt telemetry + `SG-08`/`SG-09` threshold sign-off.

---

### Stage 4: Personalized Recommendation Engine (`FR-19`)
1. **Objective:** Fix prerequisite deduplication bug, support DAG multi-prerequisites cleanly, and attach explainable evidence per recommendation.
2. **Features to Implement:**
   - Evaluate full `prerequisiteTopicIds[]` DAG (enforce cycle rejection on course/topic save in `courseService.js`).
   - Emit unmet prerequisites **first**, followed by the downstream weak/moderate topic (**never drop downstream topic**).
   - Attach structured `evidenceSummary` (`latestScore`, `doubtCount`, `unmetPrerequisites`, `weakDaysAgo`).
   - Require enrolled `Student` context (`403`/empty guard if non-student requests personal recommendations without target student).
3. **Existing Files to Modify:** `recommendationService.js`, `recommendationRoutes.js`, `courseService.js`, `analyticsAndGovernanceModels.js`, `analyticsAndGovernanceRepositories.js`, `localRepositories.js`.
4. **New Files Required:** `server/test/phase5-stage4-recommendations.test.js`.
5. **Database Changes:** Additive optional `prerequisiteTopicIds: [String]` in `courses.units[].topics[]` (schema alignment) and `evidenceSummary` / `unmetPrerequisiteIds` / `actionLinks` on `recommendations`.
6. **API Endpoints:** Enhance `GET /api/recommendations/course/:courseId`; optional `POST /api/recommendations/course/:courseId/:topicId/acknowledge` (or dismiss cooldown).
7. **Frontend Changes:** Wire prerequisite creation UI & recommendation rationale display (Stage 7).
8. **Unit Tests:** Multi-prereq topological ranking, cycle rejection on topic update, non-dropping deduplication, Student isolation.
9. **Integration Tests:** HTTP `GET /recommendations/course/:courseId` end-to-end with prerequisite DAG on MongoDB.
10. **Acceptance Criteria:** Weak Topic B depending on weak Topic A returns `[Topic A, Topic B]` with explicit rationale linking actual attempts/doubts.
11. **Dependencies:** Stage 2 (`computeTopicMasteryForStudent`) + Stage 3 (`determineAdaptiveDifficulty`) + `SG-11` approval.

---

### Stage 5: Material, Topic, AI Tutor & Practice Quiz Linking (`FR-20`)
1. **Objective:** Upgrade recommendation action payloads from coarse tab links to targeted deep-links with verified metadata.
2. **Features to Implement:**
   - Resolve best active `INDEXED` material for the topic (`materialId`, `fileName`, `version`, `recommendedPageHint` from recent weak answers/chunks).
   - Attach `{ materialLink, practiceQuizLink: { courseId, topicId, difficulty, retryMissedOnly }, aiTutorLink: { courseId, topicId, suggestedPrompt } }` cleanly per recommendation.
3. **Existing Files to Modify:** `recommendationService.js`.
4. **New Files Required:** Covered in Stage 4/5 test suite (`phase5-stage4-recommendations.test.js`).
5. **Database Changes:** Additive optional fields inside `recommendations`.
6. **API Endpoints:** Returned in `GET /api/recommendations/course/:courseId`.
7. **Frontend Changes:** Deep-link navigation state passed via `CourseWorkspacePage.jsx` -> `CourseMaterialsPanel.jsx`, `QuizWorkspace.jsx`, and `CourseChatbot.jsx` (Stage 7).
8. **Unit & Integration Tests:** Verify inactive/hidden (`active: false`) or `FAILED` materials are never linked in recommendations.
9. **Acceptance Criteria:** Every recommendation link points strictly to valid in-course `INDEXED` materials (`active: true`) or approved topic quizzes.
10. **Dependencies:** Stage 4.

---

### Stage 6: Revision Reminders & Deduplicated Alerts (`FR-20`, partial `FR-23`)
1. **Objective:** Wire dynamic `REVISION_REMINDER` generation safely using Layer 4 `dedupKey` uniqueness without spamming students.
2. **Features to Implement:**
   - Add `createIdempotentNotification` helper in `notificationService.js` computing deterministic `dedupKey` (`REVISION:<userId>:<courseId>:<topicId>:<windowKey>`) and swallowing duplicate `11000` / Conflict keys idempotently.
   - Hook Layer 3 quiz submission (`score < 60%`) to schedule/emit an idempotent revision reminder cleanly.
   - Add scheduled worker function `workers/reminderWorker.js` calling Layer 3 `recommendationService` + `notificationService` for overdue weak topics (`> 7 days` cooldown **`PROPOSED`**).
   - Preserve `CLASS_ALERT` minimum sample size guard (`ALERT_MIN_ATTEMPTS` pending `SG-12` approval).
3. **Existing Files to Modify:** `notificationService.js`, `notificationRoutes.js`, `assessmentService.js`, `analyticsAndGovernanceRepositories.js`, `localRepositories.js`, `app.js`.
4. **New Files Required:** `server/src/workers/reminderWorker.js`, `server/test/phase5-stage6-reminders.test.js`.
5. **Database Changes:** Uses existing `notifications` sparse unique index `idx_notifications_dedupKey_unique` (#30); add optional `deepLink` subdocument on `notifications`.
6. **API Endpoints:** Existing `GET /api/notifications`, `PATCH /api/notifications/:notificationId/read`; optional `PATCH /api/notifications/read-all`.
7. **Frontend Changes:** Clickable notification links inside `Layout.jsx` navigating directly to the recommended course/topic action (Stage 7).
8. **Unit Tests:** Same-day/window `dedupKey` idempotency, student isolation on `markRead`, cooldown boundary tests.
9. **Integration Tests:** Simulated worker retry & concurrent quiz submissions creating exactly 1 unread reminder in MongoDB.
10. **Acceptance Criteria:** Multiple retries/quizzes on the same weak topic within one cooldown window create at most 1 unread reminder; cross-user reads/marks remain `404`/`403`.
11. **Dependencies:** Stages 2, 4, 5 + `SG-12` cadence approval.

---

### Stage 7: Frontend Personalization Integration
1. **Objective:** Surface Stage 1–6 backend capabilities cleanly in the React UI while preserving zero Layer 1 business logic (`ADR-001`).
2. **Features to Implement:**
   - `StudentDashboard.jsx`: Display mastery formula factor breakdown tooltip, prerequisite path badges, deep-linked `"Study Material"` / `"Ask AI Tutor"` / `"Practice (<difficulty>) Quiz"` buttons, and recent activity timeline card.
   - `CourseWorkspacePage.jsx` + `CourseMaterialsPanel.jsx` + `CourseChatbot.jsx`: Highlight targeted `materialId` row on deep link; accept pre-filled suggested topic prompt in chatbot without auto-submitting.
   - `QuizWorkspace.jsx`: Show adaptive difficulty reason + fallback badge (`deliveredDifficulties`) cleanly.
   - `Layout.jsx`: Actionable click navigation on reminders + `"Mark all read"`.
3. **Existing Files to Modify:** `client/src/services/platformService.js`, `StudentDashboard.jsx`, `TeacherDashboard.jsx` (optional topic prerequisite badge), `CourseWorkspacePage.jsx`, `CourseMaterialsPanel.jsx`, `CourseChatbot.jsx`, `QuizWorkspace.jsx`, `Layout.jsx`.
4. **New Files Required:** None.
5. **Database / API Changes:** Consumes Stage 1–6 endpoints via `platformService.js` only.
6. **Tests & Acceptance Criteria:** `npm --prefix client run build` succeeds with zero warnings/secret leaks; UI verifies gracefully on empty/cold-start states and HTTP error states.
7. **Dependencies:** Stages 1–6.

---

### Stage 8: Comprehensive Testing, Security & Final Verification
1. **Objective:** End-to-end verification of Phase 5 functional accuracy, five-layer boundaries, course/student isolation, and browser E2E smoke coverage.
2. **Activities:**
   - Execute full server test suite (`phase5-stage*`, `phase4-gemini-rag`, `phase3-*`, `phase2-security`, `lab4`) + 80-case TDR suite.
   - Resolve `phase3-stage3-cutover.test.js` live-DB assumption cleanly as approved in Part 2.1.
   - Optional targeted `@playwright/test` E2E suite (if approved) covering Login -> Study -> AI Chat -> Adaptive Quiz -> Recommendations -> Notification read.
   - Verify `LAB4_DIFF_LINES=0`, `LIVE_TTL_INDEX_COUNT=0`, `CLIENT_SECRET_MATCHES=0`, and run Phase 5 Completion Report + `journal.md`.
3. **Dependencies:** Stages 1–7 complete.
