# Architecture Decision Records (`ADR-001` to `ADR-017`)

**Convention Note:** `ADR-001` through `ADR-005` originate from **Lab 3 Part D** and retain their exact recorded statuses (`Selected by team; detailed confirmation pending` / `Proposed — team approval required`). New decisions extend the register as **`ADR-006` through `ADR-017`** using standardized statuses: **`APPROVED`**, **`PROPOSED`**, **`UNRESOLVED`**, or **`CONDITIONAL`**. None of the new `ADR-006`–`ADR-017` items are marked approved.

---

## Existing Lab 3 ADRs (Preserved — Do Not Overwrite)

| ADR ID | Title | Lab 3 Status | Summary & Audit Notes |
|---|---|---|---|
| **ADR-001** | Layered modular application structure | `Selected by team (final architecture); detailed confirmation pending` | 5-layer downward dependency model + workers calling L3 only. Phase 0 found L2/Worker layer-skipping (`ADR-006` defines remediation). |
| **ADR-002** | Background ingestion with explicit lifecycle states | `Proposed — team approval required` | Async extraction/OCR/indexing with `PENDING`/`INDEXED`/`FAILED` and retry safety. Extended by `ADR-011` & `ADR-014`. |
| **ADR-003** | Course and role authorization at service and data boundaries | `Proposed — team approval required` | Centralized auth/RBAC in L2 and `courseId` filter in L4. Extended by `ADR-010` & `ADR-015`. |
| **ADR-004** | AI services behind replaceable adapters | `Proposed — team approval required` | LLM, OCR, retrieval, extractor isolated behind L4 adapters. Extended by `ADR-013`. |
| **ADR-005** | Centralized mastery, adaptive and recommendation rules | `Proposed — team approval required` | Single ownership in `analytics` & `recommendations` with versioned formula (`SG-09`–`SG-11`). |

---

## New Phase 1 ADRs (`PROPOSED — PENDING APPROVAL`)

### ADR-006 — Strict Layer-Boundary Enforcement & Refactoring
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** Phase 0 identified L2 (`authMiddleware.js`, `assistantRoutes.js`, `materialRoutes.js`) and `ingestionWorker.js` bypassing Layer 3 to query/mutate `adapters.repos`, plus mixed repositories/adapters in `adapters.js`.
- **Problem:** Layer skipping scatters domain invariants and makes swapping persistence (`store.js` → MongoDB) fragile.
- **Decision Options:** (A) Leave current direct `repos` calls in routes/workers; (B) Enforce strict L2→L3→L4 and Worker→L3 boundaries by adding orchestrator methods around Lab 4's verbatim services and separating repositories from integration adapters inside Lab 3's approved `config/` directory.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Restores `ADR-001` compliance without modifying Lab 4's 5 verified function signatures.
- **Alternatives Rejected:** Option A (violates `ADR-001` and `ADR-002`).
- **Consequences:** Slight boilerplate increase in L3 orchestrator wrappers; cleaner testability and painless MongoDB swap.
- **Security Implications:** Centralizes authorization and activity tracking inside L3.
- **Implementation Impact:** Refactor `authMiddleware.js`, `assistantRoutes.js`, `materialRoutes.js`, `quizRoutes.js`, `ingestionWorker.js`, `adapters.js`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `ADR-001`, `FR-01`–`FR-24`.

