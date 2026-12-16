# MongoDB Database Schema Design (`Phase 1 — Design Only`)

> **STATUS: `PROPOSED` — Pending Stakeholder Approval**  
> **Retention / TTL Status:** Any TTL indexes referenced below are **`CONDITIONAL`** (depend on `SG-16` / `ADR-017` approval).  
> MongoDB and Mongoose are **NOT** installed or connected in Phase 1. Zero schemas or connections have been added to `server/`.

---

## 1. Collection Count Reconciliation (Phase 0 vs. Target Design)

In Phase 0 ([mongodb-design-proposal.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/mongodb-design-proposal.md)), Section 3 listed **18 numbered rows** (`#1` to `#18`), while the Phase 1 review checklist grouped `units/topics` and `conversations/messages` into 16 items:

- **Phase 0 Row `#4` (`units` & `topics`):** Combined two logical entities into one row. In the existing `store.js` / `courseService.js`, `units` and `topics` are embedded inside `courses.units[].topics[]`.
- **Phase 0 Rows `#5` & `#6` (`materials` and `material_versions`):** `materials` holds the current mutable material record; `material_versions` holds immutable version snapshots + `storageKey`.
- **Phase 0 Rows `#9` & `#10` (`conversations` and `messages`):** `conversations` holds the student-course session header; `messages` holds individual turns to avoid MongoDB's 16 MB document limit.

**Reconciled Collection Count:**
- **17 physical MongoDB collections** if `units` & `topics` remain embedded inside `courses` (matching current `courseService.js` model, or **18 physical collections** if `topics` is normalized into its own collection for direct cross-module indexing, or **16 physical collections** if both `units/topics` are embedded in `courses` and `material_versions` are embedded in `materials.versions[]`).
- **Recommended Physical Design:** **17 physical collections** (`units` & `topics` embedded inside `courses.units[].topics[]` with unique topic IDs, plus separate `material_versions` and `messages` collections for immutability and unbounded chat history). All 18 logical rows from Phase 0 are fully specified below.

---

## 2. Collection Specifications

### 1. `users`
- **Purpose:** Platform accounts, authentication credentials, and role governance (`FR-01`, `FR-02`).
- **Primary ID:** `_id` (`ObjectId` or string UUID `userId`).
- **Fields:**
  - `name` (`String`, required, 2–120 chars)
  - `email` (`String`, required, lowercase, trimmed)
  - `role` (`String`, required, enum `["Student", "Teacher", "Admin"]`)
  - `passwordHash` (`String`, required, `scrypt` `salt:hash`)
  - `active` (`Boolean`, required, default `true`)
  - `tokenVersion` (`Number`, required, default `1` — enables instant token revocation)
  - `createdAt`, `updatedAt` (`Date`, required)
- **Relationships / References:** Referenced by `courses.teacherId`, `enrolments.studentId`, `quiz_attempts.studentId`, `audit_logs.actorId`.
- **Unique Constraints:** `{ email: 1 }` (unique).
- **Indexes:** `{ email: 1 }`, `{ role: 1, active: 1 }`.
- **Ownership & Auth:** Owned by self (profile); listed/modified by `Admin` only. Never return `passwordHash` outside auth verification.
- **Validation & Retention:** Reject invalid role enums; soft-deactivate (`active: false`) rather than hard delete to preserve audit/attempt integrity.

### 2. `courses` *(with embedded `units` & `topics` — Phase 0 Rows #2 & #4)*
- **Purpose:** Engineering courses and structured syllabus hierarchy (`units` → `topics`) (`FR-03`, `FR-04`).
- **Primary ID:** `_id` (`ObjectId` / `courseId`).
- **Fields:**
  - `code` (`String`, required, uppercase, `^[A-Z0-9_-]{2,20}$`)
  - `title` (`String`, required, 3–200 chars)
  - `description` (`String`, optional, default `""`)
  - `teacherId` (`ObjectId` ref `users`, required)
  - `units` (`Array<UnitSubdoc>`, optional, default `[]`):
    - `unitId` (`String`, required), `title` (`String`, required), `order` (`Number`, required)
    - `topics` (`Array<TopicSubdoc>`): `topicId` (`String`, required), `title` (`String`, required), `order` (`Number`, required), `prerequisiteTopicIds` (`Array<String>`, default `[]`)
  - `createdAt`, `updatedAt` (`Date`, required)
