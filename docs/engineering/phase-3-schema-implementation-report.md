# Phase 3 Stage 1 Report — MongoDB Schemas & Approved Non-TTL Indexes

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Date:** `2026-12-16T14:34:30+05:30`  
**Database Verified:** `ai_personalized_learning` (`127.0.0.1:27018`, replica set `rs0`, `PRIMARY`)  
**Stage Status:** **STAGE 1 COMPLETE — STOPPED BEFORE STAGE 2 (MONGODB REPOSITORIES) & STAGE 3 (MIGRATION / CUTOVER)**

---

## 1. Schemas Implemented (17 Physical Collections in Layer 4)

Organized cleanly inside Layer 4 (`server/src/config/repositories/mongo/models/`) without modifying Lab 3 top-level folders or implementing repositories yet:

| Module File | Models & Exact Collection Names | Embedded / Integrity Highlights |
|---|---|---|
| [modelHelper.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/modelHelper.js) | `compileModel`, `stripFieldsTransform` | Prevents `OverwriteModelError` (`mongoose.models[name]`) and strips sensitive fields cleanly. |
| [authAndCourseModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/authAndCourseModels.js) | `User` (`users`), `Course` (`courses`), `Enrolment` (`enrolments`) | `User`: `passwordHash` `select: false` + `toJSON`/`toObject` transform strip, `tokenVersion` default `1`. `Course`: embeds `units[].topics[]` (`_id: false`) with canonical `unitId`, `topicId`, `prerequisiteTopicIds[]`, unique-`topicId` validator, uppercase regex `code`. |
| [materialAndIngestionModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/materialAndIngestionModels.js) | `Material` (`materials`), `MaterialVersion` (`material_versions`), `MaterialChunk` (`material_chunks`), `IngestionJob` (`ingestion_jobs`) | `MaterialVersion`: `immutable: true` fields + `updateOne`/`findOneAndUpdate`/`updateMany`/`replaceOne` & delete guards blocking immutable overwrites/deletes (`status`/`errorReason` transitions still allowed); `sourceKind` (`"upload"` \| `"legacy_seed_without_binary"`) + `storageStatus` (`"available"` \| `"missing"`) enforce full binary metadata on uploads without hardcoding `SG-03` max limit. |
| [assistantModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/assistantModels.js) | `Conversation` (`conversations`), `Message` (`messages`) | `Message` preserves `{ fileName, pageNumber, materialId, version }` citations (`ADR-011`) with zero duplicate collections. |
| [quizAndAssessmentModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/quizAndAssessmentModels.js) | `Question` (`questions`), `QuizAttempt` (`quiz_attempts`) | `Question`: enforces 4 options & integer `correctIndex` `0..3`. `QuizAttempt`: embeds bounded immutable `answers[]` (`_id: false`) with conditional `snapshotStatus` (`"complete"` \| `"legacy_incomplete"`) requiring full 4-option/source snapshots on new attempts while allowing legacy seed incomplete snapshots. |
| [analyticsAndGovernanceModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/analyticsAndGovernanceModels.js) | `Activity` (`activities`), `MasteryRecord` (`mastery_records`), `Recommendation` (`recommendations`), `Notification` (`notifications`), `Feedback` (`feedback`), `AuditLog` (`audit_logs`) | Append-only timestamps on events/audit logs; `formulaVersion` on `mastery_records`; `dedupKey` & `clientAttemptId` omit `null` defaults. |
| [index.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/index.js) | Registry exporting `ALL_MODELS` (`17`) & `ensureApprovedIndexes()` | Idempotent `Model.createIndexes()` runner; zero TTL activation. |

---

## 2. Indexes Implemented vs. Deferred (`database-index-strategy.md`)

