# Specification Gap Decision Package (`SG-01` to `SG-18`)

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Phase:** Phase 1 — Architecture Decisions & Design Finalization  
**Status Legend:**  
- **`APPROVED`:** Explicitly supported by existing approved project documentation (Lab 3 / Lab 4).  
- **`PROPOSED`:** Recommended decision — pending stakeholder approval before Phase 2/3 implementation.  
- **`UNRESOLVED`:** Clarification required — policy decision needs faculty/stakeholder input.  
- **`CONDITIONAL`:** Depends on another pending decision (e.g., TTL indexes depend on `SG-16` retention approval).

---

## SG-01 — AI Answer Relevance Threshold & Grounding Quality
1. **Gap ID & Title:** `SG-01` — AI Grounding and Answer Quality Targets
2. **Existing Implementation Behaviour:** `assistantService.retrieveCourseContext` filters chunks using `chunk.score >= request.minRelevanceScore` (verified in Lab 4). However, `assistantRoutes.js:30` defaults `minRelevanceScore` to `0.15`, whereas `ai-assistant-tests/real-adapter.js:47` uses `0.60`.
3. **Original Specification / Requirement:** `FR-08`, `FR-09`, `FR-12`, `AD-01` (answers must be grounded in approved course material with out-of-scope detection; quality targets unresolved in Lab 3 `SG-01`).
4. **Why It Matters:** `0.15` admits weakly matching chunks (1–2 incidental word hits), risking off-topic answers; `0.60` aligns with `TC-AI-BVA-05` and `TC-AI-DT-03`.
5. **Available Decision Options:** (A) Keep `0.15` in API; (B) Align API default to configurable `0.60` with set-cover scoring; (C) Dual-threshold (`>= 0.60` sufficient, `0.30–0.59` clarification/insufficient).
6. **Recommended Decision:** **Option B** — Centralize a configurable threshold defaulting to **`0.60`** (matching TDR `TC-AI-BVA-05`) and move set-cover relevance scoring from `real-adapter.js` into Layer 4 `retrievalAdapter`. *(Grounding/citation rules: `APPROVED` [Lab 4]; `0.60` cutoff: `PROPOSED` — pending approval).*
7. **Technical Justification:** Ensures production Express routes enforce the exact sufficiency boundary tested by the 80-case TDR suite without hardcoding magic numbers across routes.
8. **Impact:** *Frontend:* More accurate insufficient-evidence/out-of-scope banners. *Backend:* `assistantRoutes.js` / Layer 3 orchestrator reads config `AI_RELEVANCE_THRESHOLD` (`0.60`). *Database:* Indexed chunks queried identically. *Security:* Reduces tangential chunk leakage. *Testing:* Eliminates divergence between `real-adapter.js` and HTTP routes.
9. **Requires Team Approval:** **Yes** (numeric cutoff `0.60` and precision targets).
10. **Acceptance Criteria:** Production `POST /api/ai-assistant/course/:courseId/ask` rejects `0.59` evidence as out-of-scope/insufficient and accepts `>= 0.60` via environment/config parameter.

---

## SG-02 — AI Response Timeout & Latency Targets
1. **Gap ID & Title:** `SG-02` — AI Response-Time Targets
2. **Existing Implementation Behaviour:** No timeout or latency telemetry exists in `assistantRoutes.js` or `adapters.js`. `real-adapter.js:49` assumes `responseTimeTargetMs: 5000`.
3. **Original Specification / Requirement:** `FR-08`, `FR-11`, `AD-06` (responsive interactive chat), `TC-AI-NF-01`.
4. **Why It Matters:** Once an external LLM provider replaces the local deterministic adapter, slow/hung upstream requests will exhaust Express worker threads unless bounded.
5. **Available Decision Options:** (A) No timeout; (B) Hard `5000 ms` timeout in Layer 4 `llmAdapter`; (C) `8000–10000 ms` upstream timeout with `5000 ms` p95 target.
6. **Recommended Decision:** **Option C** — Set `5000 ms` p95 target for fast queries and a configurable `LLM_TIMEOUT_MS` (`8000 ms` hard upstream abort, `5000 ms` override for TDR verification) in Layer 4 `llmAdapter`, with **0 automatic retries** on interactive chat timeouts (`InfrastructureError` → `504`/`503`) and at most **1 retry** (`1000 ms`) for batch MCQ `503` failures. *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Protects interactive endpoints (`AD-06`) and satisfies `TC-AI-EA-06` / `TC-AI-NF-01`.
8. **Impact:** *Frontend:* Displays friendly retry message on `503`/`504`. *Backend:* `AbortController` timeout wrapper in Layer 4 `llmAdapter` + `InfrastructureError` mapping. *DB:* No change. *Security:* Prevents slowloris/resource exhaustion. *Testing:* Add Express timeout test.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Simulated slow LLM exceeding `LLM_TIMEOUT_MS` aborts cleanly, returns standardized `504` JSON without fabricated text, and logs latency metric.

