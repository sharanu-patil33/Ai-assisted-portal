# Phase 5 Requirements Analysis — Adaptive Learning & Personalization (`FR-16` to `FR-20`)

- **Project:** AI-Assisted Personalized Learning System for Engineering Courses
- **Baseline:** Branch `abhi` (`d726cef3cb6957a223a90d4d6d91a676e9bd3294`), Phase 4 verified
- **Scope:** Detailed inspection and requirement decomposition for **FR-16** through **FR-20**.
- **Status Note:** All newly proposed thresholds, formula weights, and reminder schedules are explicitly marked **`PROPOSED — Pending Team Approval`** and do not alter approved baseline business policies silently.

---

## Summary Matrix (`FR-16` to `FR-20`)

| Requirement | Existing Implementation | Key Gaps / Bugs Observed | Proposed Phase 5 Scope |
|---|---|---|---|
| **FR-16: Adaptive Quiz Difficulty** | `analyticsService.determineAdaptiveDifficulty` (`113-140`); `quizService.buildAdaptiveQuizForStudent` (`309-339`); manual/missed filters | Single latest-attempt jump (`>=80` / `>=55`); no rolling window (`SG-09`); no question shuffle or recent-correct repeat avoidance (`SG-08`); silent pool fallback hides delivered difficulty mismatch | Rolling 2-attempt adaptive rule (`PROPOSED`), transparent fallback metadata, repeat-avoidance window (`N = 2` attempts), and dedicated unit/HTTP tests |
| **FR-17: Learning Activity Tracking** | `Activity` model (`MATERIAL_READ`, `AI_DOUBT`, `QUIZ_ATTEMPT`); routes for material read, ask, and quiz submit | Unbounded duplicate `MATERIAL_READ` spam; `materialId` missing on read logs; AI follow-ups (`handleFollowUpRequest`) not cleanly separated from initial doubts; no activity feed endpoint (`GET /activities`) | Debounced `MATERIAL_READ` (`materialId`-aware), bounded `FOLLOW_UP` activity tracking without double doubt penalty, enriched `QUIZ_ATTEMPT` metadata, student activity history API |
| **FR-18: Topic Mastery Calculation** | `analyticsService.computeTopicMasteryForStudent` (`v1.0`); `MasteryRecord` Mongo schema; upsert inside `submitQuizAttemptTx` only | Linear index weights ignore time elapsed (`recency`); zero-attempt read = `not_started (35)` while zero-attempt doubt = `weak`; `mastery_records` never updated on `MATERIAL_READ`, `AI_DOUBT`, or `LocalStore`; zero factor breakdown for UI explainability | **PROPOSED** `v2.0` time-decayed multi-signal mastery formula with stored component breakdown (`accuracyComponent`, `recencyComponent`, `trendComponent`, `engagementComponent`, `doubtPenalty`) + event-driven `MasteryRecord` sync across both drivers |
| **FR-19: Personalized Study Recommendations** | `recommendationService.generateRecommendations`; `Recommendation` schema & `replaceForStudentAndCourse` | **Bug (`lines 22-30, 88-96`):** Swaps `targetTopic = prereq` and deduplicates, **dropping the downstream weak topic**; reads only 1 prerequisite (`prerequisiteTopicIds[0]`); missing multi-prereq DAG check; static one-liner rationale only | Multi-prerequisite topological ordering (**unmet prerequisite first, downstream target preserved**), explainable evidence payload (`evidenceSummary`), multi-signal rationale, optional dismiss/acknowledge state |
| **FR-20: Recommendation Links & Reminders** | `Layout.jsx` notification bell; `Notification` schema (`dedupKey` sparse unique index `#30`); `StudentDashboard.jsx` coarse tab links | `notificationService.createNotification` has **zero production callers** (`0` generated reminders/alerts); `Open <file>` doesn't focus exact `materialId`; `Practice Quiz` doesn't pre-fill difficulty or AI-tutor link; no scheduled or quiz-triggered reminder worker | Deep-linked materials (`#material-<id>`) + direct `"Ask AI Tutor"` & `"Practice <difficulty> Quiz"` actions; quiz-triggered & scheduled cooldown-deduplicated `REVISION_REMINDER` worker using `dedupKey` |

---

## Detailed Analysis by Functional Requirement

### A. `FR-16` — Adaptive Quiz Difficulty

