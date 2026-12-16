# Phase 3 Stage 3A — Pre-Migration Audit & Source-to-Target Mapping

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Date:** `2026-12-16T14:52:00+05:30`  
**Target Database:** `ai_personalized_learning` (`127.0.0.1:27018`, replica set `rs0`)  
**Audit Gate Status:** **AUDITED & BACKED UP — STOPPED BEFORE MIGRATION EXECUTION PENDING AMBIGUITY RESOLUTION & STAGE 3C–3F CONFIRMATION**

---

## 1. LocalStore Source Inventory

- **Runtime JSON File:** `server/src/config/store-data.json` (`22,623` bytes, `mtime: 2026-11-25T06:19:36.544Z`, gitignored; SHA-256 `a0e098bc80763a60e766dc7ef2b9df08749bdae28bba71eb1e329adf4ab14a59`).
- **Seed Generator:** [server/src/config/store.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/store.js) (`createInitialData()`, used when `persistToDisk: false` in test runs or if `store-data.json` is absent). No files exist under `server/data/` (`False`).

| LocalStore Key | Source Count | Embedded Child Counts | Empty? | Target Mongo Collection(s) |
|---|---:|---|:---:|---|
| `users` | 5 | — | No | `users` |
| `courses` | 3 | `4` units, `8` topics | No | `courses` *(embeds `units[].topics[]`)* |
| `enrolments` | 4 | — | No | `enrolments` |
| `materials` | 5 | `5` `versions[]` entries | No | `materials` + `material_versions` *(split)* |
| `chunks` | 9 | — | No | `material_chunks` |
| `jobs` | 0 | — | **Yes** | `ingestion_jobs` |
| `conversations` | 0 | — | **Yes** | `conversations` + `messages` *(split)* |
| `questions` | 6 | — | No | `questions` |
| `quizAttempts` | 4 | `6` `answers[]` items | No | `quiz_attempts` *(embeds `answers[]`)* |
| `activities` | 4 | — | No | `activities` |
| `recommendations` | 0 | — | **Yes** | `recommendations` |
| `feedback` | 1 | — | No | `feedback` |
| `notifications` | 2 | — | No | `notifications` |
| `auditLogs` | 0 | — | **Yes** | `audit_logs` |
| *(Computed at read time)* | 0 | — | **Yes** | `mastery_records` *(derived on demand in `analyticsService.js`)* |

**Total Source Top-Level Records:** `43` documents across `10` non-empty keys (`4` keys empty in `store-data.json`, plus `mastery_records` & `messages` which only exist separately in MongoDB = `48` documents if `5` `materials.versions[]` split into `material_versions`).

---

## 2. Dependency & Foreign-Key Graph (Migration Order)

1. `users` *(no FKs)*
2. `courses` *(`teacherId -> users`)*
3. `enrolments` *(`courseId -> courses`, `studentId -> users`)*
4. `materials` *(`courseId -> courses`, `uploadedBy -> users`, `topicId -> courses.units[].topics[].topicId`)*
5. `material_versions` *(`materialId -> materials`, `courseId -> courses`, `uploadedBy -> users`)*
6. `material_chunks` *(`courseId -> courses`, `materialId -> materials`, `topicId`)*
7. `ingestion_jobs` *(`courseId -> courses`, `materialId -> materials`)*
8. `conversations` *(`courseId -> courses`, `studentId -> users`)*
9. `messages` *(`conversationId -> conversations`, `courseId -> courses`, `studentId -> users`, optional `citations[].materialId -> materials`)*
10. `questions` *(`courseId -> courses`, `createdBy -> users?`, optional `reviewedBy -> users?`)*
11. `quiz_attempts` *(`courseId -> courses`, `studentId -> users`, `answers[].questionId -> questions`)*
12. `activities` *(`studentId -> users`, `courseId -> courses`)*
13. `mastery_records` *(`courseId -> courses`, `studentId -> users`)*
14. `recommendations` *(`courseId -> courses`, `studentId -> users`, optional `materialId -> materials`)*
15. `notifications` *(`userId -> users`, `courseId -> courses`)*
16. `feedback` *(`courseId -> courses`, `studentId -> users`, optional `reviewedBy -> users`)*
17. `audit_logs` *(optional `actorId -> users`, optional `courseId -> courses`)*

---

## 3. Source-to-Target Mapping & Field Conversions

