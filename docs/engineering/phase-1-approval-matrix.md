# Phase 1 Consolidated Approval Matrix *(Post-Correction Review)*

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Baseline Commit:** `15f55785b7006fe033e36bfa70084cce0b3dcb01` (`main`)  
**Decision Status Legend:**  
- **`APPROVED`** — Explicitly supported by existing approved project documentation (Lab 3 / Lab 4).  
- **`PROPOSED`** — Recommended technical/design decision; pending stakeholder approval.  
- **`UNRESOLVED`** — Clarification required from faculty/stakeholders before locking design.  
- **`CONDITIONAL`** — Depends on another pending decision (e.g., TTL indexes depend on `SG-16` retention sign-off).  
*(Zero proposed decisions have been marked approved; zero application code, tests, dependencies, or DB configs modified.)*

---

## 1. Consolidated Decision Table (`SG-01` to `SG-18`)

| Gap ID | Title | Current Code / Adapter Behaviour | Recommended Decision | Status |
|---|---|---|---|---|
| **SG-01** | AI answer relevance threshold & grounding quality | Lab 4 grounding/citations enforced; route defaults `0.15` (`assistantRoutes.js:30`) vs TDR `0.60` (`real-adapter.js:47`) | Align API default to configurable **`0.60`** + Layer 4 set-cover scoring | Rules: **`APPROVED`** (Lab 4) / Cutoff `0.60`: **`PROPOSED`** |
| **SG-02** | AI response timeout & latency targets | No timeout in API; TDR assumes `5000 ms` (`real-adapter.js:49`) | `5000 ms` p95 target; configurable **`8000 ms`** upstream abort (`504` `InfrastructureError`), `0` chat timeout retries | **`PROPOSED`** |
| **SG-03** | File upload formats, size & page limits | Formats (`PDF, DOCX, PPTX, TXT`) in Lab 4; API `15 MB`/no page cap vs TDR `20 MB`/`200 pages` | Keep Lab 4 formats; standardize **`20 MB`** and **`200 pages`** | Formats: **`APPROVED`** (Lab 4) / Limits: **`PROPOSED`** |
| **SG-04** | OCR configuration, accuracy & retry policy | Fallback text/ASCII only; worker `maxRetries: 2`, zero-delay recursion | English (`eng`) OCR behind L4 `ocrAdapter`, **`<= 2` transient I/O retries** (`500ms`/`1500ms`), `0` retries for bad magic bytes/`< 20` chars/`> 200` pages | **`UNRESOLVED`** *(OCR engine & languages)* |
| **SG-05** | Material versioning & historical citations | Increments `version`, deactivates old chunks; citations lack `version` in API | Immutable `material_versions`, atomic chunk deactivation, store `{ materialId, version }` on saved citations/questions | **`PROPOSED`** |
| **SG-06** | Course-level data isolation | `assertCourseAccess` & `retrievalAdapter` isolate courses; `Admin` bypasses `requireTeacherOwnership` (`courseService.js:20-26`) | Keep strict Layer 4 `courseId` filter; restrict `Admin` bypass unless assigned | Isolation: **`APPROVED`** (`ADR-003`) / Admin scope: **`UNRESOLVED`** |
| **SG-07** | Topic association for retrieved chunks | `topChunk.topicId || null` in `retrieveCourseContext` (`assistantService.js:57-63`) | Retain Lab 4 highest-scoring chunk `topicId` | **`APPROVED`** *(Lab 4 IR-02)* |
| **SG-08** | Quiz quality, deduplication & repeat avoidance | Excludes exact prompt on generation; static distractors; `slice(0, count)` without shuffle | Exclude correctly answered Qs from last `2` attempts, shuffle, 4 distinct options, `PENDING_REVIEW` gate | **`PROPOSED`** |
| **SG-09** | Adaptive difficulty thresholds | Latest single attempt (`>= 80` hard, `>= 55` medium, `< 55` easy) | Rolling average of last **`2`** topic attempts (`>= 80` hard, `50–79` medium, `< 50` easy, cold start easy) | **`PROPOSED`** |
| **SG-10** | Mastery calculation & thresholds | Linear attempt weight + `±8` trend − `5/doubt` (max `18`), cold start `35/0`, cutoffs `75/50/60` | Fixed weights (`0.70` accuracy + `0.15` trend + `0.15` reads − doubt penalty), `strong >= 75`, `moderate >= 50`, `weak < 50`, `formulaVersion` | **`PROPOSED`** |
| **SG-11** | Prerequisite recommendation logic | Single `prerequisiteTopicId`; dedup drops downstream weak topic (`recommendationService.js:24,87`) | Canonical `topicId` + `prerequisiteTopicIds[]` DAG check; rank unmet prerequisite first **and** preserve weak target topic | **`PROPOSED`** |
| **SG-12** | Class performance alert thresholds & scheduling | `lowRatio >= 0.4` (`< 60%`), no min sample; `createNotification` unused | `minAttempts = 3` (`>= 30%`, min 2) + `lowRatio >= 0.40`; event-driven & scheduled deduplicated alerts | **`UNRESOLVED`** |
| **SG-13** | Teacher analytics filters & export | Course-wide stats + unescaped CSV only; no PDF | Add `topicId`, `fromDate`, `toDate` filters, formula-safe CSV, and PDF report export | **`UNRESOLVED`** |
| **SG-14** | Feedback workflow & response SLA | Basic status queue (`PENDING`/`RESOLVED`/`CORRECTED`/`DISMISSED`); no SLA or student notice | Course teacher owns queue, **`48h`** aging indicator, student notification on review | **`PROPOSED`** |
| **SG-15** | Authentication, token lifetime & SSO | `scrypt` (`>= 6` chars), 24h HMAC with hardcoded fallback, public `Admin`/`Teacher` signup | Student-only public signup, Admin-provisioned staff, mandatory `AUTH_SECRET`, `>= 8` char password, `tokenVersion` revocation; defer SSO | Local hardening: **`PROPOSED`** / SSO scope: **`UNRESOLVED`** |
| **SG-16** | Privacy, personal data & retention | Plaintext JSON indefinitely; Teachers see student names/emails/scores; Admins see all courses | Teacher sees enrolled students in own courses; Admin metadata/governance only; consent notice; **`365d` single-field `{ createdAt: 1 }` TTL** on `messages` & `audit_logs` only (zero TTL on `activities`/`mastery_records`) | Policy: **`UNRESOLVED`** / TTL indexes: **`CONDITIONAL`** |
| **SG-17** | Worker reliability, retries & dead-letter handling | In-memory `setTimeout(..., 50)`, mutates `repos`, swallows `.catch(() => {})`, immediate recursion `maxRetries: 2` | DB-backed `ingestion_jobs`, atomic claim, startup stale recovery (`lockedAt > 120s`), worker `maxRetries: 3` with `1s, 5s, 15s` backoff, terminal `FAILED` logging (distinct from OCR retries) | **`PROPOSED`** |
| **SG-18** | Persistence, concurrency & scalability targets | Single-process `LocalStore` + sync `fs.writeFileSync` | Target academic scale (`<= 200` concurrent users, `< 500 ms` CRUD p95) + MongoDB/Mongoose in L4 `config/repositories/` | **`UNRESOLVED`** |