---

## SG-03 — File Upload Formats, Size and Page Limits
1. **Gap ID & Title:** `SG-03` — File Formats, Size, Page and Upload Limits
2. **Existing Implementation Behaviour:** Formats `PDF, DOCX, PPTX, TXT` enforced by Lab 4 `ingestionService.js:3`. `materialRoutes.js:11` limits `multer` to `15 MB` and imposes **no page limit**. `real-adapter.js:44-45` enforces `20 MB` and `200 pages`.
3. **Original Specification / Requirement:** `FR-05`, `FM-03`, `TC-AI-BVA-01`, `TC-AI-BVA-02`.
4. **Why It Matters:** API (`15 MB`, ∞ pages) disagrees with TDR (`20 MB`, `200 pages`). Unbounded page counts can cause memory/CPU spikes during chunking.
5. **Available Decision Options:** (A) `15 MB` / `150 pages`; (B) `20 MB` / `200 pages` (matching TDR); (C) `50 MB` / `500 pages`.
6. **Recommended Decision:** **Option B** — Standardize on **`20 MB`** max file size, **`200 pages`** max extracted pages, and **`PDF, DOCX, PPTX, TXT`** formats (configurable via env/config). *(Formats: `APPROVED` [Lab 4]; `20 MB` / `200 pages` limits: `PROPOSED` — pending approval).*
7. **Technical Justification:** Aligns production validation with `TC-AI-BVA-01`/`BVA-02` and keeps synchronous multipart buffering safe in memory/disk before async ingestion.
8. **Impact:** *Frontend:* Client-side pre-upload size check (`20 MB`) in `CourseMaterialsPanel.jsx`. *Backend:* Update `multer` limit to `20 MB` + enforce `maxPages: 200` before indexing. *DB:* Stores `fileSizeBytes` and `pageCount` metadata. *Security:* Prevents DoS via oversized uploads. *Testing:* HTTP boundary tests at `20 MB` and `20 MB + 1B`, `200` and `201` pages.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Uploads `<= 20 MB` and `<= 200 pages` succeed; `> 20 MB` or `> 200 pages` return `400 VALIDATION_ERROR` with zero persisted chunks.

---

## SG-04 — OCR Configuration, Accuracy and Retry Policy
1. **Gap ID & Title:** `SG-04` — OCR Languages, Accuracy and Retry Behaviour
2. **Existing Implementation Behaviour:** `adapters.js:122-144` has no real OCR engine (reads `ocrPages`/`pages`/`contentText`/ASCII fallback). `materialService.js:122` sets `maxRetries: 2` with immediate recursive retry (`ingestionWorker.js:66`).
3. **Original Specification / Requirement:** `FR-07`, `AD-08`, `FM-03`, `FM-09`, `TC-AI-EP-02`, `TC-AI-EA-01`.
4. **Why It Matters:** Real scanned PDFs uploaded by teachers cannot be extracted without an OCR adapter; immediate zero-delay retries waste compute on transient failures.
5. **Available Decision Options:** (A) English-only OCR (e.g., local Tesseract / cloud OCR behind Layer 4) + 3 retries with exponential backoff; (B) English + regional script OCR + 3 retries; (C) Keep text-only fallback for MVP and defer binary OCR.
6. **Recommended Decision:** **Option A** — Default OCR language **`eng`** behind Layer 4 `ocrAdapter`, up to **`2` transient adapter retries** (`500 ms`, `1500 ms` backoff) strictly for transient engine I/O timeouts while failing fast (**0 retries**) on corrupt magic bytes, password-locked files, `> 200` pages, or `< 20` non-whitespace extracted chars. *(Worker queue scheduling/crash retries are governed separately under `SG-17`.)* *(`UNRESOLVED` — clarification required on OCR engine & target languages).*
7. **Technical Justification:** Keeps OCR isolated behind `ADR-004` while preventing silent empty indexing (`Lab 4 R3`).
8. **Impact:** *Frontend:* Displays OCR status & retry button on `FAILED` materials. *Backend:* Worker backoff queue + retry endpoint. *DB:* `ingestion_jobs` stores `attempts`, `maxRetries`, `nextRunAt`, `ocrApplied`. *Testing:* Retry & failure state-transition tests.
9. **Requires Team Approval:** **Yes** (OCR languages & engine choice).
10. **Acceptance Criteria:** Failed OCR jobs record `status: "FAILED"` + `errorReason`, never mark `INDEXED`, and can be retried idempotently without duplicate chunks.

