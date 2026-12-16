# MongoDB Database Design & Migration Proposal

> **STATUS: PENDING TEAM APPROVAL (Updated in Phase 1)**  
> MongoDB and Mongoose are **NOT** currently installed, connected, or implemented in `AI-Personalized-Learning`.  
> Do not install `mongoose` or create database connections until this design and `SG-01`–`SG-18` privacy/scale decisions are approved.  
> **Phase 1 Detailed Design Docs:** See [database-schema-design.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-schema-design.md), [database-index-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-index-strategy.md), [database-migration-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-migration-strategy.md), and `ADR-007`/`ADR-008`/`ADR-012` in [architecture-decision-records.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/architecture-decision-records.md).

---

## 1. Why MongoDB Is Being Considered

Inspection of `server/src/config/store.js` shows critical limitations in the current persistence layer:
1. **Whole-DB RAM + Synchronous Rewrite:** Every `create`, `update`, or `save()` runs `fs.writeFileSync` on the entire `store-data.json` file (`store.js:648`), blocking the Node.js event loop and risking corruption under concurrent writes.
2. **Silent Data-Loss Risk:** `_load()` and `_write()` swallow `fs` and `JSON.parse` exceptions (`lines 634-636, 649-651`).
3. **No Concurrency, Uniqueness, or Indexing:** Duplicate email/course-code checks and `clientAttemptId` checks are non-atomic in-memory array scans.
4. **No Persistent Job Queue:** Ingestion jobs rely on `setTimeout` (`ingestionWorker.js:89`); server restarts drop pending jobs.

---

## 2. Deployment & ODM Assessment

| Option | Pros | Cons | Recommendation |
|---|---|---|---|
| **Local MongoDB (`mongod` / Docker)** | Zero cloud latency, works offline, free, matches local dev (`npm run dev`) | Requires each developer to install/run MongoDB locally | Good for local development |
| **MongoDB Atlas (Free M0 Cluster)** | Zero local DB install, built-in backups, TLS, replica set (supports multi-document transactions!) | Requires internet & cloud credentials; third-party hosting requires `SG-16` privacy sign-off | Good for shared team staging/deployment |
| **Hybrid (Local Dev + Atlas Staging/Prod via `MONGO_URI`)** | Developers can work locally or point `MONGO_URI` to Atlas without code changes | Requires maintaining identical MongoDB major version (e.g., 7.x/8.x) | **Recommended (Pending Approval)** |
| **ODM: Mongoose** | Schema validation, TypeScript/JSDoc clarity, `unique` indexes, session/transaction API, lean queries | Slight overhead vs raw driver | **Recommended behind Layer 4 Repositories** |

---

## 3. Proposed Collections (`18` Logical Entities → `17` Physical Collections Reconciled)

*(Phase 0 listed 18 table rows where Row `#4` combined `units & topics`. Phase 1 reconciles this to **17 physical MongoDB collections** by keeping `units` & `topics` embedded inside `courses.units[].topics[]`, while retaining separate `material_versions` and `messages` collections—see `database-schema-design.md` Section 1. Every course-scoped collection mandates `courseId` indexed at Layer 4 per `ADR-003`.)*

