# Phase 3 Readiness Checklist — MongoDB & Mongoose Integration Gate

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Baseline:** Phase 2 Hardening Complete (`20/20` server HTTP/unit tests + `80/80` TDR tests + Vite prod build `PASS`)  
**Phase Status:** **READY FOR APPROVAL REVIEW — DO NOT CONNECT MONGODB OR INSTALL MONGOOSE YET**

---

## 1. Remaining Phase 2 Issues & Non-Goals Entering Phase 3

1. **`UNRESOLVED` `Admin` Course-Access Scope (`SG-06` / `ADR-010`):**
   - `courseService.assertCourseAccess` currently preserves existing `Admin` platform access pending stakeholder clarification (Option B recommended: governance/metadata/audit logs only, `403` on private student chats/grades unless explicitly assigned).
2. **`LocalStore` Concurrency & Storage Location (`store.js`):**
   - `DATA_FILE` still resides inside `server/src/config/store-data.json` (gitignored). Phase 3 moves production/dev persistence to MongoDB while keeping `LocalStore` (`persistToDisk: false`) for DB-free unit tests.
3. **Browser Interactive UI E2E Tests (`NOT RUN`):**
   - Vite production compilation passed (`0` leaked demo credentials), but Playwright / React Testing Library interactive browser tests (`LoginPage`, `AdminPanel`, `CourseMaterialsPanel`, `CourseChatbot`, `QuizWorkspace`) remain for Phase 4 QA.
4. **External Integrations Strictly Deferred Beyond Phase 3 Persistence PR:**
   - Google Gemini LLM SDK integration remains behind Layer 4 `llmAdapter` (`DEFERRED` until `SG-16` PII consent & Phase 4 authorization).
   - Binary compressed PDF/DOCX/PPTX & real OCR engines remain stubbed (`SG-04` `UNRESOLVED`).

---

## 2. Required Stakeholder Approvals Before Coding Phase 3

| Decision ID | Summary of Decision Requiring Explicit Sign-Off | Current Status | Blocking Impact on Phase 3 |
|---|---|---|---|
| **ADR-007** | MongoDB + Mongoose behind Layer 4 `server/src/config/repositories/mongo/` interfaces (keeping `LocalStore` for `NODE_ENV=test`) | **`PROPOSED`** | Authorizes adding `mongoose` dependency (`AFM-1` transition) & schemas. |
| **ADR-008** | Hybrid Hosting Strategy (**Option C**): Local MongoDB (`rs0`) for dev + MongoDB Atlas for staging/prod via `MONGO_URI` | **`PROPOSED`** | Defines connection configuration and dev/prod environment topology. |
| **ADR-011** | Immutable `material_versions` + transactional chunk deactivation + `{ materialId, version }` preserved on historical citations/attempts (`SG-05`) | **`PROPOSED`** | Locks schema & transaction boundaries for material updates. |
| **ADR-012** | External binary file storage in `FILE_STORAGE_DIR` (UUID `storageKey`, outside MongoDB) (`SG-03`, `SEC-03`) | **`PROPOSED`** | Determines upload disk adapter vs GridFS before implementing material repo. |
| **ADR-017** / **SG-16** | Privacy notice, Teacher visibility of enrolled student grades (`FR-23`), Admin exclusion from private student chats/grades, & retention TTL policy | **`UNRESOLVED`** / **`CONDITIONAL`** | Controls whether single-field `{ createdAt: 1 }` `365d` TTL indexes on `messages` (`#20`) and `audit_logs` (`#32`) are enabled AND grants cloud Atlas PII storage clearance. |

---

## 3. Infrastructure Prerequisites (Local Replica Set & MongoDB Atlas)