### ADR-007 — MongoDB with Mongoose as Primary Persistence Engine
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** Current `LocalStore` + `store-data.json` blocks the event loop with synchronous whole-file writes, lacks unique indexes, and risks corruption under concurrency.
- **Problem:** Need durable, indexed, schema-validated persistence supporting concurrent users and atomic multi-document updates across the validated **17 physical collections** (using canonical `unitId` & `topicId` + Layer 4 mappers for legacy `id`).
- **Decision Options:** (A) Keep JSON file store; (B) PostgreSQL + Prisma/Sequelize; (C) MongoDB + Mongoose behind Layer 4 repository interfaces (`server/src/config/repositories/mongo/`).
- **Selected Recommendation:** **Option C** (MongoDB + Mongoose behind L4 repositories; keep `LocalStore` adapter for zero-DB unit tests).
- **Rationale:** Matches team proposal, handles nested course/attempt documents naturally, enforces unique/compound `courseId` indexes, and stays isolated behind L4 (`ADR-004`).
- **Alternatives Rejected:** Option A (unsafe for concurrency/scale); Option B (diverges from proposed MongoDB direction).
- **Consequences:** Adds `mongoose` dependency in Phase 3/4; requires replica set for transactions; allows up to `2` transient driver/transaction retries (`200 ms`, `600 ms`) while failing fast on `11000` duplicate keys (`409`) and `ValidationError` (`400`).
- **Security Implications:** Enables field projections (excluding `passwordHash`), TLS, and encryption at rest.
- **Implementation Impact:** New `server/src/config/repositories/mongo/*` + `server/src/config/mongoConnection.js` (honoring Lab 3 B3 directory layout).
- **Approval Required:** Team & instructor approval (`AFM-1` transition approval).
- **Related Requirements / Gaps:** `SG-17`, `SG-18`, `AD-04`.

### ADR-008 — Hybrid Database Hosting Strategy (Local Dev + MongoDB Atlas Staging/Prod)
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** Team needs convenient offline/local development alongside reliable cloud hosting for evaluation/production.
- **Problem:** Atlas-only breaks offline work; Local-only complicates shared deployment and automated backups.
- **Decision Options:** (A) Atlas only; (B) Local MongoDB only; (C) Local MongoDB (`rs0`) for development + MongoDB Atlas for staging/production switched via `MONGO_URI`.
- **Selected Recommendation:** **Option C**.
- **Rationale:** Decouples developer machines from cloud connectivity while keeping identical MongoDB semantics via `MONGO_URI`.
- **Alternatives Rejected:** Options A and B (less flexible for student team workflows).
- **Consequences:** Local devs must initialize single-node replica set (`rs0`) if testing transactions locally.
- **Security Implications:** Atlas requires TLS, IP allowlist, least-privilege DB user, and `SG-16` privacy approval.
- **Implementation Impact:** `.env.example` documenting `MONGO_URI` & `MONGO_DB_NAME`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `SG-16`, `SG-18`.

### ADR-009 — Dedicated Layer 4 Repository Pattern Separated from Integration Adapters Inside Lab 3 B3 Folders
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** `server/src/config/adapters.js` currently mixes 12 persistence `repos` with AI/OCR/extraction adapters and exposes raw `store`. Meanwhile, Lab 3 Section B3 strictly defines top-level `server/src/` directories as `config/`, `models/`, `middleware/`, `modules/`, and `workers/`.
- **Problem:** Mixing persistence and external AI adapters makes testing and MongoDB migration fragile, yet creating unapproved top-level `server/src/repositories/` or `server/src/adapters/` directories conflicts with Lab 3 Section B3.
- **Decision Options:** (A) Keep combined `adapters.js`; (B) Separate repositories and integration adapters cleanly **inside Lab 3's approved `config/` tree** (`server/src/config/repositories/` and `server/src/config/adapters/`, with thin `config/adapters.js` composition root); (C) Amend Lab 3 Section B3 to authorize top-level `server/src/repositories/` and `server/src/adapters/`.
- **Selected Recommendation:** **Option B** (zero top-level B3 folder violation while achieving 100% repository/adapter decoupling and canonical DTO mapping).
- **Rationale:** Clean separation of concerns; allows swapping `LocalStore` → `MongoDB` without touching AI/OCR adapters and preserves Lab 3 Section B3 folders unless Option C is ratified.
- **Alternatives Rejected:** Option A (monolithic Layer 4 file).
- **Consequences:** Nested subfolders under `server/src/config/`; zero extra top-level directories in `server/src/`.
- **Security Implications:** Prevents raw `store` or Mongoose documents from leaking into Layer 2/3.
- **Implementation Impact:** Split `server/src/config/adapters.js` into `server/src/config/repositories/` and `server/src/config/adapters/`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `ADR-001`, `ADR-004`, `SG-18`.