| # | Collection | Purpose | Key Fields | Relationships | Candidate Indexes & Unique Constraints | Ownership / Isolation & Access Pattern |
|---|---|---|---|---|---|---|
| 1 | `users` | Accounts & roles | `_id`, `name`, `email`, `role` (`Student`/`Teacher`/`Admin`), `passwordHash`, `active`, `tokenVersion`, `createdAt` | Referenced by courses, enrolments, attempts | **Unique:** `{ email: 1 }` | Auth lookup by `email`; Admin user listing |
| 2 | `courses` | Course metadata | `_id`, `code`, `title`, `description`, `teacherId`, `createdAt` | `teacherId` → `users._id` | **Unique:** `{ code: 1 }`; Index: `{ teacherId: 1 }` | Teacher sees `teacherId === user.id`; Student sees enrolled/catalog |
| 3 | `enrolments` | Student-course mapping | `_id`, `courseId`, `studentId`, `enrolledAt` | `courseId` → `courses`, `studentId` → `users` | **Unique:** `{ courseId: 1, studentId: 1 }`; Index: `{ studentId: 1 }` | Enforced in `assertCourseAccess` & student course listing |
| 4 | `units` & `topics` *(can be embedded in `courses` or normalized `topics` collection)* | Syllabus units & topics | `_id`, `courseId`, `unitId`, `unitTitle`, `unitOrder`, `title`, `order`, `prerequisiteTopicIds[]` | `courseId` → `courses` | **Unique:** `{ courseId: 1, _id: 1 }`; Index: `{ courseId: 1, unitOrder: 1, order: 1 }` | Course-scoped syllabus lookup & prerequisite graph |
| 5 | `materials` | Uploaded study material metadata | `_id`, `courseId`, `topicId`, `fileName`, `fileType`, `isScanned`, `currentVersion`, `status` (`PENDING`/`INDEXED`/`FAILED`), `active`, `approved`, `chunkCount`, `uploadedBy`, `deletedAt` | `courseId` → `courses`, `topicId` → `topics` | Index: `{ courseId: 1, active: 1, topicId: 1 }` | Teacher manages course materials; Students read `active: true` only |
| 6 | `material_versions` | Immutable upload history per version | `_id`, `materialId`, `courseId`, `version`, `fileName`, `storageKey`, `checksum`, `status`, `errorReason`, `createdAt` | `materialId` → `materials` | **Unique:** `{ materialId: 1, version: 1 }`; Index: `{ courseId: 1, materialId: 1 }` | Preserves version audit & historical citation references (`AD-02`) |
| 7 | `material_chunks` | Indexed page chunks for RAG | `_id`, `chunkId`, `courseId`, `topicId`, `materialId`, `fileName`, `version`, `pageNumber`, `active`, `approved`, `text` | `materialId` → `materials`, `courseId` → `courses` | **Unique:** `{ chunkId: 1 }`; Compound: `{ courseId: 1, active: 1, approved: 1, topicId: 1 }`; Text index on `text` | **Mandatory `courseId` filter on every query (`ADR-003`)** |
| 8 | `ingestion_jobs` | Async extraction/OCR/index jobs | `_id`, `courseId`, `materialId`, `version`, `status` (`PENDING`/`PROCESSING`/`INDEXED`/`FAILED`), `attempts`, `maxRetries`, `storageKey`, `errorReason`, `nextRunAt`, `updatedAt` | `materialId` → `materials` | Index: `{ status: 1, nextRunAt: 1 }`, `{ courseId: 1, materialId: 1 }` | Worker claims `PENDING` jobs atomically via `findOneAndUpdate`; survives restarts |
| 9 | `conversations` | Per-student per-course chat sessions | `_id`, `courseId`, `studentId`, `activeSession`, `updatedAt` | `courseId` → `courses`, `studentId` → `users` | **Unique:** `{ courseId: 1, studentId: 1 }` | Student isolated (`studentId === user.id` & `courseId`) |
| 10 | `messages` | Individual chat turns & citations | `_id`, `conversationId`, `courseId`, `studentId`, `role`, `text`, `example`, `mode`, `inScope`, `detectedTopicId`, `citations[{ fileName, pageNumber, version }]`, `chunkIds[]`, `createdAt` | `conversationId` → `conversations` | Index: `{ conversationId: 1, createdAt: 1 }`, `{ courseId: 1, studentId: 1 }` | Enables bounded context window queries (`contextTurns`) & pagination |
| 11 | `questions` | Course question bank (MCQs) | `_id`, `courseId`, `topicId`, `prompt`, `options[]`, `correctIndex`, `explanation`, `difficulty`, `status` (`PENDING_REVIEW`/`APPROVED`/`REJECTED`), `sourceFile`, `sourcePage`, `materialVersion`, `createdBy`, `reviewedBy` | `courseId` → `courses`, `topicId` → `topics` | Index: `{ courseId: 1, status: 1, topicId: 1, difficulty: 1 }` | Students query `status: "APPROVED"` only (strip `correctIndex`) |
| 12 | `quiz_attempts` | Graded quiz submissions | `_id`, `clientAttemptId`, `courseId`, `topicId`, `studentId`, `difficulty`, `totalQuestions`, `correctCount`, `scorePercent`, `timeTakenSec`, `answers[]`, `submittedAt` | `courseId` → `courses`, `studentId` → `users` | **Unique (sparse):** `{ studentId: 1, courseId: 1, clientAttemptId: 1 }`; Index: `{ courseId: 1, studentId: 1, submittedAt: -1 }` | Prevents duplicate submissions (`FM-06`); feeds student/teacher analytics |
| 13 | `activities` | Learning activity stream | `_id`, `studentId`, `courseId`, `topicId`, `type` (`MATERIAL_READ`/`AI_DOUBT`/`QUIZ_ATTEMPT`), `scorePercent`, `question`, `createdAt` | `courseId` → `courses`, `studentId` → `users` | Index: `{ courseId: 1, studentId: 1, topicId: 1, type: 1 }`, `{ courseId: 1, type: 1 }` | Feeds mastery calculation & teacher "most-asked doubts" |
| 14 | `mastery_records` | Materialized topic mastery snapshots | `_id`, `courseId`, `studentId`, `topicId`, `masteryScore`, `classification`, `attemptsCount`, `doubtCount`, `formulaVersion`, `computedAt` | `courseId` → `courses`, `studentId` → `users`, `topicId` → `topics` | **Unique:** `{ courseId: 1, studentId: 1, topicId: 1 }` | Versioned calculation (`ADR-005`) refreshed after quiz/activity |
| 15 | `recommendations` | Personalized study recommendations | `_id`, `courseId`, `studentId`, `topicId`, `severity`, `recommendedDifficulty`, `message`, `materialId`, `status`, `generatedAt` | `courseId` → `courses`, `studentId` → `users` | Index: `{ courseId: 1, studentId: 1, severity: 1 }` | Refreshed on quiz completion; direct dashboard read |
| 16 | `notifications` | Revision reminders & class alerts | `_id`, `userId`, `courseId`, `type`, `title`, `message`, `read`, `createdAt` | `userId` → `users`, `courseId` → `courses` | Index: `{ userId: 1, read: 1, createdAt: -1 }` | Strictly scoped to `userId === req.user.id` |
| 17 | `feedback` | Flagged AI answers & quiz questions | `_id`, `courseId`, `targetType`, `targetId`, `studentId`, `rating`, `reason`, `excerpt`, `status`, `teacherNote`, `reviewedBy`, `createdAt`, `reviewedAt` | `courseId` → `courses`, `studentId` → `users` | Index: `{ courseId: 1, status: 1, createdAt: -1 }` | Teacher review queue per owned course |
| 18 | `audit_logs` | Immutable governance & security trail | `_id`, `action`, `actorId`, `targetId`, `courseId`, `details`, `createdAt` | `actorId` → `users` | Index: `{ createdAt: -1 }`, `{ action: 1, createdAt: -1 }` | Admin inspection only |