---

## SG-05 — Material Versioning and Historical Citations
1. **Gap ID & Title:** `SG-05` — Material Version Lifecycle and Historical Citations
2. **Existing Implementation Behaviour:** `materialService.js:74-91` increments `version` and `adapters.js:158-162` sets `active: false` on older chunks. Citations in `assistantService.js` return `{ fileName, pageNumber }` (without `version`). Quiz questions do not consistently bind `materialVersion`.
3. **Original Specification / Requirement:** `FR-06`, `AD-02`, `AD-04`, `FM-04`, `TC-AI-EP-17`, `TC-AI-EA-03`, `TC-AI-DT-05`.
4. **Why It Matters:** Updating a syllabus PDF must prevent old rules from appearing in new AI answers while keeping historical chat citations and past quiz attempts auditable.
5. **Available Decision Options:** (A) Hard-overwrite older versions; (B) Immutable `material_versions` + soft deactivation of superseded chunks + store `materialId` & `version` on chat messages and questions.
6. **Recommended Decision:** **Option B** — Keep `material_versions` immutable, deactivate superseded chunks atomically during version switch, persist `{ materialId, fileName, pageNumber, version }` on stored chat citations & questions, and mark historical citations as `(superseded)` in UI if a newer version exists. *(`PROPOSED` — pending approval; Lab 4 `attachSourceCitations` return signature remains `APPROVED` & unchanged).*
7. **Technical Justification:** Satisfies `AD-02` & `FM-04` without altering Lab 4's verified `{ fileName, pageNumber }` runtime contract.
8. **Impact:** *Frontend:* Optional "(v1 — updated)" badge on old chat turns. *Backend:* Layer 3 persistence enriches stored citation metadata. *DB:* Separate `material_versions` collection (`unique(materialId, version)`). *Testing:* Re-upload version switch + historical attempt integrity test.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Re-uploading `v2` excludes `v1` chunks from retrieval while past quiz attempts and chat messages retain valid references to `v1`.

---

## SG-06 — Course-Level Data Isolation
1. **Gap ID & Title:** `SG-06` — Course Isolation Rules and Tests
2. **Existing Implementation Behaviour:** `assertCourseAccess` (`courseService.js:11-46`) enforces Teacher `teacherId === user.id` and Student `enrolments.isEnrolled`, while `retrievalAdapter` filters `chunk.courseId === courseId`. However, `Admin` bypasses `requireTeacherOwnership` (`lines 20-26`).
3. **Original Specification / Requirement:** `FR-02`, `FR-03`, `ADR-003`, `FM-02`, `FM-08`.
4. **Why It Matters:** Course isolation is verified for Students and Teachers, but unrestricted Admin read/write access across all courses conflicts with least privilege unless explicitly approved.
5. **Available Decision Options:** (A) Admin has full read/write on all courses; (B) Admin manages users, roles, courses/assignments, and audit logs, but cannot alter teacher content/grades or read private student chats/individual scores without course assignment.
6. **Recommended Decision:** **Option B** — Enforce strict `courseId` scoping at Layer 4 on every query (`ADR-003` — `APPROVED` core isolation), and restrict `Admin` to governance/metadata operations unless explicitly assigned as course teacher. *(Student/Teacher isolation: `APPROVED` [Lab 4 / `ADR-003`]; Admin governance-only boundary: `UNRESOLVED` — clarification required).*
7. **Technical Justification:** Enforces least privilege (`AD-03`) and separates platform administration from academic grading/content ownership.
8. **Impact:** *Backend:* Explicit `allowAdmin` flag in `assertCourseAccess` instead of blanket bypass. *DB:* Every query helper mandates `{ courseId }`. *Security:* Prevents privilege abuse. *Testing:* Automated cross-course + Admin-boundary tests.
9. **Requires Team Approval:** **Yes** (Admin boundary).
10. **Acceptance Criteria:** Cross-course Student/Teacher API calls return `403`, and Layer 4 repositories reject any course-scoped query missing `courseId`.