1. **Existing Implementation Inspected:**
   - [analyticsService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsService.js#L113-L140):
     - Cold start (`attempts.length === 0`): `"easy"`.
     - Single latest attempt on `topicId`: `>= 80% -> "hard"`, `>= 55% -> "medium"`, `< 55% -> "easy"`.
   - [quizService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/quizzes/quizService.js#L260-L339):
     - Fetches `APPROVED` questions (`topicId`, course-scoped), filters `retryMissedOnly` if requested, filters `q.difficulty === difficulty` if matches > 0 (otherwise silently returns any available difficulty), slices first `count`.
2. **Identified Missing Functionality & Spec Alignment (`SG-08`, `SG-09`):**
   - **Rolling Performance vs Single Attempt (`PROPOSED` `SG-09` Option B):** Single-attempt scores cause sharp oscillation. Proposed rule: take weighted rolling score of up to the last `2` topic attempts (latest weighted `0.65`, prior `0.35`, or mean if `1` attempt):
     - `>= 80%` -> **`hard`** (or step up 1 level from previous quiz difficulty if configured).
     - `50% - 79%` -> **`medium`**.
     - `< 50%` -> **`easy`**.
     - Cold start (`0` attempts) -> **`easy`**.
   - **Repeat Avoidance & Pool Selection (`PROPOSED` `SG-08`):** Exclude questions answered correctly in the student's last `2` attempts for that topic (unless `retryMissedOnly` or pool exhausted), shuffle candidate pool deterministically/randomly before slicing `count`, and report `{ requestedDifficulty, deliveredDifficulties, fallbackApplied }` cleanly so UI never misleads students.

---

### B. `FR-17` — Learning Activity Tracking

1. **Existing Implementation Inspected:**
   - [analyticsAndGovernanceModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/analyticsAndGovernanceModels.js#L11-L62): `Activity` stores `{ studentId, courseId, topicId, type ("MATERIAL_READ" | "AI_DOUBT" | "QUIZ_ATTEMPT"), scorePercent, question, createdAt }`.
   - Emitters: [materialService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/materials/materialService.js#L284-L297), [assistantWorkflowService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/ai-assistant/assistantWorkflowService.js), [assessmentService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/assessment/assessmentService.js#L100-L110).
2. **Missing Functionality:**
   - **Material-level granularity & deduplication:** Add optional `materialId`, `attemptId`, `difficulty`, `correctCount`, `totalQuestions`, and `interactionKind` (`"INITIAL_DOUBT"` vs `"FOLLOW_UP"`) to `Activity`. Deduplicate repeated `MATERIAL_READ` events per `{ studentId, courseId, topicId, materialId }` within a configurable cooldown window (e.g., `30 minutes` **`PROPOSED`**) so repeated button clicks do not distort engagement metrics.
   - **Avoid Over-Penalizing Follow-Ups:** Asking `"Explain Simpler"` or `"Another Example"` on an active doubt turn should log `AI_FOLLOW_UP` (or `interactionKind: "FOLLOW_UP"`) for engagement analytics without multiplying the repeated-doubt penalty against mastery.
   - **Activity Timeline API:** Expose student-only `GET /api/analytics/course/:courseId/activities` supporting `{ topicId, type, limit, offset }`.

---

### C. `FR-18` — Topic Mastery Calculation

1. **Existing Implementation Inspected:**
   - Currently computes `v1.0` in [analyticsService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/analytics/analyticsService.js#L31-L110) using index-based weights (`idx + 1`), linear trend delta (`±8`), and uncapped time-window doubt subtraction (`min(18, max(0, (doubts - 1) * 5))`), and persists `mastery_records` ONLY during MongoDB `submitQuizAttemptTx`.
2. **Proposed Formula (`v2.0` — `PROPOSED — Requires Faculty / Stakeholder Approval` per `SG-10`):**
   - For a student and topic with attempts $a_1 \dots a_n$:
     - **Recency-Decayed Quiz Accuracy ($A \in [0, 100]$):** Exponential time decay $w_i = \exp(-\ln(2) \cdot \Delta\text{days}_i / H)$ where proposed half-life $H = 14\text{ days}$ (`PROPOSED`). $A = \frac{\sum s_i w_i}{\sum w_i}$.
     - **Trend Adjustment ($T \in [-8, +8]$):** $T = \text{clamp}(-8, +8, (s_n - \bar{s}_{n-1}) \times 0.25)$ where $n \ge 2$ (`0` otherwise).
     - **Material Engagement Bonus ($M \in [0, 10]$ when attempts = 0; `[0, 5]` with attempts):** Derived from distinct topics/materials studied (`MATERIAL_READ`).
     - **Repeated-Doubt Penalty ($D \in [0, 15]$):** Applies only to **initial** `AI_DOUBT` events within recent `14` days (`max(0, (recentDoubts - 1) * 4)` capped at `15`, excluding blocked injection attempts & harmless follow-ups).
     - **Score:**
       - If $n = 0$ and $\text{reads} = 0$ and $\text{doubts} = 0$: `masteryScore = 0`, `classification = "not_started"`, `completed = false`.
       - If $n = 0$ and ($\text{reads} > 0$ or $\text{doubts} > 0$): `masteryScore = clamp(0, 45, distinctMaterialReads * 20 - min(15, doubts * 5))` -> `classification = "weak"` (`attemptsCount === 0` no longer stalls in `"not_started"` with `score = 35` or false completion).
       - If $n \ge 1$: `masteryScore = round(clamp(0, 100, 0.90 * A + 0.10 * (attempts > 0 ? M * 10 : 0) + T - D))` (reconciled transparently against `SG-10` Option B weights when approved).
     - **Thresholds (`PROPOSED`):** `strong >= 75`, `moderate 50..74`, `weak < 50`, `completed = (masteryScore >= 60 && attemptsCount >= 1)`.
   - Persist `mastery_records` consistently across both MongoDB and `LocalStore` after `QUIZ_ATTEMPT`, `MATERIAL_READ`, and `AI_DOUBT` events, storing `factorBreakdown` and `formulaVersion`.

---

### D. `FR-19` — Personalized Study Recommendations

1. **Existing Implementation Inspected:**
   - [recommendationService.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/modules/recommendations/recommendationService.js): loops non-strong topics, overwrites `targetTopic` with unmet `prerequisiteTopicId`, deduplicates by `topicId`, persists via `replaceForStudentAndCourse`.
2. **Identified Defects & Missing Features:**
   - **Defect — Target Topic Dropped:** If Topic B requires weak Topic A, swapping `targetTopic = prereq` removes Topic B from `ranked` (`recommendationService.js:22-30, 88-95`).
   - **Multi-Prerequisite Support (`SG-11`):** Evaluate full array `prerequisiteTopicIds[]` per topic (supporting topological priority + cycle validation on topic creation in `courseService.js`).
   - **Explainable Evidence Payload:** Attach `{ attemptsCount, latestScore, doubtCount, unmetPrerequisites, blockedByTopicTitles }` so every recommendation explains *why* it was triggered (e.g., *"Last 2 quiz scores averaged 42% + 3 doubts logged; complete prerequisite Encapsulation first"*).
   - **Student-Only Scoping Guard:** Ensure recommendations generate only for enrolled `Student` actors (or explicit teacher-scoped review of an enrolled student if authorized in future, never mixing a teacher's own non-student `user.id`).

---

### E. `FR-20` — Recommendation Links & Revision Reminders

1. **Existing Implementation Inspected:**
   - Schema & index `idx_notifications_dedupKey_unique` already deployed in `analyticsAndGovernanceModels.js:256-263`, **unused**.
   - Frontend [StudentDashboard.jsx](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/client/src/dashboards/StudentDashboard.jsx#L238-L256) links broadly to `materials` tab or `quizzes` tab (`topicId` only).
2. **Missing Functionality:**
   - **Deep Links:**
     - Material link passes `{ tab: "materials", materialId, topicId }` -> `CourseMaterialsPanel` auto-highlights the recommended file and pre-selects it for quick `"Mark Studied"`.
     - Quiz link passes `{ tab: "quizzes", topicId, difficulty: rec.recommendedDifficulty, retryMissedOnly: rec.classification === "weak" }`.
     - AI Tutor link passes `{ tab: "assistant", suggestedPrompt: "Explain key concepts of <topicTitle>" }` -> pre-populates optional starter prompt in `CourseChatbot` (never auto-sends).
   - **Event-Driven & Scheduled Revision Reminders:**
     - Trigger idempotent `REVISION_REMINDER` notifications in Layer 3 after weak quiz outcomes (`score < 60%`) or stale mastery (`> 7 days` unpracticed weak topic via worker sweep **`PROPOSED`**), keyed by `dedupKey = REMINDER:<studentId>:<courseId>:<topicId>:<YYYY-MM-DD>` (or `W<week>` cooldown) so neither repeated retries nor concurrent workers generate duplicates.
     - Preserve manual approval boundary for `CLASS_ALERT` (`ALERT_MIN_ATTEMPTS` **`SG-12 UNRESOLVED`**).