- **Unique Constraints:** `{ code: 1 }` (unique); unique `topicId` enforced within course on write.
- **Indexes:** `{ code: 1 }`, `{ teacherId: 1 }`, `{ "units.topics.topicId": 1 }`.
- **Ownership & Auth:** Owned by `teacherId`; `Teacher` manages own courses only; `Student` reads enrolled/catalog.
- **Why Embed `units`/`topics`:** A course has bounded syllabus size (typically 4–10 units, 10–60 topics), always loaded together for dashboards, materials, and prerequisite ordering. Avoids multi-collection joins on every dashboard load.
- **Canonical Identifier Standard & Legacy Mapper (`Topic ID Mismatch Resolution`):**
  - **Canonical Schema & API Format (`PROPOSED`):** All embedded units/topics and API course DTOs use **`unitId`**, **`topicId`**, and **`prerequisiteTopicIds`** (`Array<String>`) exclusively—eliminating the existing `course.units[].topics[].id` vs. `topicId` mismatch across modules. Unit and topic subdocuments set `_id: false` in Mongoose so MongoDB never generates redundant `_id` fields alongside `unitId`/`topicId`.
  - **Layer 4 Repository & Migration Mapper:** When migrating legacy JSON (`store-data.json`) or reading legacy `LocalStore` records where `unit.id`, `topic.id`, or `prerequisiteTopicId` exists, the Layer 4 `CourseRepository` mapper normalizes on read/write: `unitId = raw.unitId ?? raw.id`, `topicId = raw.topicId ?? raw.id`, and `prerequisiteTopicIds = Array.isArray(raw.prerequisiteTopicIds) ? raw.prerequisiteTopicIds : (raw.prerequisiteTopicId ? [raw.prerequisiteTopicId] : [])`. API DTOs and MongoDB documents expose only canonical `unitId` / `topicId` / `prerequisiteTopicIds` post-Phase 2/3 refactoring.