- **31 Approved Non-TTL Indexes Implemented (`LIVE_CUSTOM_INDEXES=31` on `ai_personalized_learning`):**
  - `users`: `#1` `idx_users_email_unique`, `#2` `idx_users_role_active`
  - `courses`: `#3` `idx_courses_code_unique`, `#4` `idx_courses_teacherId`, `#7` `idx_courses_topicId`
  - `enrolments`: `#5` `idx_enrolments_course_student_unique`, `#6` `idx_enrolments_studentId`
  - `materials`: `#8` `idx_materials_course_active_deleted_topic`
  - `material_versions`: `#9` `idx_material_versions_material_version_unique`, `#10` `idx_material_versions_course_material_ver_desc`
  - `material_chunks`: `#11` `idx_material_chunks_chunkId_unique`, `#12` `idx_material_chunks_course_active_approved_topic`, `#13` `idx_material_chunks_material_version`, `#14` `idx_material_chunks_course_text` (`{ courseId: 1, text: "text", fileName: "text" }`)
  - `ingestion_jobs`: `#15` `idx_ingestion_jobs_status_nextRunAt`, `#16` `idx_ingestion_jobs_course_material_version`
  - `conversations`: `#17` `idx_conversations_course_student_unique`
  - `messages`: `#18` `idx_messages_conversation_created_desc`, `#19` `idx_messages_course_student_created_desc`
  - `questions`: `#21` `idx_questions_course_status_topic_diff`
  - `quiz_attempts`: `#22` `idx_quiz_attempts_client_dedup_unique` *(updated to `partialFilterExpression: { clientAttemptId: { $type: "string" } }` after discovering compound sparse collision on `null`)*, `#23` `idx_quiz_attempts_course_student_submitted`, `#24` `idx_quiz_attempts_course_topic_submitted`
  - `activities`: `#25` `idx_activities_course_student_topic_type`, `#26` `idx_activities_course_type_created_desc`
  - `mastery_records`: `#27` `idx_mastery_records_course_student_topic_unique`
  - `recommendations`: `#28` `idx_recommendations_course_student_severity`
  - `notifications`: `#29` `idx_notifications_user_read_created_desc`, `#30` `idx_notifications_dedupKey_unique` *(`partialFilterExpression: { dedupKey: { $type: "string" } }`)*
  - `feedback`: `#31` `idx_feedback_course_status_created_desc`
  - `audit_logs`: `#33` `idx_audit_logs_action_created_desc`
- **2 Conditional Indexes Intentionally Deferred (`0` TTL Indexes Active):**
  - **`#20` (`messages` `{ createdAt: 1 }` TTL)** — Unimplemented because `SG-16` / `ADR-017` retention is `UNRESOLVED`.
  - **`#32` (`audit_logs` `{ createdAt: 1 }` TTL vs plain chronological)** — Unimplemented because `SG-16` / `ADR-017` retention decision is `UNRESOLVED`.

---

## 3. Problem Encountered & Resolved During Testing

- **Compound Sparse Index Defect Caught by Live `rs0` Test:** Initial test run failed with `E11000` on `quiz_attempts` `#22` when inserting a second quiz attempt without `clientAttemptId` for the same student and course. MongoDB only skips compound `sparse: true` entries when *all* indexed fields are absent (`studentId` & `courseId` are always required). Replacing `sparse: true` with `partialFilterExpression: { clientAttemptId: { $type: "string" } }` (and matching `$type: "string"` filter on `notifications` `#30`) resolved the bug and passed live verification.

---

## 4. Unresolved Decisions & Constraints Maintained

- `SG-06` (`ADR-010`): Admin course-access permissions remain `UNRESOLVED` (preserved unchanged).
- `SG-16` (`ADR-017`): Privacy, retention & TTL remain `UNRESOLVED` (zero TTL indexes created; zero production Atlas PII deployment).
- `SG-03`: Upload size limit not hardcoded inside `MaterialVersion` schema.
- `SG-18`: Scale NFR targets provisional.
- Persistence remains `PERSISTENCE_DRIVER=local`; zero `LocalStore` data migrated; zero Mongo repositories created; Google Gemini deferred; Lab 4 verbatim files unchanged (`git diff` exit `0`).

---

## 5. Verification Results *(After Final Edits)*

| Check / Suite | Outcome | Details |
|---|---|---|
| `node --test server/test/*.test.js` | **`PASS`** | **27 / 27 passed** (`0` failed, `0` skipped, `0` warnings; `24` baseline + Phase 2/connection tests + `3` new schema/index unit & live `rs0` tests in [phase3-stage1-schemas.test.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/test/phase3-stage1-schemas.test.js)). |
| Live MongoDB Schema & Index Check (`27018`) | **`PASS`** | Confirmed `CLEAN_COLLECTIONS_COUNT=17` exact collections and `LIVE_CUSTOM_INDEXES=31` custom indexes with `0` `expireAfterSeconds` TTL options. |
| `node ai-assistant-tests/ai-assistant-tests/ai-assistant.test.js` | **`PASS`** *(Adapter Harness)* | **80 / 80 passed**, `0` failed. |
| `npm.cmd --prefix client run build` | **`PASS`** | Vite built cleanly in `1.49s`. |

**STOPPED.** Awaiting explicit authorization to proceed to **Phase 3 — Stage 2 (MongoDB Layer 4 Repositories)**.