### ADR-010 — Course-Level Data Isolation & Explicit Admin Boundary
- **Status:** `UNRESOLVED` *(Admin Governance Boundary Clarification Required; Core Course Isolation `APPROVED` via `ADR-003`)*
- **Context:** `ADR-003` mandates course isolation, verified for Students/Teachers, but `courseService.js:20-26` lets Admins bypass `requireTeacherOwnership` across all courses.
- **Problem:** Unbounded Admin bypass violates least privilege (`SG-16`).
- **Decision Options:** (A) Admin accesses all course data unrestricted; (B) Enforce `courseId` on all L4 queries AND restrict Admin to account/role/metadata/audit operations (no private student chats or teacher-only content changes unless assigned).
- **Selected Recommendation:** **Option B**.
- **Rationale:** Protects student/teacher privacy (`AD-03`) while empowering Admin governance (`FR-01`, `FR-02`).
- **Alternatives Rejected:** Option A (excessive privilege).
- **Consequences:** `assertCourseAccess` must explicitly differentiate metadata access from academic content/analytics access.
- **Security Implications:** Mitigates `SEC-07` privilege overreach.
- **Implementation Impact:** Update `courseService.assertCourseAccess` and L4 repository query signatures.
- **Approval Required:** Team/faculty approval (`SG-06`, `SG-16`).
- **Related Requirements / Gaps:** `FR-02`, `FR-03`, `SG-06`, `SG-16`.

### ADR-011 — Immutable Material Versioning & Traceable Historical Citations
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** Re-uploading a file updates `version` and deactivates older chunks (`adapters.js:158-162`), while historical chat/quiz records need stable citations (`SG-05`).
- **Problem:** Deleting or mutating old version records breaks auditability of past quiz explanations and chat logs.
- **Decision Options:** (A) Overwrite material record in place; (B) Separate immutable `material_versions` collection + atomic deactivation of superseded `material_chunks` + store `{ fileName, pageNumber, materialId, materialVersion }` on saved messages and quiz answers.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Preserves Lab 4 runtime output shapes while ensuring complete historical traceability (`AD-02`, `AD-04`, `FM-04`).
- **Alternatives Rejected:** Option A (loses version audit trail).
- **Consequences:** Slightly more storage for version metadata; clean historical auditability.
- **Security Implications:** Prevents stale/hidden content from appearing in active RAG retrieval.
- **Implementation Impact:** `material_versions` collection + transaction on activation.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `FR-06`, `FR-10`, `FR-15`, `SG-05`.

### ADR-012 — External Binary File Storage Outside MongoDB
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** Uploaded PDF/DOCX/PPTX/TXT files up to 20 MB (`SG-03`) exceed MongoDB's 16 MB BSON document limit.
- **Problem:** Storing raw binary files in MongoDB documents causes bloat, OOM risks, and BSON limit failures.
- **Decision Options:** (A) Embed base64 buffers in MongoDB documents; (B) MongoDB GridFS; (C) Store binary files externally via Layer 4 `fileStorageAdapter` (`FILE_STORAGE_DIR` using UUID `storageKey`), storing only metadata & `storageKey` in `material_versions`.
- **Selected Recommendation:** **Option C** (with GridFS/S3 swappable later behind `fileStorageAdapter`).
- **Rationale:** Simplest high-performance design avoiding BSON limits and filesystem path traversal (`SEC-03`).
- **Alternatives Rejected:** Option A (fails >16 MB); Option B (unnecessary complexity unless multi-node shared filesystem unavailable).
- **Consequences:** Requires backing up `FILE_STORAGE_DIR` alongside MongoDB and sweeping orphaned files on failed uploads.
- **Security Implications:** UUID `storageKey` prevents path traversal from user-supplied `originalname`; requires magic-byte validation prior to disk write.
- **Implementation Impact:** New Layer 4 `fileStorageAdapter` + `FILE_STORAGE_DIR` env var.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `FR-05`, `SG-03`, `SEC-03`.