| Entity | Foreign Keys & Refs Checked | Conversions Required for Stage 1 Mongoose Schemas |
|---|---|---|
| `users` | Self | Convert string ID (`u-admin-1` etc.) -> ObjectId; convert ISO `createdAt` -> `Date`; preserve `passwordHash` raw (`scrypt` hash from JSON). |
| `courses` | `teacherId` valid (`u-teacher-1`, `u-teacher-2`) | `code` uppercase regex `[A-Z0-9_-]{2,20}` matches (`CS201`, `CS302`, `CS304`). Normalize `units[].id` -> `unitId`, `topics[].id` -> `topicId`, `prerequisiteTopicId` -> `prerequisiteTopicIds: string[]`. |
| `enrolments` | All `4` pairs valid | Cast `courseId`, `studentId` -> ObjectId; ISO `enrolledAt` -> `Date`. |
| `materials` | All `5` `courseId` & `uploadedBy` valid; all `topicId` present in `courses` | Map `version` -> `currentVersion`; split `versions[]` into `material_versions`. **Ambiguity #3 below** on missing file metadata. |
| `material_chunks` | All `9` `courseId` & `materialId` valid; all `pageNumber >= 1` integer | Cast `courseId`, `materialId` -> ObjectId; keep string `chunkId`. |
| `questions` | `5` have `createdBy: "u-teacher-1"`; **`1` (`q-oops-5`) has `createdBy: "AI_GENERATOR"`** | All `6` have 4 options & integer `correctIndex`. **Ambiguity #2 below** on `q-oops-5.createdBy`. |
| `quiz_attempts` | `4` attempts (`att-1..att-4`); `clientAttemptId` undefined | Cast `courseId`, `studentId`, `answers[].questionId` -> ObjectId; omit `clientAttemptId`. **Ambiguity #4 below** on missing `answers[]` fields. |
| `activities` | All `4` `studentId`/`courseId`/`topicId` valid | Cast `studentId`, `courseId` -> ObjectId; ISO `createdAt` -> `Date`. |
| `feedback` | `1` row (`fb-1`) referencing `courseId: c-oops-101`, `studentId: u-student-2`, `targetId: "msg-demo-1"` | `targetId` is a string (`"msg-demo-1"`), `conversations` is empty (`0` rows). `feedbackSchema` accepts string `targetId` cleanly. |
| `notifications` | `2` rows (`notif-1`, `notif-2`) valid `userId`/`courseId`; no `topicId` or `dedupKey` | `topicId` and `dedupKey` are optional on `notificationSchema` (omit `dedupKey` so partial unique `#30` ignores them cleanly). |

---

## 4. Ambiguities & Blocking Transformation Decisions *(Stopped Before Inventing Transforms)*

Per Stage 3A instructions (*"If important mappings or transformations are ambiguous, stop and report the ambiguity rather than inventing transformations"*), migration is paused pending your confirmation on these 5 items (plus the truncated portion of the Stage 3C–3F prompt):

1. **Deterministic Legacy String ID -> Mongo `ObjectId` Strategy:**
   - Source IDs are semantic strings (`"u-teacher-1"`, `"c-oops-101"`, `"mat-oops-1"`, etc.), whereas Stage 1 schemas require `24-hex` `ObjectId`s for `_id` and relational refs (`ADR-007`).
   - *Proposed deterministic transform:* Derive repeatable `24-hex` `ObjectId`s via `sha256("ai-learning:<collection>:<legacyId>").slice(0, 24)` across all collections so re-running migration is 100% idempotent and foreign keys always match cleanly (note: Mongo `id` values will be 24-hex strings rather than `"c-oops-101"`, which also affects `client/` or existing string-ID tests unless deterministic lookup or hex IDs are approved).
2. **`q-oops-5` Sentinel `createdBy: "AI_GENERATOR"`:**
   - `questions` has `q-oops-5` with `"createdBy": "AI_GENERATOR"`, which does not exist in `users` and cannot cast to `Schema.Types.ObjectId`.
   - *Options:* Omit `createdBy` (`undefined`/`null`, permitted by `questionSchema`) for AI-generated seed questions, **or** map it to the course's `teacherId` (`u-teacher-1`).
3. **Seeded `materials.versions[]` Missing Binary Metadata Required by `materialVersionSchema`:**
   - The `5` seed materials in `store-data.json` have NO physical upload files, so `mimeType`, `sizeBytes` (`min: 1`), `storageKey`, and `checksumSha256` are missing.
   - *Options:* Backfill deterministic seed placeholders (e.g. `mimeType` inferred from `fileType`, `sizeBytes = Buffer.byteLength(joinedChunkText) || 1`, `storageKey = "seed/" + materialId + "/v" + version`, `checksumSha256 = sha256(chunkText)`), **or** relax `materialVersionSchema` / skip `material_versions` for seed materials.
4. **Seeded `quizAttempts[].answers[]` Missing Required Snapshot Fields:**
   - `att-1` through `att-4` answers in `store-data.json` contain only `{ questionId, selectedIndex, correctIndex, isCorrect }`, whereas Stage 1 `attemptAnswerSubSchema` requires `topicId`, `prompt`, `options`, `explanation`, `sourceFile`, `sourcePage`.
   - *Options:* Enrich missing snapshot fields during migration by looking up each referenced question (`q-oops-1`..`q-oops-4`, all present in `store-data.json`), **or** relax those fields to optional in `attemptAnswerSubSchema`.
5. **Async Adaptation Scope for Layer 3 + `ingestionAdapters.js` + `ai-assistant-tests`:**
   - Because the Stage 3 prompt text truncated after `#5 STAGE 3C item 8 ("8. Preserve timestamps and relevant metadata")`, please confirm the full scope for **Stage 3D–3F**: converting Layer 3 services/routes/workers to `async`/`await`, updating `courseService`/`analyticsService`/`recommendationService` for canonical `unitId`/`topicId`/`prerequisiteTopicIds[]` (or keeping dual-compatible accessors), implementing `MongoRetrievalAdapter` (`chunks.searchByCourseText`), and running controlled development cutover (`PERSISTENCE_DRIVER=mongo`).