---

## SG-07 — Topic Association for Retrieved Chunks
1. **Gap ID & Title:** `SG-07` — Topic Detection Method
2. **Existing Implementation Behaviour:** `assistantService.retrieveCourseContext` (`lines 57-63`) sets `detectedTopicId` from the highest-scoring matching chunk (`topChunk.topicId || null`).
3. **Original Specification / Requirement:** `FR-08`, `FR-17`, Lab 4 Function 2 Rule 4.
4. **Why It Matters:** Accurate topic detection feeds `AI_DOUBT` tracking (`FR-17`), mastery penalty (`FR-18`), and teacher "most-asked doubts" (`FR-23`).
5. **Available Decision Options:** (A) Highest-scoring chunk's `topicId` (Lab 4); (B) Separate LLM topic classifier.
6. **Recommended Decision:** **Option A** — Retain Lab 4's highest-scoring chunk `topicId` rule. *(`APPROVED` — supported by Lab 4 IR-02 verification spec).*
7. **Technical Justification:** Already verified in Lab 4, zero extra LLM latency, deterministic, and grounded in teacher-assigned topic tags.
8. **Impact:** Minimal; requires teachers to tag materials with valid `topicId`.
9. **Requires Team Approval:** **No** (already approved in Lab 4).
10. **Acceptance Criteria:** `retrieveCourseContext` returns `detectedTopicId` matching the highest-scoring chunk (already verified in `lab4.test.js:143`).

---

## SG-08 — Quiz Quality, Deduplication and Repeat Avoidance
1. **Gap ID & Title:** `SG-08` — Quiz Quality, Duplicate and Repeat Rules
2. **Existing Implementation Behaviour:** `quizService.js:40-49` passes `excludePrompts` to `generateMcqs`, `llmAdapter.generateMcqs` (`adapters.js:392-394`) creates 3 boilerplate distractors, and `buildQuizForStudent` (`line 181`) slices the first `count` approved questions without shuffling or checking recent attempts.
3. **Original Specification / Requirement:** `FR-13`, `FR-14`, `FR-15`, `FM-05`, Spec Gap §3.
4. **Why It Matters:** Students see identical questions in identical order on every quiz, and generated distractors are trivially recognizable without studying.
5. **Available Decision Options:** (A) Keep current slice + static distractors; (B) Shuffle pool, exclude questions answered correctly in the last N attempts (e.g., last 2 attempts unless `retryMissedOnly`), require 4 distinct non-empty options, and improve distractor generation using sibling concepts from course chunks.
6. **Recommended Decision:** **Option B** — Exclude questions answered correctly in the last `2` attempts (fallback to shuffled pool if exhausted), enforce 4 distinct options + non-empty explanation + `materialVersion` link, and require teacher approval (`PENDING_REVIEW` → `APPROVED`) before student delivery. *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Directly satisfies `FR-13` ("no recent repeats"), `FR-14` ("approval workflow builds reliable question bank"), and `FM-05`.
8. **Impact:** *Frontend:* Full MCQ edit form in `QuizWorkspace.jsx` (`options`, `correctIndex`, `explanation`, `difficulty`). *Backend:* Update `buildQuizForStudent` & `generateMcqs`. *DB:* Index `{ courseId, status, topicId, difficulty }`. *Testing:* Unit tests for repeat exclusion & validation.
9. **Requires Team Approval:** **Yes** (repeat window, pass mark e.g. `60%`, time limits).
10. **Acceptance Criteria:** Generated MCQs always have 4 unique options and `PENDING_REVIEW` status; consecutive quizzes avoid recently passed questions when alternatives exist.

---

## SG-09 — Adaptive Difficulty Thresholds
1. **Gap ID & Title:** `SG-09` — Adaptive Difficulty Rules
2. **Existing Implementation Behaviour:** `analyticsService.determineAdaptiveDifficulty` (`lines 105-132`) inspects only the latest attempt on that topic: `>= 80% -> hard`, `>= 55% -> medium`, `< 55% -> easy`, cold start `easy`.
3. **Original Specification / Requirement:** `FR-16`, `AD-05`, `ADR-005`, Spec Gap §1.
4. **Why It Matters:** Unsmoothed single-attempt jumps can oscillate difficulty unfairly; thresholds are unapproved.
5. **Available Decision Options:** (A) Single latest attempt (`80/55`); (B) Rolling average of last 2 attempts on that topic (`>= 80%` step up, `50–79%` maintain/medium, `< 50%` step down, cold start `easy`, capped to per-topic granularity).
6. **Recommended Decision:** **Option B** — Per-topic adaptive difficulty using rolling window of the last `2` topic attempts (`>= 80% -> hard`, `50–79% -> medium`, `< 50% -> easy`, cold start `easy`), stored in versioned `ADR-005` config. *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Reduces single-quiz volatility while staying simple and explainable (`AD-05`).
8. **Impact:** *Backend:* `analyticsService.js` + `quizService.js`. *DB:* Reads `quiz_attempts` by `(studentId, courseId, topicId)`. *Testing:* Unit tests for cold-start, step-up, maintain, and step-down transitions.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Unit tests verify `easy` cold start, progression to `medium`/`hard` at approved cutoffs, and fallback to `easy` on `< 50%`.