### ADR-013 — Standardized AI, Extraction & OCR Adapter Contracts with Security Guardrails
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** Production `assistantRoutes.js` lacks guards present in `real-adapter.js` (`INJECTION_Q`, `maxQuestionChars`, `0.60` relevance threshold, conflict detection), and binary PDF/DOCX/PPTX/OCR extraction is stubbed.
- **Problem:** Test adapter behaviour diverges from production HTTP routes, and future external AI/OCR/DB calls need distinct timeout, sanitization, and retry boundaries rather than ad-hoc retries.
- **Decision Options:** (A) Keep guards only in `real-adapter.js`; (B) Enforce `INJECTION_Q`, length bounds, configurable relevance (`0.60` `SG-01`), upload limits (`20 MB`/`200 pages` `SG-03`), timeout (`8000 ms` `SG-02`), and separate adapter retry policies (`<= 2` OCR transient I/O retries `500 ms`/`1500 ms`; `0` retries for deterministic validation errors & interactive AI Q&A timeouts; `<= 1` batch MCQ retry) inside Layer 3/4, keeping Lab 4's 5 functions verbatim.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Ensures 80-case TDR assurances hold on real HTTP endpoints (`AD-01`, `AD-07`) while bounding latency and preventing wasted retries on deterministic errors.
- **Alternatives Rejected:** Option A (leaves production API unprotected).
- **Consequences:** Minor updates to `assistantWorkflowService` and `config/adapters/*`; zero changes to verbatim Lab 4 files.
- **Security Implications:** Mitigates `SEC-04` prompt injection and upstream timeout DoS.
- **Implementation Impact:** `assistantWorkflowService`, `config/adapters/llmAdapter`, `config/adapters/retrievalAdapter`, `config/adapters/ocrAdapter`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `FR-07`–`FR-12`, `SG-01`–`SG-04`, `SEC-04`.

### ADR-014 — Persistent DB-Backed Worker Queue, Backoff Retries & Dead-Letter Handling
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** `ingestionWorker.js` uses volatile `setTimeout`, mutates `repos` directly, swallows `.catch(() => {})` (`line 90`), and runs `maxRetries: 2` immediate recursion (`line 66`).
- **Problem:** Process crashes lose pending jobs and swallowed errors hide failures (`FM-09`); worker crash recovery must be decoupled from adapter-level OCR retries (`ADR-013`).
- **Decision Options:** (A) Introduce Redis + BullMQ; (B) Use MongoDB `ingestion_jobs` collection with atomic `findOneAndUpdate` claims, startup recovery sweep for stale `PROCESSING` jobs (`lockedAt > 120s`), worker queue `maxRetries: 3` with persisted exponential backoff (`nextRunAt`: `1s, 5s, 15s`) for unexpected/recoverable failures, immediate terminal `FAILED` for non-retryable validation errors, and Layer 3 orchestration.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Delivers durable, idempotent, retry-safe workers (`AD-08`) without introducing unapproved Redis broker infrastructure (`AFM-1`).
- **Alternatives Rejected:** Option A (violates `AFM-1` unless Redis approved).
- **Consequences:** Polling/trigger latency of ~1–2s (acceptable for async ingestion `AD-06`).
- **Security Implications:** Prevents silent ingestion corruption or unlogged crashes.
- **Implementation Impact:** `ingestion_jobs` repo + Layer 3 `ingestionOrchestrator` + `workers/ingestionWorker.js`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `FR-07`, `SG-04`, `SG-17`, `FM-09`.

### ADR-015 — Hardened Authentication, Student-Only Self-Registration & Token Revocation
- **Status:** `PROPOSED` *(Local Hardening)* / `UNRESOLVED` *(Institutional SSO Scope — `SG-15`)*
- **Context:** `POST /api/auth/register` currently permits `Admin`/`Teacher` self-registration (`SEC-01`), uses hardcoded `AUTH_SECRET` fallback (`SEC-02`), and lacks token revocation.
- **Problem:** Critical privilege escalation and session-forgery vulnerabilities.
- **Decision Options:** (A) Keep open registration; (B) Student-only public registration, Admin-provisioned `Teacher`/`Admin` accounts, mandatory `AUTH_SECRET`, password policy `>= 8` chars, and `tokenVersion`-based revocation + rate limiting.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Fixes `SEC-01`, `SEC-02`, and `SEC-08` while keeping a clean Layer 4 interface for future SSO (`SG-15`).
- **Alternatives Rejected:** Option A (critical vulnerability).
- **Consequences:** Requires `AUTH_SECRET` in `.env` for non-test startup and `POST /api/auth/logout`.
- **Security Implications:** Eliminates unauthenticated privilege escalation & token forgery.
- **Implementation Impact:** `authService.js`, `authRoutes.js`, `authMiddleware.js`, `LoginPage.jsx`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `FR-01`, `FR-02`, `SG-15`, `SEC-01`, `SEC-02`, `SEC-08`.