---

## 2. Separation of Decision Statuses

1. **`APPROVED` (Existing Lab 3 / Lab 4 Documentation):**
   - `SG-07` (`topChunk.topicId || null`, Lab 4 IR-02).
   - `SG-03` **formats only:** `PDF`, `DOCX`, `PPTX`, `TXT` (Lab 4 `ingestionService.js`).
   - `SG-01` **grounding mechanism only:** `usedChunkIds` + `{ fileName, pageNumber }` citation rules (Lab 4 `assistantService.js`).
   - `SG-06` **core Student/Teacher course isolation only:** Enforced via `ADR-003` & Lab 4 `retrieveCourseContext`.
2. **`PROPOSED` (Recommended — Pending Stakeholder Approval):**
   - `SG-01` (`0.60` cutoff), `SG-02`, `SG-03` (`20 MB`/`200 pages`), `SG-05`, `SG-08`, `SG-09`, `SG-10`, `SG-11`, `SG-14`, `SG-15` (local auth hardening), `SG-17`, and Layer 4/MongoDB structure (`ADR-006`–`ADR-009`, `ADR-011`–`ADR-014`, `ADR-016`, `31` non-TTL MongoDB indexes, `unitId`/`topicId` canonical schema).
3. **`UNRESOLVED` (Requires Stakeholder / Faculty Clarification):**
   - `SG-04` (OCR engine & language scope), `SG-06` (Admin course-access boundary), `SG-12` (min class size & reminder schedule), `SG-13` (PDF format & filter scope), `SG-15` (institutional SSO in MVP vs deferred), `SG-16` (privacy, Admin scope, retention duration), `SG-18` (scale & NFR targets).
