# Phase 3 Stage 3C–3H Report — Data Migration, Parity, Async Integration & Local Dev Cutover

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Date:** `2026-12-16T15:07:00+05:30`  
**Target Database:** `ai_personalized_learning` (`127.0.0.1:27018`, replica set `rs0`, `PRIMARY`)  
**Phase Status:** **PHASE 3 COMPLETE — STOPPED BEFORE PHASE 4 (GEMINI INTEGRATION / ATLAS DEPLOYMENT)**

---

## 1. Executive Summary

Stage 3C through Stage 3H completed safely: all **43** source records (+ **5** split `material_versions` = **48** documents across **11** populated collections) were deterministically migrated from the verified timestamped LocalStore backup into MongoDB (`ai_personalized_learning`), parity checked with **0 discrepancies**, integrated asynchronously across Layers 2–4 & workers, verified end-to-end across two full backend OS process restarts with `PERSISTENCE_DRIVER=mongo` in development `server/.env`, and backed by a tested rollback procedure to `PERSISTENCE_DRIVER=local`.

---

## 2. Approved Schema Amendments & Data Transformations Applied

1. **Decision 1 — Deterministic Legacy ID Mapping ([deterministicIds.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/migrations/deterministicIds.js)):**
   - Formula `SHA-256("ai-learning:" + collectionName + ":" + legacyId).slice(0, 24)` maps every legacy record consistently with hash-collision detection before insert.
   - Durable artifact created: [phase-3-id-mapping.json](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-3-id-mapping.json) (`48` mapped IDs, `collisionCheckPassed: true`).
2. **Decision 2 — `q-oops-5` Sentinel `createdBy: "AI_GENERATOR"`:**
   - Mapped to `null` (omitted) in `questions` without attributing false human authorship; preserved in migration audit metadata.
3. **Decision 3 — Metadata-Only Seed Material Versions ([materialAndIngestionModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/materialAndIngestionModels.js)):**
   - Added `sourceKind: "upload" | "legacy_seed_without_binary"` (immutable) and `storageStatus: "available" | "missing"`.
   - All `5` migrated seed versions use `sourceKind: "legacy_seed_without_binary"` and `storageStatus: "missing"` with `mimeType: null`, `sizeBytes: null`, `storageKey: null`, `checksumSha256: null` (zero fabricated metadata); normal `"upload"` rows enforce strict metadata validation.
4. **Decision 4 — Incomplete Historical Quiz Answer Snapshots ([quizAndAssessmentModels.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/models/quizAndAssessmentModels.js)):**
   - Added `snapshotStatus: "complete" | "legacy_incomplete"` on `attemptAnswerSubSchema`.
   - Legacy attempts `att-1`–`att-4` preserve `questionId`, `selectedIndex`, `correctIndex`, `isCorrect`, and `submittedAt` with `snapshotStatus: "legacy_incomplete"` and zero reconstructed `prompt`/`options`/`explanation`/`sourcePage`; new quiz submissions strictly require complete 4-option snapshots.

---

## 3. Migration, Idempotency & Data Parity Results (Stages 3C–3D)

- **Backup Source Verified:** `server/backups/store-data.2026-12-16T09-21-44-923Z.bak.json` (`22,623` bytes, gitignored, SHA-256 `a0e098bc80763a60e766dc7ef2b9df08749bdae28bba71eb1e329adf4ab14a59`).
- **Migration Utility:** [migrateLocalBackupToMongo.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/migrations/migrateLocalBackupToMongo.js)
  - Initial run: `48` documents inserted across `11` collections (`5` users, `3` courses, `4` enrolments, `5` materials, `5` material_versions, `9` material_chunks, `6` questions, `4` quiz_attempts, `4` activities, `1` feedback, `2` notifications); `0` created in `ingestion_jobs`, `conversations`, `messages`, `mastery_records`, `recommendations`, `audit_logs`.
  - Repeatability re-run: `0` inserted across all `17` collections (every baseline row skipped cleanly).
- **Parity Report:** [verifyMigrationParity.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/repositories/mongo/migrations/verifyMigrationParity.js) -> [phase-3-parity-report.json](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-3-parity-report.json) (`parityPassed: true`, `discrepancyCount: 0`, all 4 legacy exceptions verified).
- **Manifest:** [phase-3-migration-manifest.json](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-3-migration-manifest.json).

---