### 3.1 Local Development MongoDB (`--replSet rs0`)
- Multi-document ACID transactions (needed for quiz submission + mastery update, material version activation + chunk swap, and feedback correction + question rejection) **require a MongoDB replica set**. A standalone single `mongod` instance throws runtime transaction errors.
- Local setup must start `mongod --replSet rs0` and run `rs.initiate()` once during environment initialization so local transactions behave identically to Atlas.
- Required local env var names *(never commit values)*: `MONGO_URI`, `MONGO_DB_NAME`, `AUTH_SECRET` (`>= 32` chars), `FILE_STORAGE_DIR`, `CORS_ORIGIN`, `PERSISTENCE_DRIVER` (`local` vs `mongo`).

### 3.2 MongoDB Atlas Staging / Production Configuration
- Provision Atlas M0/dedicated cluster in an approved region (`SG-16` compliance).
- Configure TLS-enforced SRV `MONGO_URI`, IP allowlist/VPC peering, and a **least-privilege DB user** scoped strictly to `MONGO_DB_NAME` (`readWrite` only — never Atlas admin/root credentials in app env).
- Confirm automated snapshots (`M10+`) or scheduled `mongodump` backup policy (`ADR-008`).

---

## 4. Schema & Index Baseline (17 Collections & 33 Documented Indexes)

### 4.1 17 Approved-in-Principle Physical Collections (`PROPOSED` Pending `ADR-007` Sign-Off)
1. `users` · 2. `courses` *(embeds `units[].topics[]` with `_id: false`, canonical `unitId`, `topicId`, `prerequisiteTopicIds[]`)* · 3. `enrolments` · 4. `materials` · 5. `material_versions` · 6. `material_chunks` · 7. `ingestion_jobs` · 8. `conversations` · 9. `messages` · 10. `questions` · 11. `quiz_attempts` *(embeds bounded immutable `answers[]`)* · 12. `activities` · 13. `mastery_records` · 14. `recommendations` · 15. `notifications` · 16. `feedback` · 17. `audit_logs`.

### 4.2 33 Documented Candidate Indexes ([database-index-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-index-strategy.md))
- **31 `PROPOSED` Indexes:** Unique constraints (`users.email`, `courses.code`, `enrolments(courseId, studentId)`, `material_versions(materialId, version)`, `material_chunks.chunkId`, `conversations(courseId, studentId)`, sparse `quiz_attempts(studentId, courseId, clientAttemptId)`, `mastery_records(courseId, studentId, topicId)`, sparse `notifications.dedupKey`), course-scoped query indexes, and course-prefixed text index **`#14`** (`{ courseId: 1, text: "text", fileName: "text" }`, advisory pruning only — never security enforcement).
- **2 `CONDITIONAL` Single-Field Date TTL Indexes:** `messages` Index `#20` (`{ createdAt: 1 }`) and `audit_logs` Index `#32` (`{ createdAt: 1 }`) with optional `expireAfterSeconds: 31536000` (`365d`) — **activated ONLY if `SG-16` / `ADR-017` is approved**; `activities`, `quiz_attempts`, `mastery_records`, and `recommendations` carry **zero TTL**.

---

## 5. Data Migration Risks, Backup & Rollback Strategy

| Risk | Mitigation |
|---|---|
| **Legacy ID Schema Mismatch (`id` vs `unitId`/`topicId`)** | One-time migration mapper (`database-migration-strategy.md` Step 3) translates `units[].id` → `unitId`, `topics[].id` → `topicId`, and `prerequisiteTopicId` → `prerequisiteTopicIds[]` consistently across Mongo & API DTOs. |
| **Mongo `$text` vs JS Token Ranking Drift** | Run all 80 TDR assistant tests against `MongoRetrievalAdapter` before cutover (`ADR-004`). |
| **Partial Write / Crash During Migration** | Upsert idempotently in foreign-key dependency order (`users` → `courses` → `enrolments` → ... → `audit_logs`), reconcile counts & sample checksums before switching `PERSISTENCE_DRIVER=mongo`. |
| **Orphaned Upload Files vs DB Failure** | Persist uploaded binaries via `fileStorageAdapter` to `FILE_STORAGE_DIR` (UUID `storageKey`) after validation, and delete temp file cleanly if metadata transaction aborts. |