---

## SG-10 — Mastery Calculation and Thresholds
1. **Gap ID & Title:** `SG-10` — Mastery Formula, Weights and Thresholds
2. **Existing Implementation Behaviour:** `analyticsService.js:23-102` computes linear recency-weighted attempt average + trend bonus (`±8`) − repeated AI doubt penalty (`min(18, max(0, (doubts - 1) * 5))`), cold-start `35` if material read else `0`, classifying `>= 75 strong`, `>= 50 moderate`, `< 50 weak`, `completed >= 60`.
3. **Original Specification / Requirement:** `FR-18`, `FR-21`, `AD-05`, `ADR-005`, Spec Gap §1.
4. **Why It Matters:** `SG-10` is the core personalization rule (`ADR-005`: "Cannot be completed until the formula, thresholds... are specified").
5. **Available Decision Options:** (A) Retain existing linear recency + doubt penalty formula (`75 / 50`) as `v1.0`; (B) Fixed-weight formula (`0.70 * weightedQuizAccuracy + 0.15 * recencyTrend + 0.15 * materialEngagement - doubtPenalty`) with explicit cutoffs (`strong >= 75`, `moderate >= 50`, `weak < 50`, `not_started` when 0 attempts & 0 doubts, `completed` when `masteryScore >= 60` and `attemptsCount >= 1`).
6. **Recommended Decision:** **Option B** (refining `v1.0` so `completed` requires at least 1 passed/attempted quiz + explicit weights stored in `mastery_records.formulaVersion`). *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Makes every contributing signal (`accuracy`, `trend`, `recency`, `materialReads`, `repeatedDoubts`) transparent and auditable (`AD-05`).
8. **Impact:** *Backend:* `analyticsService.js`. *DB:* `mastery_records` stores `formulaVersion` and component signals. *Testing:* Deterministic unit test matrix covering cold start, repeated doubts, improving trend, and declining trend.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Mastery calculation is deterministic, version-tagged (`formulaVersion`), and 100% covered by unit tests after faculty sign-off.

---

## SG-11 — Prerequisite Recommendation Logic
1. **Gap ID & Title:** `SG-11` — Prerequisites and Recommendation Ranking
2. **Existing Implementation Behaviour:** Topics have single `prerequisiteTopicId`. `recommendationService.js:20-26,83-91` swaps a weak topic for its weak prerequisite and deduplicates by `topicId`, which drops the downstream weak topic from the list.
3. **Original Specification / Requirement:** `FR-19`, `FR-20`, `FM-07`, Spec Gap §2.
4. **Why It Matters:** Hiding the originally failed topic confuses students; single-string prerequisites cannot represent topics with two prerequisites.
5. **Available Decision Options:** (A) Keep single `prerequisiteTopicId` swap; (B) Support `prerequisiteTopicIds: string[]`, rank **weakest unmet prerequisite first**, followed by the downstream weak/moderate topic (without dropping either), ordered `HIGH (weak) -> MEDIUM (moderate) -> LOW (not_started)`.
6. **Recommended Decision:** **Option B** — Canonical `topicId` + `prerequisiteTopicIds[]` DAG check (acyclic validation on course/topic save) + preserve both prerequisite and target topic in ranked recommendations. *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Directly resolves `FM-07` ("recommendations inconsistent or ignore prerequisites") and fixes the current deduplication bug.
8. **Impact:** *Frontend:* UI selector to assign topic prerequisites. *Backend:* Cycle detection in `courseService.js` + ranking fix in `recommendationService.js`. *DB:* `prerequisiteTopicIds[]` on topics. *Testing:* Prerequisite-ordering unit tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** When Topic B depends on weak Topic A, recommendations list Topic A first and Topic B second with clear prerequisite explanation.

