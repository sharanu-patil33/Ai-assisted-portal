# Phase 5 Database & API Design Specification

- **Project:** AI-Assisted Personalized Learning System
- **Branch:** `abhi` (`d726cef3cb6957a223a90d4d6d91a676e9bd3294`)
- **Date:** 2026-12-16
- **Database Constraint:** Reuses the existing **17 physical MongoDB collections** and **31 approved non-TTL indexes** (`LIVE_TTL_INDEX_COUNT=0`). No new collections or TTL indexes are introduced (`SG-16`/`ADR-017` remains unresolved).

---

## 1. Existing Collection Reuse & Minimal Additive Schema Extensions

| Collection | Existing Coverage Verified | Proposed Phase 5 Additive Fields (`Backward Compatible`) | Indexes Impacted |
|---|---|---|---|
| `courses` (`units[].topics[]`) | Embedded `topicId`, `prerequisiteTopicId`, `prerequisiteTopicIds` | Normalize `prerequisiteTopicIds: [String]` in course service/mappers alongside acyclic validation | Existing course indexes preserved |
| `activities` | `{ studentId, courseId, topicId, type, scorePercent, question, createdAt }` | Add enum value `"AI_FOLLOW_UP"`; optional `{ materialId, attemptId, difficulty, correctCount, totalQuestions, interactionKind }` | Existing `{ courseId, studentId, topicId, type }` (#25) supports dedup cooldown queries |
| `mastery_records` | Unique `(courseId, studentId, topicId)` (#27) with `{ masteryScore, classification, attemptsCount, doubtCount, materialReads, completed, formulaVersion, computedAt }` | Add optional `factorBreakdown` subdocument (`{ accuracyComponent, trendComponent, engagementComponent, doubtPenalty, weightedAccuracy, halfLifeDays }`) and `lastActivityAt` (`Date`) | None (existing unique index #27 sufficient) |
| `recommendations` | `{ courseId, studentId, topicId, severity, classification, masteryScore, recommendedDifficulty, prerequisiteWarning, message, materialId, generatedAt }` | Add optional `{ evidenceSummary, unmetPrerequisiteIds, aiTutorPrompt, retryMissedOnly, acknowledgedAt }` | None (existing `{ courseId, studentId, severity }` #28 sufficient) |
| `notifications` | `{ userId, courseId, topicId, type, title, message, read, dedupKey, createdAt }` + sparse unique `idx_notifications_dedupKey_unique` (#30) | Populate `dedupKey` deterministically (`REVISION:<userId>:<courseId>:<topicId>:<windowKey>`); add optional `actionTarget: { tab, materialId, topicId, difficulty }` | Existing #29 & #30 reused directly (no index changes required) |

---

## 2. Repository Interface & Synchronization Updates (`Layer 4`)

- **Maintain Parity Between `mongo` and `local` Drivers:**
  - `LocalStore` (`localRepositories.js`) must add `masteryRecords.upsert / listByStudentAndCourse / findByTopic` and handle `notifications.create` `dedupKey` uniqueness idempotently matching MongoDB repository behavior (`analyticsAndGovernanceRepositories.js`).
  - `ActivityRepository`: add `findRecentRead(studentId, courseId, topicId, materialId, sinceDate)` using existing index `#25` (`{ courseId, studentId, topicId, type }`).
  - `NotificationRepository`: add `createIdempotent(notification)` handling duplicate `dedupKey` (`11000`) cleanly as `{ created: false, notification: existing }` rather than throwing `500`, and `markAllRead(userId)` scoped strictly to authenticated `userId`.
  - `RecommendationRepository.replaceForStudentAndCourse`: wrap delete + insert inside MongoDB session/transaction when available so concurrent calls cannot observe an empty gap.
- **Course Isolation Invariant:** Every repository method on `activities`, `mastery_records`, `recommendations`, `quiz_attempts`, and `notifications` continues calling `requireCourseId(...)` (`ADR-003`) and binding `studentId` from verified `req.user.id`.

---

## 3. API Endpoint Changes (`Layer 2`)

All routes enforce `authMiddleware.authenticate`, course ownership/enrolment via Layer 3 `assertCourseAccess`, and standardized error responses (`errorHandler.js`).

| Method & Path | Access | Change Type | Request / Response Contract |
|---|---|---|---|
| `POST /api/materials/course/:courseId/read` | Enrolled Student (or Teacher) | Enhanced | Accept `{ topicId, materialId? }`; apply deduplication window; update `mastery_records` via Layer 3; return `201` `{ activity, deduplicated }`. |
| `GET /api/analytics/course/:courseId/activities` | Authenticated Student (`self` only) | **New** | Query `?topicId=&type=&limit=&offset=`. Returns `{ activities: [...] }` strictly filtered to `req.user.id` and `courseId`. |
| `GET /api/analytics/course/:courseId/student-dashboard` | Enrolled Student | Enhanced | Preserves existing fields; enriches `topicMastery[]` with `factorBreakdown`, `lastActivityAt`, `formulaVersion`. |
| `POST /api/quizzes/course/:courseId/build` | Enrolled Student | Enhanced | Request `{ topicId?, count?, difficulty?, retryMissedOnly? }`; avoids recently passed items (`N = 2` attempts); returns `{ difficulty, requestedDifficulty, deliveredDifficulties, fallbackApplied, adaptiveReason, questions }`. |
| `GET /api/recommendations/course/:courseId` | Enrolled Student | Enhanced | Returns ranked list preserving unmet prerequisites **before** downstream topics, plus `{ evidenceSummary, materialLink, practiceQuizLink, aiTutorLink }`. |
| `PATCH /api/recommendations/course/:courseId/:topicId/acknowledge` | Enrolled Student | **New (Optional Stage 4)** | Records student acknowledgement timestamp on topic recommendation. |
| `PATCH /api/notifications/read-all` | Authenticated User (`self` only) | **New (Optional Stage 6)** | Marks caller's unread notifications as `read: true`; returns `{ updatedCount }`. |

---

## 4. Security, Privacy & Data Integrity Boundaries

1. **Student Data Isolation:** Students cannot pass another `studentId` on `/activities`, `/student-dashboard`, `/recommendations`, or `/notifications`. Ownership checks derive `studentId = req.user.id` exclusively inside Layer 3 services after `assertCourseAccess`.
2. **Teacher Boundary:** Teachers access `teacher-dashboard` aggregates for owned courses only (`requireTeacherOwnership: true`); cross-course requests return `403`.
3. **No PII Sent to Gemini:** Adaptive difficulty, mastery calculation, and recommendation ranking are **pure deterministic Layer 3 algorithms**. Student names, emails, scores, and individual activity records are **never** transmitted to Google Gemini.
4. **Worker Idempotency & No Direct DB Mutation:** Any reminder worker (`workers/reminderWorker.js`) runs through Layer 3 services (`notificationService`, `recommendationService`), using `dedupKey` (`REVISION:<userId>:<courseId>:<topicId>:<windowKey>`) so retries never duplicate alerts.
5. **Immutable Audit & Attempt History:** Historical `quiz_attempts` snapshots (including legacy incomplete records) are never mutated during mastery or adaptive recalculation.