4. **`CONDITIONAL` (Depends on Another Pending Decision):**
   - Single-field `{ createdAt: 1 }` TTL indexes on `messages` (Index #20) and `audit_logs` (Index #32) — enabled **only** if `SG-16` & `ADR-017` approve `365d` auto-expiry; if stakeholders approve indefinite audit retention, `audit_logs` drops `expireAfterSeconds`.

---

## 3. Options, Trade-Offs & Recommendations for Unresolved / Pending Decisions

| Gap | Available Options | Advantages | Disadvantages | Recommended Option |
|---|---|---|---|---|
| **SG-01** *(Cutoff)* | **A:** Keep `0.15` · **B:** Config `0.60` + set-cover · **C:** Dual tier (`0.60`/`0.30`) | **A:** High recall · **B:** Matches TDR `BVA-05` · **C:** Nuanced clarification | **A:** Weak/noisy matches · **B:** Rejects vague 1-word queries · **C:** Extra complexity | **Option B (`0.60`)** *(`PROPOSED`)* |
| **SG-02** *(Timeout)* | **A:** None · **B:** `5000 ms` hard · **C:** `5000 ms` target / `8000 ms` abort | **A:** Never aborts slow LLM · **B:** Strict SLA · **C:** Handles real LLM variance | **A:** Thread exhaustion · **B:** False timeouts on external LLM · **C:** Slightly above 5s worst-case | **Option C (`8000 ms` abort, `5000 ms` target)** *(`PROPOSED`)* |
| **SG-03** *(Limits)* | **A:** `15 MB`/`150p` · **B:** `20 MB`/`200p` · **C:** `50 MB`/`500p` | **A:** Lower RAM · **B:** Matches TDR `BVA-01`/`02` · **C:** Large textbooks | **A:** Rejects valid 18MB decks · **B:** Moderate upload size · **C:** Slow sync upload | **Option B (`20 MB` / `200 pages`)** *(`PROPOSED`)* |
| **SG-04** *(OCR)* | **A:** `eng` OCR + `<= 2` transient adapter retries · **B:** Multilingual OCR · **C:** Defer binary OCR | **A:** Covers English engineering PDFs · **B:** Regional scripts · **C:** Zero dependencies | **A:** Misses non-English scans · **B:** Heavy OCR models · **C:** Fails scanned PDFs in production | **Option A** *(`UNRESOLVED`)* |
| **SG-05** *(Versions)* | **A:** Overwrite in place · **B:** Immutable `material_versions` + versioned citations | **A:** Simpler DB · **B:** Full quiz/chat auditability (`AD-02`, `FM-04`) | **A:** Breaks historical citations · **B:** Extra collection | **Option B** *(`PROPOSED`)* |
| **SG-06** *(Admin)* | **A:** Admin accesses all course data · **B:** Admin governance/metadata only | **A:** Easy admin debugging · **B:** Least privilege (`AD-03`) | **A:** Violates student/teacher privacy · **B:** Admin cannot moderate without assignment | **Option B** *(`UNRESOLVED`)* |
| **SG-08** *(Quizzes)* | **A:** Current slice + static distractors · **B:** 2-attempt exclusion + shuffle + better distractors | **A:** Zero rework · **B:** Satisfies `FR-13` & `FM-05` | **A:** Predictable repeats & fake options · **B:** Requires attempt history lookup | **Option B** *(`PROPOSED`)* |
| **SG-09** *(Adaptive)* | **A:** Latest 1 attempt (`80/55`) · **B:** Rolling 2 attempts (`80/50`) | **A:** Immediate reaction · **B:** Smooths single-quiz fluke | **A:** Oscillates harshly · **B:** Slower step-up after 1 bad quiz | **Option B** *(`PROPOSED`)* |
| **SG-10** *(Mastery)* | **A:** Existing unapproved `v1.0` · **B:** Explicit `0.70/0.15/0.15` − doubt penalty (`75/50`) | **A:** Already coded · **B:** Auditable weights + requires quiz for `completed` | **A:** Arbitrary weights · **B:** Needs unit test rewrite | **Option B** *(`PROPOSED`)* |
| **SG-11** *(Prereqs)* | **A:** Single ID swap · **B:** `prerequisiteTopicIds[]` DAG preserving target | **A:** Simple · **B:** Prevents dropping target weak topic (`FM-07`) | **A:** Drops failed topic · **B:** Needs cycle validation | **Option B** *(`PROPOSED`)* |
| **SG-12** *(Alerts)* | **A:** Alert on 1st low score · **B:** `minAttempts >= 3` + `lowRatio >= 0.40` + worker alerts | **A:** Immediate · **B:** Prevents false alarms in small samples (`FM-10`) | **A:** Noisy alerts · **B:** Delayed alert until 3 attempts | **Option B** *(`UNRESOLVED`)* |
| **SG-13** *(Exports)* | **A:** Unfiltered CSV · **B:** Topic/date filters + safe CSV + PDF report | **A:** Already coded · **B:** Meets `FR-22` & fixes `SEC-05` | **A:** Fails `FR-22` · **B:** Needs PDF generation choice | **Option B** *(`UNRESOLVED`)* |
| **SG-14** *(Feedback)* | **A:** Status queue only · **B:** `48h` SLA + student notification | **A:** Minimal · **B:** Closes loop (`FR-24`, `FM-10`) | **A:** Flags ignored silently · **B:** Extra notification wiring | **Option B** *(`PROPOSED`)* |
| **SG-15** *(Auth/SSO)* | **A:** Local hardened auth + SSO adapter seam · **B:** Mandatory OIDC/SAML now | **A:** Secure now (`SEC-01/02`), zero external IdP dependency · **B:** Institute login | **A:** Separate credentials · **B:** Needs institute IdP setup | **Option A** *(`UNRESOLVED` SSO)* |
| **SG-16** *(Privacy)* | **A:** Teacher sees own enrolled students; Admin metadata only; `CONDITIONAL` `365d` TTL on `messages`/`audit_logs` · **B:** Aggregates only | **A:** Enables `FR-23` & preserves multi-semester analytics · **B:** Max anonymity | **A:** Stores PII in Atlas · **B:** Breaks `FR-23` attention list | **Option A** *(`UNRESOLVED` / `CONDITIONAL`)* |
| **SG-17** *(Worker)* | **A:** In-memory `setTimeout` · **B:** DB-backed `ingestion_jobs` + recovery + backoff | **A:** Zero DB queries · **B:** Survives restarts (`AD-08`, `FM-09`) | **A:** Loses jobs on restart · **B:** Polling/claim logic | **Option B** *(`PROPOSED`)* |
| **SG-18** *(Scale)* | **A:** Keep `store-data.json` · **B:** MongoDB + Mongoose (`<= 200` users, `< 500ms` CRUD) | **A:** Zero DB install · **B:** Safe concurrency & indexing | **A:** Corruption/blocking risk · **B:** Requires MongoDB setup | **Option B (Hosting Option C)** *(`UNRESOLVED`)* |

---

## 4. Separated Failure & Retry Policies (`PROPOSED` — Distinct by Layer & Failure Class)

| Policy Domain | Max Retries & Backoff | Non-Retryable (Fail Fast) | Idempotency Mechanism | Terminal Failure Handling |
|---|---|---|---|---|
| **1. OCR / Extraction Failures** *(Layer 4 `ocrAdapter` / `textExtractor`)* | **`<= 2` transient retries** (`500 ms`, `1500 ms` jittered backoff) strictly for transient OCR engine timeouts / temp I/O errors. | **0 retries** on corrupt magic bytes, encrypted PDF, `> 200` pages, unsupported format, or `< 20` non-whitespace chars after OCR (`SG-04`). | Pure stateless read from `storageKey`; zero DB mutations until extraction completes. | Raises typed extraction error to Layer 3 orchestrator; marks `material_versions`, `materials`, and `ingestion_jobs` `FAILED` with `errorReason`. |
| **2. AI / LLM Service Failures** *(Layer 4 `llmAdapter`)* | **Interactive Q&A (`FR-08`–`12`):** `0` timeout retries (at most `1` fast retry within budget for `429`/`503` if total elapsed `< 8000 ms` `LLM_TIMEOUT_MS`). **Batch MCQ Gen:** `<= 1` retry (`1000 ms`). | **0 retries** on prompt-injection refusal (`SEC-04`), input length violation, `4xx` bad request, or `> 8000 ms` timeout (`SG-02`). | Stateless generation; `messages` & `AI_DOUBT` activity written **only after** grounded answer & citations succeed. | Throws `InfrastructureError` → HTTP `504` (timeout) or `503` (upstream down) with zero fabricated text (`FR-12`). |
| **3. Temporary Database Failures** *(Layer 4 `config/repositories/mongo/`)* | **`<= 2` transient retries** (`200 ms`, `600 ms` backoff) exclusively for Mongo `TransientTransactionError` / `UnknownTransactionCommitResult`. | **0 retries** on duplicate key `11000` (`ConflictError` `409`) or Mongoose schema `ValidationError` (`400`). | Unique indexes (`enrolments`, `quiz_attempts.clientAttemptId`, `conversations`, `notifications.dedupKey`) + atomic `findOneAndUpdate`. | Throws `InfrastructureError` → HTTP `503` with sanitized client message (`SEC-06`) and structured server error log. |
| **4. Background Job Worker Failures** *(Layer 3 + `workers/ingestionWorker.js`)* | **`maxRetries: 3`** at `ingestion_jobs` queue level with persisted `nextRunAt` exponential backoff (**`1s`, `5s`, `15s`**) for unexpected crashes/recoverable failures. | **0 job retries** when extraction reports deterministic validation failure (`BAD_MAGIC_BYTES`, `PAGE_LIMIT_EXCEEDED`, `EMPTY_OCR_TEXT`). | Atomic `findOneAndUpdate` claim (`status: "PENDING", nextRunAt <= now`), skip already `INDEXED`, transactional chunk swap (`materialId + version`), stale `PROCESSING` recovery (`lockedAt > 120s`). | Transitions `ingestion_jobs`, `material_versions`, and `materials` to terminal `FAILED` dead-letter state + `audit_logs` + server log (zero `.catch(() => {})`); allows manual teacher re-trigger. |

---

## 5. Unvalidated Numerical Thresholds Register

| Threshold / Constant | Current Location | Tested? | Validation Gap |
|---|---|---|---|
| `0.15` (`minRelevanceScore`) | `assistantRoutes.js:30` | Partial (1 E2E happy path) | Not boundary-tested; conflicts with TDR `0.60`. |
| `0.60` (`SG-01` proposed threshold) | `real-adapter.js:47` | Adapter-only (`TC-AI-BVA-05`) | **NOT** tested against production HTTP Express route. |
| `5000 ms` target / `8000 ms` timeout (`SG-02`) | `real-adapter.js:49` | Stub-only (`TC-AI-NF-01`) | Real LLM latency & `8000 ms` abort path **NOT** tested. |
| `15 MB` (`materialRoutes.js:11`) vs `20 MB` / `200 pages` (`SG-03`) | `materialRoutes.js`, `real-adapter.js` | Adapter-only (`BVA-01`/`02`) | Express `15 MB` limit & `200` page cap **NOT** tested over HTTP. |
| OCR `<= 2` (`500/1500ms`) vs worker `maxRetries: 3` (`1s/5s/15s`), `< 20` chars (`SG-04`, `SG-17`) | `materialService.js:122`, `ingestionWorker.js` | **NO** | Zero automated retry/backoff/OCR-density tests. |
| `contextTurns = 5`, `minQuestionChars = 1`, `maxQuestionChars = 1000` | `real-adapter.js:46-47` | Adapter-only (`BVA-03`/`04`/`08`) | **NOT** enforced or tested in production `assistantRoutes.js`. |
| `count = 1..10`, `1..20`, `2` prior attempts repeat window (`SG-08`) | `quizService.js:28,181` | **NO** | Zero automated tests. |
| Adaptive cutoffs `80 / 55` (existing) vs `80 / 50` rolling `2` (`SG-09`) | `analyticsService.js:116-131` | **NO** | Zero automated tests. |
| Mastery weights, `±8` trend, `-5` doubt (`18` max), `35/0` cold start, `75/50/60` (`SG-10`) | `analyticsService.js:23-102` | **NO** | Zero automated tests. |
| `lowRatio >= 0.40`, `< 60%`, `minAttempts = 3` / `>= 30%` (`SG-12`) | `analyticsService.js:210,223` | **NO** | Zero automated tests. |
| `48h` feedback review SLA (`SG-14`) | Proposed only | **NO** | Not implemented or tested. |
| `24h` token TTL, `6` vs `8` min password, `32`-byte secret, `20/15m` & `60/15m` rate limits (`SG-15`, `SEC-02/06/08`) | `authService.js:15,89` | **NO** | Zero automated expiry, complexity, or rate-limit tests. |
| `365d` retention TTL (`SG-16`), `<= 200` concurrent users, `< 500 ms` CRUD p95 (`SG-18`) | Proposed only | **NO** | Zero TTL or load tests (`TC-AI-NF-02` ran 10 in-memory turns). |

---

## 6. Validation of the 17 Physical Collections, Indexes & Schema Corrections

Verified across [database-schema-design.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-schema-design.md) and [database-index-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-index-strategy.md):

1. **Exact 17 Physical Collections (`PROPOSED`):** `users`, `courses`, `enrolments`, `materials`, `material_versions`, `material_chunks`, `ingestion_jobs`, `conversations`, `messages`, `questions`, `quiz_attempts`, `activities`, `mastery_records`, `recommendations`, `notifications`, `feedback`, `audit_logs` (zero unapproved collections; binary files external in `FILE_STORAGE_DIR`).
2. **Embedded vs Separate:** `courses.units[].topics[]` (`_id: false`) and `quiz_attempts.answers[]` are embedded; unbounded/multi-writer entities (`enrolments`, `material_versions`, `material_chunks`, `ingestion_jobs`, `messages`, `questions`, `activities`, `mastery_records`, `recommendations`, `notifications`, `feedback`, `audit_logs`) remain separate collections.
3. **All 4 Phase 1 Schema/Index Defects Resolved:**
   - **No Invalid Compound TTL Index:** TTL option removed from `messages` compound index #19 (`{ courseId: 1, studentId: 1, createdAt: -1 }`), replaced by dedicated single-field Date TTL index #20 (`{ createdAt: 1 }`, `expireAfterSeconds: 31536000`, marked **`CONDITIONAL`** on `SG-16`/`ADR-017`).
   - **`audit_logs` Conditional TTL Added:** `audit_logs` Index #32 (`{ createdAt: 1 }`) carries `expireAfterSeconds: 31536000` **only if `SG-16` retention is approved (`CONDITIONAL`)**; otherwise plain `{ createdAt: -1 }` is used while preserving descending queries.
   - **Course-Prefixed Compound Text Index (`material_chunks` #14):** Updated to `{ courseId: 1, text: "text", fileName: "text" }` with documented equality-prefix, single-text-index, and stemming limitations, **plus explicit warning that indexes optimize performance only and never guarantee authorization or course isolation** (`ADR-003` isolation requires Layer 2/3 `assertCourseAccess` + Layer 4 mandatory `{ courseId }` predicates).
   - **Canonical Topic/Unit ID Standard:** Standardized on **`unitId`**, **`topicId`**, and **`prerequisiteTopicIds[]`** across MongoDB schemas and API DTOs; Layer 4 `CourseRepository` and JSON migration mappers translate legacy JS `unit.id` / `topic.id` / `prerequisiteTopicId` cleanly on read/migration (`database-schema-design.md` Section 2 & `database-migration-strategy.md` Step 3).

---

## 7. Cross-Document Conflicts — Complete 7-Field Resolution Matrix

| Conflict | 1. Existing Behavior | 2. Requirement / Constraint | 3. Recommended Resolution & Status | 4. Technical Justification | 5. Implementation Impact | 6. Approval Required | 7. Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **1. Adaptive Difficulty** | `analyticsService.js:115-127` uses latest `1` attempt (`>= 80` hard, `>= 55` medium, `< 55` easy). | `FR-16`, `AD-05`, `ADR-005`, `SG-09`. | **`PROPOSED`:** Rolling average of last **`2`** topic attempts (`>= 80` hard, `50–79` medium, `< 50` easy, cold start `easy`). | Smooths single-quiz variance with uniform `0–49 / 50–79 / 80–100` tiers. | `analyticsService.determineAdaptiveDifficulty` + unit tests. | Faculty/Team (`SG-09`, `ADR-005`). | Unit tests pass at `easy` cold start & rolling-2 boundaries (`49.5`, `50`, `79.5`, `80`). |
| **2. AI Relevance Cutoff** | `assistantRoutes.js:30` defaults `0.15`; `real-adapter.js:47` uses `0.60`; Lab 4 uses `request.minRelevanceScore`. | `FR-09`, `FR-12`, Lab 4 verbatim `assistantService.js`, TDR `BVA-05`. | **`PROPOSED`:** Inject configurable `AI_RELEVANCE_THRESHOLD` (`0.60` default) from Layer 3/4 + set-cover scoring; keep Lab 4 code untouched. | Aligns API sufficiency check with 80-case TDR without altering Lab 4 signatures. | `assistantWorkflowService`, `config/adapters/retrievalAdapter`, HTTP tests. | Team (`SG-01`). | HTTP `/ask` rejects `0.59` as insufficient/out-of-scope and answers at `>= 0.60`. |
| **3. Upload Limits** | `materialRoutes.js:11` enforces `15 MB`, no page limit; `real-adapter.js:44-45` uses `20 MB` / `200 pages`. | `FR-05`, `FM-03`, TDR `BVA-01`/`02`, `ADR-012`. | **`PROPOSED`:** Standardize **`20 MB`** max file size and **`200 pages`** max pages across client, Layer 2 `multer`, and Layer 3/4. | Matches TDR bounds while bounding extraction memory/CPU (`ADR-012` keeps binaries external). | `materialRoutes.js`, `materialService.js`, `textExtractor`, `CourseMaterialsPanel.jsx`. | Team (`SG-03`). | `20 MB`/`200p` accepted; `20 MB + 1B` or `201p` returns `400 VALIDATION_ERROR` with 0 chunks stored. |
| **4. Worker Retries** | `materialService.js:122` `maxRetries: 2`; `ingestionWorker.js:66,90` immediate recursion & swallowed `.catch(() => {})`. | `FR-07`, `AD-08`, `FM-09`, `ADR-002`. | **`PROPOSED`:** Separate OCR transient retries (`<= 2`, `500/1500ms`) from worker queue `maxRetries: 3` (`1s/5s/15s` `nextRunAt`), `0` retries on validation errors, stale-lock recovery, logged `FAILED`. | Stops CPU thrashing & wasted retries on deterministic errors; survives restarts. | `materialService.js`, `ingestionWorker.js`, `ingestionOrchestrator`, `config/adapters/ocrAdapter`. | Team (`SG-04`, `SG-17`, `ADR-014`). | Transient errors backoff; validation errors fail fast; restart recovers stale `PROCESSING` jobs. |
| **5. Admin Course Access** | `courseService.js:20-26,50-51` lets `Admin` bypass `requireTeacherOwnership` across all courses. | `FR-01`, `FR-02`, `FR-23`, `ADR-003`, `AD-03`, `SG-06`, `SG-16`. | **`UNRESOLVED`** *(Rec: Option B)* — Restrict `Admin` to governance/metadata/users/audit logs; `403` on private student chats/grades/teacher content unless assigned. | Enforces least privilege (`AD-03`) & student privacy (`SG-16`). | `courseService.assertCourseAccess`, `analyticsService`, `security-architecture-decisions.md`. | Stakeholder/Faculty (`SG-06`, `SG-16`, `ADR-010`). | Unassigned Admin gets `403` on chats/grades; Admin user/catalog/audit routes return `200`. |
| **6. Data Retention vs Analytics** | JSON retains everything forever; `ADR-017` proposed `365d` TTL alongside invalid compound index in earlier draft. | `FR-17`, `FR-18`, `FR-21`, `FR-22`, `SG-16`. | **`CONDITIONAL`** — Separate tiers: single-field `{ createdAt: 1 }` `365d` TTL **only** on `messages` & `audit_logs` if approved; zero TTL on `activities`/`quiz_attempts`/`mastery_records`. | Protects chat/audit PII while preserving multi-semester mastery & teacher trends. | `database-index-strategy.md`, `database-schema-design.md`, `ADR-017`. | Faculty/Privacy (`SG-16`, `ADR-017`). | When `SG-16` TTL enabled, old messages expire while mastery/attempt metrics stay intact. |
| **7. Target Folder Structure** | `server/src/` follows Lab 3 B3 (`config/`, `models/`, `middleware/`, `modules/`, `workers/`); earlier Phase 1 draft proposed top-level `repositories/` & `adapters/`. | Lab 3 Section B3 strict folder rule vs `ADR-004`/`ADR-009` separation. | **`PROPOSED`:** Keep exact Lab 3 B3 top-level folders; place repositories & integration adapters inside **`server/src/config/repositories/`** and **`server/src/config/adapters/`**. | Achieves complete L4 decoupling (`ADR-009`) with zero unapproved top-level B3 directories. | `target-architecture.md`, `architecture-decision-records.md` (`ADR-007`/`009`/`013`). | Team (`ADR-009` Option B). | Zero extra top-level `server/src/` dirs; zero raw `store` leakage. |

---

## 8. ADRs Requiring Approval

*(None marked approved beyond existing Lab 3/4 baselines.)*
- **Lab 3 Existing ADRs (Confirmation Pending):** `ADR-001` (`Selected by team; detailed confirmation pending`), `ADR-002`–`ADR-005` (`Proposed — team approval required`).
- **Phase 1 New ADRs:**
  - **`PROPOSED`:** `ADR-006`, `ADR-007`, `ADR-008`, `ADR-009`, `ADR-011`, `ADR-012`, `ADR-013`, `ADR-014`, `ADR-016`
  - **Mixed (`PROPOSED` / `UNRESOLVED` / `CONDITIONAL`):** `ADR-010` (`APPROVED` core isolation / `UNRESOLVED` Admin scope), `ADR-015` (`PROPOSED` local hardening / `UNRESOLVED` SSO scope), `ADR-017` (`UNRESOLVED` privacy policy / `CONDITIONAL` TTL indexes).