## 4. Asynchronous Integration, `MongoRetrievalAdapter` & Cutover Verification (Stages 3E–3H)

- **Async Layer 2–4 & Worker Adaptation:** Converted all Layer 3 services, `authMiddleware`, Express route handlers, `ingestionOrchestrator`, and `ingestionWorker` to `async`/`await` while maintaining `LocalStore` compatibility and fixing Layer 3 `auditLogs.create` custom string IDs to let Mongo generate `ObjectId`s under `"mongo"`.
- **Layer 4 Storage & Retrieval Adapters:**
  - [mongoIngestionAdapters.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/adapters/mongoIngestionAdapters.js): Repository-backed `MongoRetrievalAdapter` & `indexAdapter` enforcing `courseId` isolation, `active === true && approved === true`, and unified scoring (`scoreCourseChunks` in [textUtils.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/adapters/textUtils.js)).
  - [fileStorageAdapter.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/config/adapters/fileStorageAdapter.js): External upload storage (`FILE_STORAGE_DIR` / test memory map) separating uploaded payloads from MongoDB BSON `ingestion_jobs`.
- **Course DTO Compatibility:** `toPlainCourseDto` preserves canonical `unitId`/`topicId`/`prerequisiteTopicIds[]` in MongoDB while exposing backward-compatible `id` aliases for existing UI components.
- **Controlled Local Development Cutover (`PERSISTENCE_DRIVER=mongo` in untracked `server/.env`):**
  - Spawned `node server/src/server.js` (PID #1, port `5056`): logged `[MongoDB] ReplicaSet=rs0 Primary=127.0.0.1:27018 Driver=mongo`, `/api/health` returned `persistenceDriver: "mongo"`, migrated user login + course reads (`CS201`, `CS302`, `CS304`) succeeded, registered a new user (`6b225b5b7d35b8bbdb32bf16`).
  - Stopped server cleanly and launched fresh OS process `node server/src/server.js` (PID #2, port `5057`): `/api/health` reported `persistenceDriver: "mongo"`, newly registered user login returned `HTTP 200` (data survived process restart), then temporary probe user was cleaned up cleanly.
- **Rollback Procedure Prepared:** Documented in [phase-3-rollback-procedure.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-3-rollback-procedure.md) and tested cleanly with `LocalStore` intact (`store-data.json` SHA-256 matches verified backup).

---

## 5. Final Regression Test Results *(After Final Edits)*

| Suite / Check | Outcome | Observed Evidence |
|---|---|---|
| `node --test server/test/*.test.js` | **`PASS`** | **32 / 32 passed**, `0` failed, `0` skipped, **0 warnings** (includes `24` baseline/Phase 2/connection + `3` Stage 1 + `3` Stage 2 + `2` Stage 3 migration/parity/full-Mongo-E2E tests in [phase3-stage3-cutover.test.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/test/phase3-stage3-cutover.test.js)). |
| `node ai-assistant-tests/ai-assistant-tests/ai-assistant.test.js` | **`PASS`** *(Adapter Harness)* | **80 / 80 passed**, `0` failed. |
| `npm.cmd --prefix client run build` | **`PASS`** | Vite built cleanly in `1.58s`; `CLIENT_SECRET_MATCHES=0` in `client/dist/assets/*.js`. |
| `verifyMigrationParity.js` | **`PASS`** | `parityPassed: true`, `discrepancyCount: 0`. |
| Conditional TTL Index Count | **`PASS`** | `LIVE_TTL_INDEX_COUNT=0` (`#20` & `#32` remain deferred pending `SG-16`). |
| Lab 4 Protected Files (`git diff`) | **`PASS`** | `LAB4_DIFF_LINES=0` (`ingestionService.js` & `assistantService.js` untouched). |
| PatentFind Isolation (`27017`) | **`PASS`** | Windows `MongoDB` service (`27017`) `Running` and untouched. |

---

## 6. Unresolved Items & Phase 4 Gate

- **Unresolved Policy Items Preserved:** `SG-06` (`ADR-010` Admin course-access governance), `SG-16` (`ADR-017` retention/TTL `#20` & `#32` and cloud Atlas PII consent), `SG-03` final upload limits, and `SG-18` provisional academic scale targets.
- **Deferred Beyond Phase 3:** Google Gemini API integration and MongoDB Atlas staging/production rollout remain deferred to **Phase 4** awaiting explicit approval.
- **STOPPED** at Phase 3 completion gate.