---

## SG-12 — Class Performance Alert Thresholds and Scheduling
1. **Gap ID & Title:** `SG-12` — Reminders and Class Alert Thresholds
2. **Existing Implementation Behaviour:** `analyticsService.js:223` marks a topic `struggling: true` if `attemptsCount > 0 && lowRatio >= 0.4` (`score < 60`). No minimum class/sample size exists, and `notificationService.createNotification` is never invoked dynamically.
3. **Original Specification / Requirement:** `FR-20`, `FR-23`, `FM-10`, Spec Gap §7.
4. **Why It Matters:** A 1-student attempt triggers a "class struggling" alert; revision reminders (`FR-20`) and struggling alerts (`FR-23`) are static seed data only.
5. **Available Decision Options:** (A) Trigger alerts on every attempt without min sample; (B) Configurable `ALERT_MIN_ATTEMPTS = 3` (or `>= 30%` of enrolled students, min 2) and `STRUGGLING_RATIO = 0.40` (`< 60%`), plus event-driven notification creation after quiz submission + periodic reminder worker (daily/weekly digest, deduplicated per user/topic/window).
6. **Recommended Decision:** **Option B** — Event-driven revision reminder on weak quiz outcome + deduplicated class alert when `minAttempts` and `lowRatio >= 0.40` thresholds are met. *(`UNRESOLVED` — clarification required on minimum class size & reminder cadence).*
7. **Technical Justification:** Mitigates `FM-10` ("alerts noisy or missed") while keeping notification delivery decoupled in Layer 3 + Workers.
8. **Impact:** *Backend:* Worker/event hook calling `notificationService.createNotification`. *DB:* `notifications` collection with dedup key/window. *Testing:* Worker & threshold unit tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Alerts do not fire below minimum sample size; weak quiz attempt generates at most one unread revision reminder per topic per cooldown window.

---

## SG-13 — Teacher Analytics Filters and Export Fields
1. **Gap ID & Title:** `SG-13` — Teacher Analytics and Export Fields
2. **Existing Implementation Behaviour:** `TeacherDashboard.jsx` & `analyticsService.js` return course-wide aggregates (no topic/date-range filter) and export a 7-column CSV without formula escaping; PDF export is missing.
3. **Original Specification / Requirement:** `FR-22`, `FR-23`.
4. **Why It Matters:** Teachers need time-windowed performance (e.g., last 7/30 days, by topic) and safe CSV/PDF exports for lecture planning and academic records.
5. **Available Decision Options:** (A) CSV only without filters; (B) Query filters (`topicId`, `fromDate`, `toDate`) + formula-safe CSV export + clean print/PDF export endpoint or client report view.
6. **Recommended Decision:** **Option B** — Add `topicId`, `fromDate`, `toDate` filters to `getTeacherDashboard`, sanitize CSV formula characters (`=`, `+`, `-`, `@`), validate `courseCode` in `Content-Disposition`, and add structured PDF report export. *(`UNRESOLVED` — clarification required on exact PDF library/layout vs print-to-PDF).*
7. **Technical Justification:** Completes `FR-22` ("Filters by course, topic and time; CSV/PDF export") and fixes `SEC-05`.
8. **Impact:** *Frontend:* Filter bar + Export PDF button in `TeacherDashboard.jsx`. *Backend:* Filtered aggregation queries in MongoDB. *Testing:* Filter accuracy & CSV escaping tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Filtering by topic/date updates all aggregates and exports; CSV neutralizes formula prefixes; PDF export downloads valid report.

---

## SG-14 — Feedback Workflow and Response SLA
1. **Gap ID & Title:** `SG-14` — Feedback Workflow and Ownership
2. **Existing Implementation Behaviour:** `feedbackService.js` supports `PENDING`, `ACKNOWLEDGED`, `RESOLVED`, `CORRECTED`, `DISMISSED`. Teachers can reject flagged quiz questions (`disableTarget`), but cannot notify students or edit/correct flagged AI answers.
3. **Original Specification / Requirement:** `FR-24`, `FM-10`.
4. **Why It Matters:** Unreviewed flags degrade trust in AI answers and quizzes (`FM-10`: "Feedback never reviewed").
5. **Available Decision Options:** (A) Current basic queue; (B) Course teacher owns review queue with `48h` aging indicator, optional student notification upon resolution, and ability to mark flagged material/chunks for re-review or hide.
6. **Recommended Decision:** **Option B** — Course teacher ownership, `48h` overdue badge (`agingHours`), automatic student resolution notification, and link to hide/update the underlying question or material. *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Closes the human-in-the-loop feedback cycle (`FR-24`) cleanly.
8. **Impact:** *Frontend:* Inline flag modal (replacing `window.prompt`) + aging indicator in teacher queue. *Backend:* `feedbackService` emits notification on review. *DB:* Indexed `{ courseId, status, createdAt }`. *Testing:* Feedback lifecycle API tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Flagging an item creates a `PENDING` ticket; reviewing it updates status, audits the action, and notifies the submitting student.