### 3. `enrolments`
- **Purpose:** Maps enrolled students to courses (`FR-03`, `ADR-003`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (`ObjectId` ref `courses`, required), `studentId` (`ObjectId` ref `users`, required), `enrolledAt` (`Date`, required).
- **Unique Constraints:** `{ courseId: 1, studentId: 1 }` (unique).
- **Indexes:** `{ courseId: 1, studentId: 1 }`, `{ studentId: 1 }`.
- **Ownership & Auth:** Scoped by `studentId` (student enrols self) or `courseId` (course teacher counts roster).

### 4. `materials`
- **Purpose:** Current logical course material record (`FR-05`, `FR-06`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `topicId` (`String`, required), `fileName` (`String`, required), `fileType` (`"PDF"|"DOCX"|"PPTX"|"TXT"`, required), `isScanned` (`Boolean`, required), `currentVersion` (`Number`, required, min `1`), `status` (`"PENDING"|"INDEXED"|"FAILED"`, required), `active` (`Boolean`, required, default `true`), `approved` (`Boolean`, required, default `true`), `chunkCount` (`Number`, default `0`), `errorReason` (`String|null`), `uploadedBy` (ref `users`, required), `deletedAt` (`Date|null`), `createdAt`, `updatedAt` (`Date`).
- **Indexes:** `{ courseId: 1, active: 1, deletedAt: 1, topicId: 1 }`.
- **Ownership & Auth:** Owned by course `teacherId`; Students read only `active: true, approved: true, deletedAt: null`.

### 5. `material_versions` *(Phase 0 Row #6)*
- **Purpose:** Immutable audit & file-storage metadata for every uploaded version (`FR-06`, `AD-02`, `SG-05`).
- **Primary ID:** `_id`.
- **Fields:** `materialId` (ref `materials`, required), `courseId` (ref `courses`, required), `version` (`Number`, required), `fileName` (`String`, required), `mimeType` (`String`, required), `sizeBytes` (`Number`, required, max `20MB` pending `SG-03`), `storageKey` (`String`, required — external file path/UUID), `checksumSha256` (`String`, required), `status` (`"PENDING"|"INDEXED"|"FAILED"`, required), `errorReason` (`String|null`), `uploadedBy` (ref `users`, required), `createdAt` (`Date`, required).
- **Unique Constraints:** `{ materialId: 1, version: 1 }` (unique).
- **Indexes:** `{ courseId: 1, materialId: 1, version: -1 }`.
- **Retention:** Retained even when newer version supersedes it or material is soft-hidden, keeping historical quiz/chat citations traceable.

### 6. `material_chunks`
- **Purpose:** Page-level indexed text chunks for course-isolated RAG retrieval (`FR-07`–`FR-12`).
- **Primary ID:** `_id` (`chunkId` string preserved for Lab 4 contract compatibility).
- **Fields:** `chunkId` (`String`, required), `courseId` (ref `courses`, required), `topicId` (`String`, required), `materialId` (ref `materials`, required), `fileName` (`String`, required), `version` (`Number`, required), `pageNumber` (`Number`, required, integer `>= 1`), `active` (`Boolean`, required), `approved` (`Boolean`, required), `text` (`String`, required), `createdAt` (`Date`).
- **Unique Constraints:** `{ chunkId: 1 }` (unique).
- **Indexes:** `{ courseId: 1, active: 1, approved: 1, topicId: 1 }`, `{ materialId: 1, version: 1 }`, compound text index `{ courseId: 1, text: "text", fileName: "text" }`.
- **Isolation Rule:** Every repository read MUST require `courseId` and pass `{ courseId }` in the query predicate (`ADR-003`). The compound text index is for query pruning only and does **not** enforce authorization by itself.

### 7. `ingestion_jobs`
- **Purpose:** Persistent, retryable async ingestion/OCR job queue (`FR-07`, `AD-08`, `SG-17`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `materialId` (ref `materials`, required), `version` (`Number`, required), `status` (`"PENDING"|"PROCESSING"|"INDEXED"|"FAILED"`, required), `attempts` (`Number`, default `0`), `maxRetries` (`Number`, default `3` pending `SG-04`), `storageKey` (`String`, required), `isScanned` (`Boolean`, required), `fileType` (`String`, required), `errorReason` (`String|null`), `nextRunAt` (`Date`, required), `lockedAt` (`Date|null`), `createdAt`, `updatedAt` (`Date`).
- **Indexes:** `{ status: 1, nextRunAt: 1 }`, `{ courseId: 1, materialId: 1, version: 1 }`.
- **Why Separate:** Enables atomic `findOneAndUpdate` job claiming and startup recovery after process restarts.

### 8. `conversations` *(Phase 0 Row #9)*
- **Purpose:** Per-student, per-course chat session metadata (`FR-08`, `FR-11`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `studentId` (ref `users`, required), `lastActiveAt` (`Date`, required), `createdAt` (`Date`, required).
- **Unique Constraints:** `{ courseId: 1, studentId: 1 }` (unique).
- **Ownership & Auth:** Strictly `studentId === req.user.id` and `courseId` access verified.

### 9. `messages` *(Phase 0 Row #10 — normalized out of `conversations`)*
- **Purpose:** Ordered student & assistant chat turns with verified citations (`FR-08`–`FR-12`).
- **Primary ID:** `_id`.
- **Fields:** `conversationId` (ref `conversations`, required), `courseId` (ref `courses`, required), `studentId` (ref `users`, required), `role` (`"student"|"assistant"`, required), `text` (`String`, required), `example` (`String|null`), `mode` (`"ask"|"simpler"|"deeper"|"another_example"|"follow_up"`, optional), `inScope` (`Boolean`, optional), `answered` (`Boolean`, optional), `detectedTopicId` (`String|null`), `citations` (`Array<{ fileName: String, pageNumber: Number, materialId: ObjectId, version: Number }>`), `chunkIds` (`Array<String>`), `createdAt` (`Date`, required).
- **Indexes:** `{ conversationId: 1, createdAt: -1 }`, `{ courseId: 1, studentId: 1, createdAt: -1 }` *(query/delete only — NO TTL)*, plus single-field **`CONDITIONAL`** TTL `{ createdAt: 1 }` (`expireAfterSeconds: 31536000`).
- **Retention (`CONDITIONAL`):** `365d` single-field Date TTL enabled **only** if `SG-16` / `ADR-017` retention is approved; does not purge `activities` or `mastery_records`.

### 10. `questions` *(Question Bank — Phase 0 Row #11)*
- **Purpose:** AI-generated & teacher-authored MCQs with approval state (`FR-13`, `FR-14`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `topicId` (`String`, required), `prompt` (`String`, required), `options` (`Array<String>`, min 4, max 4), `correctIndex` (`Number`, 0–3, required), `explanation` (`String`, required), `difficulty` (`"easy"|"medium"|"hard"`, required), `status` (`"PENDING_REVIEW"|"APPROVED"|"REJECTED"`, required), `sourceFile` (`String`, required), `sourcePage` (`Number`, required), `materialId` (ref `materials`, optional), `materialVersion` (`Number`, optional), `createdBy` (ref `users`), `reviewedBy` (ref `users`), `createdAt`, `reviewedAt` (`Date`).
- **Indexes:** `{ courseId: 1, status: 1, topicId: 1, difficulty: 1 }`.
- **Auth:** Students receive only `status: "APPROVED"` with `correctIndex` stripped (`quizService.listQuestions`).

### 11. `quiz_attempts`
- **Purpose:** Transactional graded student quiz submissions (`FR-15`, `FR-16`, `AD-04`).
- **Primary ID:** `_id`.
- **Fields:** `clientAttemptId` (`String`, optional), `courseId` (ref `courses`, required), `topicId` (`String|null`), `studentId` (ref `users`, required), `difficulty` (`"easy"|"medium"|"hard"`, required), `totalQuestions` (`Number`, required), `correctCount` (`Number`, required), `scorePercent` (`Number`, 0–100, required), `timeTakenSec` (`Number`, `>= 0`), `answers` (`Array<{ questionId, topicId, prompt, options, selectedIndex, correctIndex, isCorrect, explanation, sourceFile, sourcePage, materialVersion }>`), `submittedAt` (`Date`, required).
- **Unique Constraints:** Sparse unique `{ studentId: 1, courseId: 1, clientAttemptId: 1 }` (prevents duplicate submissions, `FM-06`).
- **Indexes:** `{ courseId: 1, studentId: 1, submittedAt: -1 }`, `{ courseId: 1, topicId: 1, submittedAt: -1 }`.
- **Why Embed `answers`:** An attempt has bounded size (1–20 questions) and must remain an immutable historical snapshot even if a question is later edited or rejected.

### 12. `activities`
- **Purpose:** Event stream of `MATERIAL_READ`, `AI_DOUBT`, and `QUIZ_ATTEMPT` (`FR-17`, `FR-18`, `FR-23`).
- **Primary ID:** `_id`.
- **Fields:** `studentId` (ref `users`, required), `courseId` (ref `courses`, required), `topicId` (`String`, required), `type` (`"MATERIAL_READ"|"AI_DOUBT"|"QUIZ_ATTEMPT"`, required), `scorePercent` (`Number`, optional), `question` (`String`, optional), `createdAt` (`Date`, required).
- **Indexes:** `{ courseId: 1, studentId: 1, topicId: 1, type: 1 }`, `{ courseId: 1, type: 1, createdAt: -1 }`.

### 13. `mastery_records`
- **Purpose:** Cached/versioned topic mastery snapshots (`FR-18`, `ADR-005`, `SG-10`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `studentId` (ref `users`, required), `topicId` (`String`, required), `masteryScore` (`Number`, 0–100), `classification` (`"strong"|"moderate"|"weak"|"not_started"`), `attemptsCount` (`Number`), `doubtCount` (`Number`), `materialReads` (`Number`), `completed` (`Boolean`), `formulaVersion` (`String`, required), `computedAt` (`Date`, required).
- **Unique Constraints:** `{ courseId: 1, studentId: 1, topicId: 1 }` (unique).

### 14. `recommendations`
- **Purpose:** Persisted personalized study recommendations refreshed after quiz/activity (`FR-19`, `FR-20`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `studentId` (ref `users`, required), `topicId` (`String`, required), `severity` (`"HIGH"|"MEDIUM"|"LOW"`), `classification` (`String`), `masteryScore` (`Number`), `recommendedDifficulty` (`String`), `prerequisiteWarning` (`String|null`), `message` (`String`, required), `materialId` (ref `materials|null`), `generatedAt` (`Date`, required).
- **Unique Constraints:** `{ courseId: 1, studentId: 1, topicId: 1 }` (unique per active plan).

### 15. `notifications`
- **Purpose:** Student revision reminders and teacher class alerts (`FR-20`, `FR-23`).
- **Primary ID:** `_id`.
- **Fields:** `userId` (ref `users`, required), `courseId` (ref `courses`, required), `topicId` (`String`, optional), `type` (`"REVISION_REMINDER"|"CLASS_ALERT"|"FEEDBACK_UPDATE"`, required), `title` (`String`, required), `message` (`String`, required), `read` (`Boolean`, default `false`), `dedupKey` (`String`, optional), `createdAt` (`Date`, required).
- **Indexes:** `{ userId: 1, read: 1, createdAt: -1 }`, sparse `{ dedupKey: 1 }`.

### 16. `feedback`
- **Purpose:** Student flags/ratings on AI answers and quiz questions + teacher resolution (`FR-24`).
- **Primary ID:** `_id`.
- **Fields:** `courseId` (ref `courses`, required), `targetType` (`"AI_ANSWER"|"QUIZ_QUESTION"`, required), `targetId` (`String`, required), `studentId` (ref `users`, required), `rating` (`"up"|"down"|"flag"`, required), `reason` (`String`), `excerpt` (`String`), `status` (`"PENDING"|"ACKNOWLEDGED"|"RESOLVED"|"CORRECTED"|"DISMISSED"`, required), `teacherNote` (`String`), `reviewedBy` (ref `users|null`), `createdAt` (`Date`, required), `reviewedAt` (`Date|null`).
- **Indexes:** `{ courseId: 1, status: 1, createdAt: -1 }`.

### 17. `audit_logs`
- **Purpose:** Immutable security, role, material lifecycle, and moderation trail (`FR-01`, `FR-06`, `FR-14`, `FR-24`, `SG-16`).
- **Primary ID:** `_id`.
- **Fields:** `action` (`String`, required), `actorId` (ref `users|null`), `targetId` (`String`, optional), `courseId` (ref `courses|null`), `outcome` (`"SUCCESS"|"DENIED"|"FAILED"`), `details` (`Mixed`, no secrets/passwords), `createdAt` (`Date`, required).
- **Indexes:** `{ createdAt: 1 }` *(single-field index serving both descending admin queries and **`CONDITIONAL`** `365d` TTL if `SG-16`/`ADR-017` auto-expiry is approved; otherwise plain `{ createdAt: -1 }` with zero TTL)*, `{ action: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`.

---

## 3. Embedding vs. Referencing Decisions

- **Embed:** `courses.units[].topics[]` (small, cohesive syllabus tree loaded together on every view) and `quiz_attempts.answers[]` (bounded, immutable point-in-time grading snapshot).
- **Reference (Separate Collections):** `enrolments`, `material_versions`, `material_chunks`, `ingestion_jobs`, `messages`, `questions`, `activities`, `mastery_records`, `recommendations`, `notifications`, `feedback`, `audit_logs` — prevents unbounded document growth (>16 MB limit), enables targeted compound indexing (`courseId`), and supports independent lifecycle/retention rules.

---

## 4. Material Versioning, Citations & External File Storage

- Raw binaries (`PDF`, `DOCX`, `PPTX`, `TXT`) stay **outside MongoDB** in `FILE_STORAGE_DIR` (UUID `storageKey`), avoiding the 16 MB BSON limit and bloat.
- Updating a material creates a new `material_versions` row (`version + 1`), inserts new `material_chunks` with `version + 1`, and marks older `material_chunks` `active: false` inside a transaction.
- Stored `messages.citations[]` and `quiz_attempts.answers[]` preserve `{ fileName, pageNumber, materialId, materialVersion }` so historical references remain traceable (`SG-05`).

---

## 5. Transactions vs. Idempotency

- **Require Multi-Document Transactions (MongoDB Replica Set / Atlas):**
  1. **Quiz Submission:** Insert `quiz_attempts` + insert `activities` (`QUIZ_ATTEMPT`) + upsert `mastery_records` (`AD-04`).
  2. **Material Version Activation / Ingestion Completion:** Update `materials` (`status`, `currentVersion`, `chunkCount`) + update `material_versions` + deactivate old `material_chunks` + insert new `material_chunks` + mark `ingestion_jobs` `INDEXED` (`FM-04`, `AD-02`).
  3. **Feedback Correction with Question Disable:** Update `feedback.status` + update `questions.status = "REJECTED"` + insert `audit_logs`.
- **Prefer Idempotent Atomic Operations (No Transaction Needed):**
  1. **Student Enrolment:** `findOneAndUpdate` upsert on unique `(courseId, studentId)` (`alreadyEnrolled` handled cleanly).
  2. **Ingestion Job Claim:** Atomic `findOneAndUpdate({ status: "PENDING", nextRunAt: { $lte: now } }, { $set: { status: "PROCESSING", lockedAt: now } })`.
  3. **Duplicate Quiz Guard:** Sparse unique index on `(studentId, courseId, clientAttemptId)` maps Mongo duplicate key `11000` → `ConflictError` (`409`).

---

## 6. Final Validation of the 17-Collection Design

| Check Area | Verified Design Decision |
|---|---|
| **Exact 17 Physical Collections** | `users`, `courses`, `enrolments`, `materials`, `material_versions`, `material_chunks`, `ingestion_jobs`, `conversations`, `messages`, `questions`, `quiz_attempts`, `activities`, `mastery_records`, `recommendations`, `notifications`, `feedback`, `audit_logs`. Zero unapproved extra collections. |
| **Embedded Documents** | `courses.units[].topics[]` (`_id: false`, canonical `unitId` & `topicId`) and `quiz_attempts.answers[]` (bounded immutable grading snapshot). |
| **References & Relationships** | All cross-entity links use `courseId`, `studentId`, `teacherId`, `materialId`, `conversationId`, `topicId`; unbounded histories (`material_versions`, `material_chunks`, `messages`, `activities`, `audit_logs`) stay in separate collections. |
| **Unique Indexes** | `users.email`, `courses.code`, `enrolments(courseId, studentId)`, `material_versions(materialId, version)`, `material_chunks.chunkId`, `conversations(courseId, studentId)`, sparse `quiz_attempts(studentId, courseId, clientAttemptId)`, `mastery_records(courseId, studentId, topicId)`, `recommendations(courseId, studentId, topicId)`, sparse `notifications.dedupKey`. |
| **Compound & Text Indexes** | Course-prefixed `{ courseId: 1, text: "text", fileName: "text" }` text index + course-scoped compound indexes on `materials`, `material_versions`, `material_chunks`, `ingestion_jobs`, `messages`, `questions`, `quiz_attempts`, `activities`, `recommendations`, `feedback`. |
| **Valid TTL Indexes (`CONDITIONAL`)** | Single-field Date `{ createdAt: 1 }` on `messages` and `audit_logs` only (never compound TTL); zero TTL on `activities`, `quiz_attempts`, `mastery_records`. |
| **Course Isolation & Historical Citations** | Mandatory `courseId` in every Layer 4 repository method (`ADR-003`) + immutable `material_versions` + `{ materialId, version }` preserved on historical `messages.citations[]` & `quiz_attempts.answers[]`. |

---

## 7. Stage 3C Approved Legacy-Data Schema Amendments *(Narrowly Scoped)*

1. **`material_versions` (`sourceKind` + `storageStatus`):** Added `sourceKind: "upload" | "legacy_seed_without_binary"` (immutable, default `"upload"`) and `storageStatus: "available" | "missing"` (default `"available"` for uploads, `"missing"` for `legacy_seed_without_binary`). `mimeType`, `sizeBytes`, `storageKey`, and `checksumSha256` remain strictly required and immutable for `"upload"`, and are explicitly absent (`null`) when `sourceKind === "legacy_seed_without_binary"` so metadata-only seeds never fabricate checksums/sizes or masquerade as downloadable binaries.
2. **`quiz_attempts.answers[]` (`snapshotStatus`):** Added `snapshotStatus: "complete" | "legacy_incomplete"` (default `"complete"`). All newly submitted quiz attempts require full `topicId`, `prompt`, 4 `options`, `explanation`, `sourceFile`, and `sourcePage >= 1` snapshots; only explicitly marked `"legacy_incomplete"` seed rows omit unavailable historical snapshot fields without fabricating values.