### ADR-016 — Standardized Domain + Infrastructure Error Taxonomy & Security Audit Logging
- **Status:** `PROPOSED` *(Pending Stakeholder Approval)*
- **Context:** `errorHandler.js` lacks `InfrastructureError` (`503`/`504`) and JSON `SyntaxError` (`400`) mappings; routes repeat 33 `try/catch` blocks; `auditLogs` misses failed logins & `403` denials.
- **Problem:** Malformed JSON returns `500`, transient DB/AI/OCR/worker infrastructure failures are indistinguishable from bugs, and security events go unlogged.
- **Decision Options:** (A) Keep current `errorHandler`; (B) Add `InfrastructureError` in `domainErrors.js`, map `SyntaxError` (`400`) & `InfrastructureError` (`503`/`504`), allow up to `2` transient DB transaction retries (`200 ms`, `600 ms`) in Layer 4, mask 5xx messages in prod, adopt `asyncHandler`, and log auth/RBAC failures to `audit_logs`.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Completes Lab 3 `AFM-4` ("define error categories and propagation cleanly").
- **Alternatives Rejected:** Option A (leaves 500 leaks and blind spots).
- **Consequences:** Consistent error envelopes across all endpoints and clean monitoring hooks.
- **Security Implications:** Prevents internal error leakage (`SEC-06`) and improves forensic auditability (`SEC-08`).
- **Implementation Impact:** `domainErrors.js`, `errorHandler.js`, new `asyncHandler.js`, `*Routes.js`, `authService.js`.
- **Approval Required:** Team approval.
- **Related Requirements / Gaps:** `SG-17`, `SEC-06`, `SEC-08`, `AFM-4`.

### ADR-017 — Data Privacy, Individual Grade Visibility & Retention Policy
- **Status:** `UNRESOLVED` *(Privacy Scope Clarification Required)* / `CONDITIONAL` *(TTL Indexes Depend on `SG-16` Approval)*
- **Context:** Conversations, grades, and student PII are stored indefinitely in plaintext JSON (`store-data.json`), and Teachers view struggling students' names/emails/scores (`FR-23`, `SG-16`).
- **Problem:** Undefined retention, third-party LLM privacy notice, and role-visibility rules block compliant production/Atlas deployment; meanwhile, chat/audit expiration must not erase long-term academic analytics (`FR-17`, `FR-18`, `FR-22`).
- **Decision Options:** (A) Indefinite storage, no consent notice; (B) Explicit student consent notice at signup/chat, Teacher access restricted to enrolled students in owned courses, Admin excluded from private student chats/grades, **`CONDITIONAL` single-field `{ createdAt: 1 }` `365d` TTL** exclusively on `messages` & `audit_logs` (zero TTL on `activities`, `quiz_attempts`, `mastery_records`), and PII-free server logs.
- **Selected Recommendation:** **Option B**.
- **Rationale:** Satisfies `FR-23` intervention and multi-semester analytics (`FR-21`/`FR-22`) while bounding PII retention (`SG-16`).
- **Alternatives Rejected:** Option A (unacceptable privacy risk on cloud Atlas).
- **Consequences:** Requires consent UI banner and single-field `{ createdAt: 1 }` TTL indexes **only** after `SG-16` sign-off.
- **Security Implications:** Mitigates `SEC-07` & third-party LLM PII exposure.
- **Implementation Impact:** `LoginPage.jsx`, `CourseChatbot.jsx`, `courseService.js`, conditional MongoDB single-field TTL indexes.
- **Approval Required:** Team & faculty approval (`SG-16`).
- **Related Requirements / Gaps:** `FR-02`, `FR-22`, `FR-23`, `SG-16`, `SEC-07`.
