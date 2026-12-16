# Phase 5 Test Strategy — Adaptive Learning & Personalization

- **Project:** AI-Assisted Personalized Learning System
- **Branch:** `abhi` (`d726cef3cb6957a223a90d4d6d91a676e9bd3294`)
- **Date:** 2026-12-16
- **Baseline Guarantee:** All existing suites (`lab4.test.js`, `phase2-security.test.js`, `phase3-*`, `phase4-gemini-rag.test.js`, `ai-assistant.test.js` 80 cases) must continue passing without relaxing assertions or breaking Lab 4 contracts.

---

## 1. Unit Testing Matrix (Layer 3 Pure Domain Logic)

1. **Activity Tracking (`FR-17` — Stage 1):**
   - Repeated `MATERIAL_READ` on identical `(studentId, courseId, topicId, materialId)` within `30-minute` cooldown does not duplicate records; after cooldown window expires, creates new record.
   - AI follow-ups log `AI_FOLLOW_UP` / `interactionKind: "FOLLOW_UP"` and do **not** inflate initial `AI_DOUBT` penalty counters.
   - Invalid `topicId` or `materialId` from another course throws `ValidationError` / `NotFoundError`.
2. **Mastery Calculation (`FR-18` — Stage 2):**
   - Cold-start (`0` attempts, `0` reads, `0` doubts) -> `{ masteryScore: 0, classification: "not_started", completed: false }`.
   - Zero attempts with material read only -> classified cleanly without false completion (`completed: false`).
   - Time-decay weighting: recent low attempt outweighs older high score; recent improvement yields positive trend bonus (`<= +8`); older doubts outside the decay window stop penalizing indefinitely.
   - Classification boundaries (`0, 49, 50, 74, 75, 100`) verified against approved `SG-10` thresholds.
3. **Adaptive Difficulty (`FR-16` — Stage 3):**
   - Cold start -> `"easy"`.
   - Rolling 2-attempt transitions: `[40%, 45%] -> "easy"`, `[60%, 75%] -> "medium"`, `[85%, 90%] -> "hard"`, volatile `[90%, 40%]` smoothed correctly by weighted rolling score.
   - Repeat avoidance: excludes question IDs answered correctly within last `2` attempts until pool exhaustion; sets `fallbackApplied: true` cleanly if requested difficulty bank lacks approved items.
4. **Recommendation Engine & Deep Links (`FR-19`, `FR-20` — Stages 4 & 5):**
   - Prerequisite DAG: Topic B depends on weak Topic A -> returns `[Topic A (unmet prerequisite first), Topic B (downstream target preserved)]`.
   - Circular prerequisite graph (`A -> B -> A`) rejected (`ValidationError`) on course/topic save.
   - Hidden (`active: false`) or `FAILED` materials are never attached as `materialLink`.
5. **Revision Reminders (`FR-20` — Stage 6):**
   - Same `(studentId, courseId, topicId, windowKey)` produces single reminder via deterministic `dedupKey`; concurrent retries do not throw `500` and do not create duplicates.
   - Worker calls Layer 3 services exclusively and never calls repository mutation methods directly.

---

## 2. HTTP Integration & Persistence Parity Testing

- Run every new API endpoint against **both** `PERSISTENCE_DRIVER=local` and `PERSISTENCE_DRIVER=mongo` (`127.0.0.1:27018`, replica set `rs0`), cleaning up synthetic test documents in `after` hooks without deleting pre-existing user records.
- Verify transactional `submitQuizAttemptTx` updates `quiz_attempts`, `activities`, `mastery_records` (`factorBreakdown`), and emits an idempotent `REVISION_REMINDER` when triggered without creating duplicate notifications on `409 ConflictError` retries.

---

## 3. Security, Privacy & Isolation Tests

- **Cross-Student Isolation:** Student A (`u-student-1`) calling `/api/analytics/course/:id/activities`, `/recommendations`, `/student-dashboard`, or `PATCH /notifications/:studentBNotif/read` receives strictly own records or `403`/`404` — never Student B's learning records.
- **Cross-Course Isolation:** Enrolled Student in Course A requesting Course B recommendations/activities/quizzes gets `403`.
- **Teacher Isolation:** Teacher B accessing Course A analytics or dashboards gets `403`.
- **No Gemini PII Transmission:** Static spy test asserting `geminiProvider.generateJson` receives **0** personal student identifiers, emails, or attempt grades during Phase 5 mastery/recommendation/adaptive runs.

---

## 4. Recommended Browser E2E Suite (`Stage 8`)

- Install `@playwright/test` (`chromium` project) targeting `vite preview` + local backend in deterministic AI mode (`NODE_ENV=test` / `PERSISTENCE_DRIVER=local`).
- Core smoke journey:
  1. Student sign-in -> open Course -> open recommended material -> `"Mark Studied"`.
  2. Ask in-scope AI course question + click `"Explain Simpler"` -> verify citations & non-inflated mastery.
  3. Launch recommended `"Practice Quiz"` -> verify adaptive difficulty badge -> submit answers -> verify updated mastery breakdown & revision reminder in top bell.
  4. Teacher sign-in -> inspect class analytics -> review/approve generated MCQ.