---

## 4. Architecture & Operational Considerations

- **File Storage Outside MongoDB:** Store raw binary PDF/DOCX/PPTX/TXT files outside MongoDB on local disk (`server/uploads/` via sanitized UUID filenames, never `originalname`) or object storage, saving only `storageKey` / metadata in `material_versions`. Do not store raw binaries inside BSON documents (16 MB BSON limit).
- **Transactions:** Use MongoDB multi-document sessions (available on Atlas & local replica sets) for: (a) atomic version switching (`materials` + `material_versions` + `material_chunks` deactivation), and (b) `quiz_attempts` insert + `activities` insert + `mastery_records` update (`AD-04`).
- **Connection Failure Handling:** Layer 4/5 connection errors must throw `InfrastructureError` (mapped to HTTP `503 SERVICE_UNAVAILABLE` in `errorHandler.js`), never `500` with raw Mongo stack traces.
- **Backup & Restore:** Use `mongodump`/`mongorestore` for local MongoDB or Atlas continuous snapshots.
- **Environment Variables Required (Names Only):**
  - `MONGO_URI`
  - `MONGO_DB_NAME`
  - `AUTH_SECRET`
  - `FILE_STORAGE_DIR`
  - `PORT`
  - `NODE_ENV`

---

## 5. JSON-to-MongoDB Migration Strategy & Risks

1. **Pre-requisite:** Refactor Layer 2/Workers so all DB calls pass strictly through Layer 4 repository interfaces (`docs/architecture/architecture-audit.md`).
2. **Idempotent Seed & Migration Script:** Write a one-time, idempotent migration script (`upsert` by natural keys / existing IDs) importing `store-data.json` collections into MongoDB and validating counts.
3. **Risks:**
   - **Local Standalone `mongod` vs Replica Set:** Multi-document Mongoose transactions require a replica set (`rs.initiate()` locally or Atlas M0+).
   - **Text Search Quality:** MongoDB `$text` search differs from custom JS token stemming; Layer 4 `retrievalAdapter` must be tested against the 80-case TDR suite after migration.
   - **Privacy (`SG-16`):** Moving chat logs & grades to cloud Atlas requires team/institutional consent confirmation.

---

## 6. Pending Team Decisions Required Before Implementation

1. Approve MongoDB + Mongoose and choose deployment mode (**Local vs. Atlas vs. Hybrid**).
2. Confirm binary file storage location (`local storage` vs cloud bucket).
3. Approve `SG-16` data retention, privacy, and Admin/Teacher visibility rules.
4. Approve `SG-01`–`SG-18` functional thresholds before finalizing Mongoose schema defaults.
