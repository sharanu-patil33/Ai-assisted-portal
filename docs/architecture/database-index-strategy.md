# MongoDB Index Strategy (`Phase 1 — Design Only`)

> **STATUS: `PROPOSED` — Pending Stakeholder Approval**  
> **Retention / TTL Note:** Any TTL index below is marked **`CONDITIONAL`** (depends on `SG-16` / `ADR-017` retention approval).  
> Every index below maps directly to a verified query path in Layer 3 services and Layer 4 repositories.

---

## 1. Candidate Index Register (32 Indexes Across 17 Physical Collections)

| # | Collection | Index Definition | Options / Condition | Status | Query Use Case & Justification |
|---|---|---|---|---|---|
| 1 | `users` | `{ email: 1 }` | `unique: true` | `PROPOSED` | Login & duplicate registration check (`authService.loginUser`, `registerUser`). |
| 2 | `users` | `{ role: 1, active: 1 }` | — | `PROPOSED` | Admin user filtering and active teacher/student queries (`authService.listUsers`). |
| 3 | `courses` | `{ code: 1 }` | `unique: true` | `PROPOSED` | Duplicate course-code check & student enrolment by code (`courseService.createCourse`, `enrolStudent`). |
| 4 | `courses` | `{ teacherId: 1 }` | — | `PROPOSED` | Teacher "my assigned courses" listing (`courseService.listCoursesForUser`). |
| 5 | `enrolments` | `{ courseId: 1, studentId: 1 }` | `unique: true` | `PROPOSED` | `assertCourseAccess` authorization check (`ADR-003`) & idempotent enrolment (`FR-03`). |
| 6 | `enrolments` | `{ studentId: 1 }` | — | `PROPOSED` | Student enrolled courses lookup (`listCoursesForUser`). |
| 7 | `courses` *(topics)* | `{ "units.topics.topicId": 1 }` | — | `PROPOSED` | Fast course lookup when validating canonical `topicId` references (`findTopicInCourse`). |
| 8 | `materials` | `{ courseId: 1, active: 1, deletedAt: 1, topicId: 1 }` | — | `PROPOSED` | `materialService.listMaterials` (filtering hidden/deleted for students) & topic material linkage. |
| 9 | `material_versions` | `{ materialId: 1, version: 1 }` | `unique: true` | `PROPOSED` | Immutable version sequence & lookup for historical citations (`SG-05`). |
| 10 | `material_versions` | `{ courseId: 1, materialId: 1, version: -1 }` | — | `PROPOSED` | Fetching latest version metadata per course (`ADR-003`). |
| 11 | `material_chunks` | `{ chunkId: 1 }` | `unique: true` | `PROPOSED` | Direct chunk ID lookup during citation grounding verification. |
| 12 | `material_chunks` | `{ courseId: 1, active: 1, approved: 1, topicId: 1 }` | — | `PROPOSED` | **Primary RAG & MCQ generation query (`ADR-003`)**: isolates course, active, and teacher-approved chunks. |
| 13 | `material_chunks` | `{ materialId: 1, version: 1 }` | — | `PROPOSED` | Deactivating older version chunks on material update/hide/delete (`indexAdapter`). |
| 14 | `material_chunks` | `{ courseId: 1, text: "text", fileName: "text" }` | `default_language: "english"`, `weights: { fileName: 3, text: 1 }` | `PROPOSED` | Course-prefixed compound text index for candidate keyword lookup (see Section 3 limitations & security note). |
| 15 | `ingestion_jobs` | `{ status: 1, nextRunAt: 1 }` | — | `PROPOSED` | Background worker polling for due `PENDING` jobs & backoff execution (`SG-17`). |
| 16 | `ingestion_jobs` | `{ courseId: 1, materialId: 1, version: 1 }` | — | `PROPOSED` | Joining latest job status to teacher material status table (`materialService.listMaterials`). |
| 17 | `conversations` | `{ courseId: 1, studentId: 1 }` | `unique: true` | `PROPOSED` | One conversation header per student per course (`assistantWorkflowService`). |
| 18 | `messages` | `{ conversationId: 1, createdAt: -1 }` | — | `PROPOSED` | Loading recent `contextTurns` and paginated chat history (`FR-08`, `FR-11`). |
| 19 | `messages` | `{ courseId: 1, studentId: 1, createdAt: -1 }` | — *(NO TTL on compound index)* | `PROPOSED` | Course-scoped history query & explicit student/course history deletion (`FR-08`). |
| 20 | `messages` | `{ createdAt: 1 }` | `expireAfterSeconds: 31536000` *(configurable `365d`)* | `CONDITIONAL` | **Valid single-field Date TTL index** — activated **only** if `SG-16` / `ADR-017` retention auto-expiry is approved. |
| 21 | `questions` | `{ courseId: 1, status: 1, topicId: 1, difficulty: 1 }` | — | `PROPOSED` | `quizService.listQuestions` & `buildAdaptiveQuizForStudent` filtering `APPROVED` questions (`FR-13`–`FR-16`). |
| 22 | `quiz_attempts` | `{ studentId: 1, courseId: 1, clientAttemptId: 1 }` | `unique: true, partialFilterExpression: { clientAttemptId: { $type: "string" } }` | `PROPOSED` | Duplicate quiz submission guard (`assessmentService.submitQuizAttempt`, `FM-06`; partial string filter avoids `null` compound sparse collision). |
| 23 | `quiz_attempts` | `{ courseId: 1, studentId: 1, submittedAt: -1 }` | — | `PROPOSED` | Student attempt history, adaptive rolling-2 window (`SG-09`), and student trend chart (`FR-15`, `FR-16`, `FR-21`). |
| 24 | `quiz_attempts` | `{ courseId: 1, topicId: 1, submittedAt: -1 }` | — | `PROPOSED` | Teacher dashboard class average, score distribution, and date-filtered topic stats (`FR-22`, `FR-23`). |
| 25 | `activities` | `{ courseId: 1, studentId: 1, topicId: 1, type: 1 }` | — | `PROPOSED` | `computeTopicMasteryForStudent` counting `AI_DOUBT` and `MATERIAL_READ` per topic (`FR-17`, `FR-18`). No TTL (retains multi-semester analytics). |
| 26 | `activities` | `{ courseId: 1, type: 1, createdAt: -1 }` | — | `PROPOSED` | Teacher dashboard "Most-Asked Doubts" aggregation with date filtering (`FR-22`, `FR-23`). |
| 27 | `mastery_records` | `{ courseId: 1, studentId: 1, topicId: 1 }` | `unique: true` | `PROPOSED` | One materialized mastery record per student per topic (`ADR-005`). No TTL. |
| 28 | `recommendations` | `{ courseId: 1, studentId: 1, severity: 1 }` | — | `PROPOSED` | Student dashboard prioritized recommendation fetch (`FR-19`). *(Unique pair `(courseId, studentId, topicId)` enforced on upsert).* |
| 29 | `notifications` | `{ userId: 1, read: 1, createdAt: -1 }` | — | `PROPOSED` | Topbar unread notification count & sorted inbox (`Layout.jsx`, `notificationService`). |
| 30 | `notifications` | `{ dedupKey: 1 }` | `unique: true, partialFilterExpression: { dedupKey: { $type: "string" } }` | `PROPOSED` | Prevents duplicate class/revision alert spam (`SG-12`, `FM-10`). |
| 31 | `feedback` | `{ courseId: 1, status: 1, createdAt: -1 }` | — | `PROPOSED` | Teacher feedback review queue sorted newest-first & `48h` SLA check (`FR-24`, `SG-14`). |
| 32 | `audit_logs` | `{ createdAt: 1 }` | `CONDITIONAL`: `expireAfterSeconds: 31536000` *(if `SG-16` TTL approved; otherwise plain `{ createdAt: -1 }`)* | `CONDITIONAL` | Admin audit log chronological view (single-field B-tree traverses both ascending & descending `.sort({ createdAt: -1 })`) + optional `SG-16` / `ADR-017` `365d` auto-expiry. |
| 33 | `audit_logs` | `{ action: 1, createdAt: -1 }` | — | `PROPOSED` | Filtering security events (failed logins, `403` denials, role changes, material deletions). |