---

## SG-15 — Authentication, Token Lifetime and SSO
1. **Gap ID & Title:** `SG-15` — Authentication, Sessions and SSO
2. **Existing Implementation Behaviour:** `authService.js` hashes passwords with `scrypt` (`min length 6`), signs 24h HMAC-SHA256 tokens using hardcoded fallback `"ai-learning-platform-dev-secret"` if `AUTH_SECRET` is unset, has no revocation, and allows public `Admin`/`Teacher` self-registration (`SEC-01`).
3. **Original Specification / Requirement:** `FR-01`, `FR-02`, `AD-03`.
4. **Why It Matters:** Critical privilege escalation (`SEC-01`) and secret forgery (`SEC-02`).
5. **Available Decision Options:** (A) Standardize local auth only (Student-only public signup, Admin provisioning for Teachers/Admins, mandatory `AUTH_SECRET`, `tokenVersion` revocation, password policy `>= 8` chars with mixed complexity); (B) Same as A + OIDC/SAML institutional SSO adapter interface.
6. **Recommended Decision:** **Option A** for immediate MVP hardening (with Layer 4 `authProviderAdapter` seam reserved if Option B institutional SSO is later mandated). *(`UNRESOLVED` — clarification required on whether institute SSO is in MVP scope; local hardening controls are `PROPOSED`).*
7. **Technical Justification:** Eliminates `SEC-01` and `SEC-02` immediately without introducing unapproved external identity providers (`AFM-1`).
8. **Impact:** *Frontend:* Remove `Admin`/`Teacher` options from public `LoginPage.jsx` registration; remove demo credentials from production build. *Backend:* Fail-fast if `AUTH_SECRET` missing in non-test env; add `tokenVersion` check & `/auth/logout` endpoint. *DB:* `users.tokenVersion`. *Testing:* Auth security regression tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Public `/register` rejects or ignores non-`Student` roles; server refuses prod startup without `AUTH_SECRET`; logout/deactivation invalidates existing tokens immediately.

---

## SG-16 — Privacy, Personal Data and Retention
1. **Gap ID & Title:** `SG-16` — Privacy, Retention and Audit
2. **Existing Implementation Behaviour:** `store-data.json` stores plaintext emails, chat histories, quiz scores, and activities indefinitely. Teachers see individual struggling student names, emails, and scores (`analyticsService.js:244-246`). Admins see all courses (`courseService.js:20-26`).
3. **Original Specification / Requirement:** `FR-02`, `FR-22`, `FR-23`, Spec Gap §4 & §6, `ADR-003`.
4. **Why It Matters:** Storing student chats and grades in cloud MongoDB Atlas or sending student questions to third-party LLMs requires explicit retention, consent, and access policies.
5. **Available Decision Options:** (A) Teachers see individual student analytics for enrolled students in their own courses; Admins restricted to account/role/system audit management (no student chat/grade access); configurable retention TTL (e.g., 1 academic year / 365 days) on chat messages & audit logs; privacy consent notice on login/AI chat. (B) Teachers see aggregate class stats only (no individual student names).
6. **Recommended Decision:** **Option A** — Teachers see enrolled student analytics in owned courses (`FR-23`), Admins stay restricted to metadata/governance (`ADR-010`), first-login consent notice is shown, **`365d` single-field `{ createdAt: 1 }` TTL** applies **only** to `messages` and `audit_logs` (*`CONDITIONAL`*, keeping `activities`, `quiz_attempts`, and `mastery_records` free of auto-expiry for multi-semester analytics). *(`UNRESOLVED` — stakeholder clarification required; dependent TTL indexes remain `CONDITIONAL`).*
7. **Technical Justification:** Reconciles `FR-23` (needs student names for intervention) with `AD-03` (least privilege for Admins) and MongoDB Atlas readiness.
8. **Impact:** *Frontend:* Consent notice on first login/chat. *Backend:* Restrict Admin in `assertCourseAccess`; add failed-login/403 audit logging. *DB:* Optional TTL index on expired sessions/logs; redact PII from logs. *Testing:* Admin-vs-Teacher-vs-Student privacy tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Privacy matrix signed off; Admins cannot query student chat transcripts; audit logs capture auth/access failures without PII leaks.