- **Backup & Rollback Plan:**
  1. Archive timestamped pre-cutover copy of `server/src/config/store-data.json` before running migration.
  2. Capture Mongo pre/post-migration snapshot via `mongodump --uri="$MONGO_URI" --out=backup-YYYYMMDD`.
  3. Rehearse restore with `mongorestore --uri="$MONGO_URI" backup-YYYYMMDD` in staging/dev.
  4. **Rollback Trigger:** If any parity or isolation regression occurs after cutover before production divergence, revert `PERSISTENCE_DRIVER=local` against the pre-cutover `store-data.json` archive while preserving diagnostic logs.

---

## 6. Security & Course-Isolation Tests Required After Migration *(Mandatory Phase 3 Exit Gate)*

Every control verified on `LocalStore` in Phase 2 MUST be re-verified against live Mongoose repositories & real HTTP routes before closing Phase 3:
1. **Contract Parity Suite:** Run identical repository contract tests against both `LocalRepositories` and `MongoRepositories` verifying identical DTO shapes, `courseId` requirements (`ValidationError` on missing `courseId`), and unique-key `11000` → `409 ConflictError` mapping.
2. **Cross-Course Isolation Suite (`ADR-003`):** Verify Student/Teacher cross-course denial (`403`) on live Mongo queries across materials, `$text` chunk retrieval (`material_chunks`), conversations/messages, questions, quiz attempts (`quiz_attempts`), mastery records, recommendations, and feedback.
3. **Transaction & Idempotency Tests:**
   - Duplicate `clientAttemptId` triggers Mongo sparse unique index → `409 ConflictError` without creating duplicate `QUIZ_ATTEMPT` activity or double-updating `mastery_records`.
   - Material `v2` ingestion runs inside transaction, atomically marking `v1` chunks `active: false` while leaving `v1` `material_versions` and historical quiz/chat citations traceable.
   - Worker job recovery tests: simulated crash leaves `PROCESSING` job recoverable cleanly on startup with zero duplicate chunks.
4. **Full Security & Baseline Regression:** Re-run ALL **`20+`** HTTP/architecture server tests + **`80`** AI TDR cases against MongoDB repositories, plus `503 InfrastructureError` masking test when MongoDB is disconnected.

---

## 7. Sign-Off Gate & Phase 3 Execution Progress

- [x] Phase 2 technical controls, remaining HTTP tests, and repository `courseId` hardening verified (`20/20` server + `80/80` TDR + client build `PASS`).
- [x] Local MongoDB `9.0.4` `rs0` replica set (`127.0.0.1:27018`), Mongoose `9.13.6` connection module (`mongoConnection.js`), and Stage 1 **17 collection schemas + 31 non-TTL indexes** implemented & verified (`27/27` server tests `PASS`; `0` TTL indexes active).
- [x] Stage 2 **17 MongoDB Layer 4 Repositories, Repository Factory (`PERSISTENCE_DRIVER=local` default), Error Translation & Replica-Set Transactions** implemented & verified (`30/30` server + `80/80` TDR + client build `PASS`).
- [x] Stage 3 **Pre-Migration Audit, Verified Backup, Deterministic Migration (`48` docs across `11` collections, `0` failed), Parity Check (`discrepancyCount: 0`), Async Layer 2–4 & `MongoRetrievalAdapter`, Rollback Plan, & Local Dev Cutover (`PERSISTENCE_DRIVER=mongo`)** complete & verified (`32/32` server + `80/80` TDR + client build `PASS`).
- [ ] Phase 4 / Policy Sign-Offs: Approvals for **`ADR-017` / `SG-16`** retention TTL & Atlas PII consent, unresolved **`SG-06` Admin boundary**, **`SG-03`** final upload limits, **`SG-18`** scale targets, and Gemini integration before production/Atlas rollout.