*(Note: `mastery_records` uses unique index #27, `recommendations` may also add unique `{ courseId: 1, studentId: 1, topicId: 1 }` on write upsert, and `audit_logs` supports optional `{ actorId: 1, createdAt: -1 }` if actor-filtered audit queries grow.)*

---

## 2. TTL Index Compliance & Retention Separation Rules

1. **MongoDB Single-Field TTL Constraint:** MongoDB supports `expireAfterSeconds` **exclusively on single-field indexes** whose indexed field contains a `Date` (or array of `Date`). Compound indexes (e.g., `{ courseId: 1, studentId: 1, createdAt: -1 }` on `messages`) **cannot** carry TTL options. Index #19 is therefore strictly a query/delete index, while Index #20 (`{ createdAt: 1 }`) is the dedicated conditional TTL index.
2. **Conditional Activation (`SG-16` / `ADR-017`):**
   - `messages` Index #20 and `audit_logs` Index #32 `expireAfterSeconds` are **`CONDITIONAL`** and MUST NOT be enabled until stakeholders approve `SG-16` retention duration (`365d` proposed).
   - If stakeholders approve indefinite audit retention instead of TTL auto-purge, `audit_logs` drops `expireAfterSeconds` cleanly while preserving chronological sorting.
3. **Preservation of Long-Term Academic Analytics:** `quiz_attempts`, `activities`, `mastery_records`, and `recommendations` carry **no TTL index** so student progress trends (`FR-21`), mastery history (`FR-18`), and teacher longitudinal analytics (`FR-22`) remain intact across semesters even if conversational PII expires.

---

## 3. Course-Scoped Compound Text Index (`material_chunks` #14): Rules & Limitations

- **Index Shape:** `{ courseId: 1, text: "text", fileName: "text" }` with `weights: { fileName: 3, text: 1 }`.
- **Supported Query Pattern:** Queries that combine an **exact equality predicate** on `courseId` with `$text: { $search: "<terms>" }` (e.g., `MaterialChunk.find({ courseId, active: true, approved: true, $text: { $search: query } })`), followed by post-filtering on `active`, `approved`, and optional `topicId`.
- **MongoDB Compound Text-Index Constraints & Limitations:**
  1. Every index key preceding `"text"` (here `courseId: 1`) MUST be matched using **exact equality** in the `$text` query; MongoDB prohibits range queries (`$gt`, `$lt`), `$ne`, or `$in` on prefix keys unless covered by index intersection restrictions, and `$text` cannot sit inside an `$or` unless every branch is indexed.
  2. MongoDB permits **at most one text index per collection**.
  3. Built-in `$text` relies on token/stem matching (`default_language: "english"`), which handles multi-word stemming well for candidate retrieval but **cannot replicate exact phrase/set-cover scoring ratios** (`>= 0.60`, `SG-01`). Therefore Layer 4 `MongoRetrievalAdapter` uses `$text` (or regex fallback for short technical tokens/symbols) strictly to gather candidates and then runs deterministic relevance scoring in memory (`ADR-004`).
- **Explicit Security Statement:** **A database index NEVER guarantees authorization or course isolation.** Prefixing `courseId: 1` only prevents scanning chunks from other courses for performance. Actual tenant isolation is enforced jointly by Layer 2/3 (`courseService.assertCourseAccess`) and Layer 4 repository wrappers that require a non-null `courseId` and inject `{ courseId, active: true, approved: true }` on every retrieval call (`ADR-003`).