---

## SG-17 — Worker Reliability, Retries and Dead-Letter Processing
1. **Gap ID & Title:** `SG-17` — Reliability, Retry and Recovery Objectives
2. **Existing Implementation Behaviour:** `ingestionWorker.js` runs in-process via `setTimeout(..., 50)`, mutates `repos` directly, retries immediately without backoff (`maxRetries: 2`), and swallows top-level rejections via `.catch(() => {})` (`line 90`).
3. **Original Specification / Requirement:** `FR-07`, `AD-08`, `AFM-4`, `FM-09`, `ADR-002`.
4. **Why It Matters:** Process crashes leave jobs stranded in `PENDING`/`PROCESSING`; swallowed errors hide root causes.
5. **Available Decision Options:** (A) In-memory `setTimeout` only; (B) MongoDB-backed persistent job state (`ingestion_jobs`) with atomic claim (`findOneAndUpdate`), startup recovery sweep for stale `PROCESSING` jobs, exponential backoff (`nextRunAt`), terminal `FAILED` dead-letter state with teacher manual retry, and structured error logging.
6. **Recommended Decision:** **Option B** — Persistent DB-backed worker queue (`ingestion_jobs`) with atomic claim (`findOneAndUpdate`), startup stale-`PROCESSING` recovery sweep, job-level **`maxRetries: 3`** with persisted exponential backoff `nextRunAt` (`1s, 5s, 15s`) for unexpected/transient crashes (distinct from `<= 2` OCR adapter I/O retries and `0` retries for deterministic validation errors), terminal `FAILED` dead-letter logging, and Layer 3 orchestration (`ADR-002`). *(`PROPOSED` — pending approval).*
7. **Technical Justification:** Achieves `AD-08` ("tracked, retryable, idempotent background jobs") cleanly on top of MongoDB while honoring `AFM-1` (no extra broker infrastructure).
8. **Impact:** *Backend:* Refactor `ingestionWorker.js` to call Layer 3; replace `.catch(() => {})`; add startup stale-job recovery. *DB:* `ingestion_jobs` collection indexed on `{ status, nextRunAt }`. *Testing:* Simulated crash/retry/idempotency tests.
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Simulated worker exception marks job & material `FAILED` with reason; startup sweep recovers interrupted `PROCESSING` jobs; retries never duplicate chunks.

---

## SG-18 — Persistence, Concurrency and Scalability Targets
1. **Gap ID & Title:** `SG-18` — Expected Scale and Performance Targets
2. **Existing Implementation Behaviour:** Single-process Node.js + synchronous `fs.writeFileSync` to `store-data.json` (`store.js:648`).
3. **Original Specification / Requirement:** Spec Gap §8, `AD-06`, `TC-AI-NF-02`, `TC-AI-NF-03`.
4. **Why It Matters:** Synchronous JSON writes cannot support concurrent multi-user writes, atomic uniqueness, or multi-course chunk growth.
5. **Available Decision Options:** (A) Keep JSON file store; (B) Migrate Layer 4/5 to MongoDB + Mongoose (local dev + Atlas staging/prod) targeting student-team college deployment scale (e.g., `50–200` concurrent users, `< 500 ms` CRUD p95, `< 5 s` AI response p95).
6. **Recommended Decision:** **Option B** — Approve baseline academic scale targets (`<= 200` concurrent users, `< 500 ms` standard API p95, `< 5 s` AI Q&A p95) and migrate Layer 4/5 to MongoDB + Mongoose. *(`UNRESOLVED` — team/stakeholder clarification & approval required).*
7. **Technical Justification:** Resolves all file-locking/corruption/RAM-ceiling limits of `store.js` while preserving Layer 1–3 cleanly.
8. **Impact:** *Backend:* Layer 4 MongoDB repositories + connection manager. *Database:* MongoDB collections & indexes. *Testing:* Concurrent write/submission tests (`quiz_attempts`, `enrolments`).
9. **Requires Team Approval:** **Yes**.
10. **Acceptance Criteria:** Concurrent enrolments and quiz submissions enforce unique constraints in MongoDB with zero lost writes or duplicate records.
