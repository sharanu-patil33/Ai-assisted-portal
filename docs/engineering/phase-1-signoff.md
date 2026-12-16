# Phase 1 Formal Sign-Off & Checkpoint Package

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Baseline Commit:** `15f55785b7006fe033e36bfa70084cce0b3dcb01` (`main`)  
**Prepared:** `2026-12-16T12:07:13+05:30`  
**Checkpoint Status:** **PHASE 1 DOCUMENTATION COMPLETE — AWAITING EXPLICIT STAKEHOLDER SIGN-OFF BEFORE PHASE 2**

> **Decision Governance Rule:**  
> Only decisions explicitly supported by existing approved project documents (**Lab 3 / Lab 4**) carry status **`APPROVED`**. All new Phase 1 design recommendations remain **`PROPOSED`**, open policy questions remain **`UNRESOLVED`**, dependent TTL indexes remain **`CONDITIONAL`**, and out-of-scope external integrations (e.g., Gemini API, institutional SSO) remain **`DEFERRED`**. Zero application code, tests, dependencies, database configurations, or environment variables were modified.

---

## 1. Approved Architecture Decisions (`APPROVED` Baseline Only)

The following architectural and domain rules are **`APPROVED`** directly by existing Lab 3 / Lab 4 documentation and preserved unchanged:

| ID / Artifact | Decision Summary | Status | Authority / Source |
|---|---|---|---|
| **Lab 4 Verbatim Services** | Exact signatures, rule order (`R1`–`R4`), `TypeError` guards, and return shapes of `ingestAndIndexMaterial`, `retrieveCourseContext`, `generateGroundedAnswer`, `attachSourceCitations`, and `handleFollowUpRequest`. | **`APPROVED`** | Lab 4 Section 8, `ingestionService.js`, `assistantService.js` |
| **Lab 3 Section B3 Layout** | Exact top-level directory baseline (`client/src/{components,pages,dashboards,chatbot,quizzes,services}` and `server/src/{config,models,middleware,modules,workers}`). | **`APPROVED`** | Lab 3 Section B3 & Project Spec |
| **SG-07** | Topic association derived from highest-scoring chunk (`topChunk.topicId || null`). | **`APPROVED`** | Lab 4 `IR-02` (`assistantService.js:57-63`) |
| **SG-03 (Formats Only)** | Supported material upload file formats restricted to `PDF`, `DOCX`, `PPTX`, `TXT`. | **`APPROVED`** | Lab 4 `ingestionService.js:3` |
| **SG-01 (Grounding Rules Only)** | Answers must use approved/active chunks, cite `{ fileName, pageNumber }`, track `usedChunkIds`, and refuse fabricated answers when out of scope (`FR-09`, `FR-10`, `FR-12`). | **`APPROVED`** | Lab 4 `assistantService.js` |
| **SG-06 (Core Student/Teacher Isolation)** | Enrolment-checked Student access, owner-only Teacher course access, and strict Layer 4 `courseId` scoping in retrieval. | **`APPROVED`** | Lab 3 `ADR-003` & Lab 4 `retrieveCourseContext` |

**Note on Existing Lab 3 `ADR-001`–`ADR-005` (Preserved Statuses):**
- **`ADR-001`** *(Layered modular application structure)*: `Selected by team (final architecture); detailed confirmation pending` (remediation plan in `ADR-006` / `ADR-009` is **`PROPOSED`**).
- **`ADR-002`–`ADR-005`**: `Proposed — team approval required` (pending formal team confirmation alongside Phase 1 ADRs).

---

## 2. Database Design Decisions (Existing Baseline vs. Pending Proposal)

- **`APPROVED` Database Rules:** Existing Lab 4 rule requiring course-scoped, active, teacher-approved chunk retrieval (`{ courseId, active: true, approved: true }`) in `retrievalAdapter`.
- **`PROPOSED` / `CONDITIONAL` / `UNRESOLVED` MongoDB Design (Requires Explicit Sign-Off Before Phase 3):**
  1. **Database Engine & Driver (`ADR-007` — `PROPOSED`):** MongoDB + Mongoose behind Layer 4 interfaces in `server/src/config/repositories/mongo/` (preserving `LocalStore` adapter for zero-DB unit tests).
  2. **Hosting Strategy (`ADR-008` — `PROPOSED`):** **Option C** — Local MongoDB (`--replSet rs0` for transaction parity) in development + MongoDB Atlas in staging/production via `MONGO_URI`.
  3. **Exact 17 Physical Collections (`PROPOSED`):** `users`, `courses` *(embedding `units[].topics[]` with `_id: false`)*, `enrolments`, `materials`, `material_versions`, `material_chunks`, `ingestion_jobs`, `conversations`, `messages`, `questions`, `quiz_attempts` *(embedding `answers[]`)*, `activities`, `mastery_records`, `recommendations`, `notifications`, `feedback`, `audit_logs` ([database-schema-design.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-schema-design.md)).
  4. **Canonical Schema IDs & Legacy Mapper (`PROPOSED`):** Canonical `unitId`, `topicId`, and `prerequisiteTopicIds[]` across MongoDB and API DTOs; Layer 4 `CourseRepository` and JSON migration mappers normalize legacy JS `unit.id` / `topic.id` / `prerequisiteTopicId`.
  5. **33 Candidate Indexes ([database-index-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-index-strategy.md)):**
     - **31 `PROPOSED` indexes** (unique, compound, and course-prefixed text index `{ courseId: 1, text: "text", fileName: "text" }` with documented equality-prefix/single-index/stemming limits and explicit warning that indexes do **not** enforce authorization).
     - **2 `CONDITIONAL` single-field Date TTL indexes:** `messages` Index `#20` (`{ createdAt: 1 }`, `expireAfterSeconds: 31536000`) and `audit_logs` Index `#32` (`{ createdAt: 1 }`, `expireAfterSeconds: 31536000` only if `SG-16`/`ADR-017` auto-expiry is approved; zero compound TTL indexes remain).
     - **Long-Term Academic Analytics (`PROPOSED`):** Zero TTL on `quiz_attempts`, `activities`, `mastery_records`, and `recommendations`.
  6. **External Binary Storage (`ADR-012` — `PROPOSED`):** Raw `PDF`/`DOCX`/`PPTX`/`TXT` binaries remain outside MongoDB in `FILE_STORAGE_DIR` (UUID `storageKey`).

---

## 3. Security Design Decisions (Existing Baseline vs. Pending Controls)

- **`APPROVED` Security Baseline:** Course-level isolation for Students (enrolment-checked) and Teachers (course ownership) plus zero-fabrication out-of-scope refusal (`ADR-003` / Lab 4).
- **Pending Security Controls (`docs/security/security-architecture-decisions.md` — None Applied in Phase 1):**
  - **`PROPOSED`:** Student-only public self-registration + Admin provisioning (`SEC-01`, `ADR-015`); mandatory `>= 32`-char `AUTH_SECRET` + `tokenVersion` revocation (`SEC-02`, `ADR-015`); extension + MIME + magic-byte validation + UUID `storageKey` (`SEC-03`, `ADR-012`); production HTTP prompt-injection, `1000`-char limit & XSS guards (`SEC-04`, `ADR-013`); `courseCode` regex & CSV formula escaping (`SEC-05`); explicit `CORS_ORIGIN`, Helmet, rate limiting & 5xx error masking (`SEC-06`, `ADR-016`); dev-only gating of UI demo buttons (`SEC-07`); `>= 8`-char passwords & failed-login / `403` audit logging (`SEC-08`, `ADR-016`).
  - **`UNRESOLVED`:** `Admin` least-privilege course-access boundary (`SG-06` / `ADR-010` / `SEC-07`) and student-PII retention duration (`SG-16` / `ADR-017`).

---

## 4. Complete ADR Status Register (`ADR-001` to `ADR-017`)

| ADR ID | Title | Current Formal Status |
|---|---|---|
| **ADR-001** | Layered modular application structure | `Selected by team (final architecture); detailed confirmation pending` *(Lab 3)* |
| **ADR-002** | Background ingestion with explicit lifecycle states | `Proposed — team approval required` *(Lab 3)* |
| **ADR-003** | Course and role authorization at service and data boundaries | `Proposed — team approval required` *(Lab 3)* *(Core isolation rule `APPROVED` via Lab 4)* |
| **ADR-004** | AI services behind replaceable adapters | `Proposed — team approval required` *(Lab 3)* |
| **ADR-005** | Centralized mastery, adaptive and recommendation rules | `Proposed — team approval required` *(Lab 3)* |
| **ADR-006** | Strict layer-boundary enforcement & L2/Worker refactoring | **`PROPOSED`** |
| **ADR-007** | MongoDB with Mongoose as primary persistence engine | **`PROPOSED`** |
| **ADR-008** | Hybrid database hosting strategy (Option C: Local `rs0` + Atlas) | **`PROPOSED`** |
| **ADR-009** | Dedicated Layer 4 repository/adapter separation inside Lab 3 `config/` tree | **`PROPOSED`** |
| **ADR-010** | Course-level data isolation & explicit Admin governance boundary | **`UNRESOLVED`** *(Admin boundary clarification required; core isolation `APPROVED` via Lab 4)* |
| **ADR-011** | Immutable `material_versions` & traceable historical citations | **`PROPOSED`** |
| **ADR-012** | External binary file storage outside MongoDB (`FILE_STORAGE_DIR`) | **`PROPOSED`** |
| **ADR-013** | Standardized AI, extraction & OCR adapter contracts with distinct retry/security guardrails | **`PROPOSED`** |
| **ADR-014** | Persistent DB-backed worker queue (`maxRetries: 3`, `1s/5s/15s` backoff, stale recovery) | **`PROPOSED`** |
| **ADR-015** | Hardened local authentication & revocation / institutional SSO seam | **`PROPOSED`** *(local auth)* / **`UNRESOLVED`** *(SSO scope — `SG-15`)* |
| **ADR-016** | Domain + Infrastructure error taxonomy, transient DB retries & security audit logging | **`PROPOSED`** |
| **ADR-017** | Data privacy, individual grade visibility & multi-tier retention policy | **`UNRESOLVED`** *(privacy scope)* / **`CONDITIONAL`** *(single-field TTL indexes)* |

---

## 5. Remaining Unresolved & Conditional Decisions

Full options, trade-offs, 4 separated retry policies, and 7 conflict resolutions remain consistently tracked in [phase-1-approval-matrix.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-1-approval-matrix.md) and [specification-gap-decisions.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/requirements/specification-gap-decisions.md):

- **`UNRESOLVED` Stakeholder / Faculty Decisions (`7`):**
  1. **SG-04:** Target OCR engine & language scope (`eng`-only recommended MVP vs multilingual).
  2. **SG-06 / ADR-010:** Admin unrestricted bypass vs governance/metadata-only boundary.
  3. **SG-12:** Minimum class attempt threshold (`minAttempts >= 3` / `>= 30%`) & notification schedule.
  4. **SG-13:** Teacher analytics topic/date filters & PDF export engine/layout.
  5. **SG-15 / ADR-015:** Institutional OIDC/SAML SSO inclusion in MVP vs deferred.
  6. **SG-16 / ADR-017:** Privacy notice text, teacher visibility of enrolled student grades (`FR-23`), and `365d` vs indefinite retention.
  7. **SG-18:** Academic deployment scale NFR targets (`<= 200` concurrent users, `< 500 ms` CRUD p95).
- **`CONDITIONAL` Database Decisions (`2`):**
  - Single-field `{ createdAt: 1 }` `365d` TTL index on **`messages`** (`#20`) and **`audit_logs`** (`#32`) — gated exclusively on `SG-16` / `ADR-017` retention sign-off.
- **`PROPOSED` Recommendations Awaiting Explicit Sign-Off:**
  - `SG-01` (`0.60` relevance cutoff), `SG-02` (`5000 ms`/`8000 ms` timeout), `SG-03` (`20 MB`/`200` pages), `SG-05` (immutable `material_versions`), `SG-08` (2-attempt repeat exclusion + 4 distinct options), `SG-09` (rolling 2-attempt `80/50` adaptive difficulty), `SG-10` (fixed `0.70/0.15/0.15` mastery formula), `SG-11` (`prerequisiteTopicIds[]` DAG preserving weak target), `SG-14` (`48h` feedback SLA + notification), `SG-17` (persistent `ingestion_jobs`), the **4 separated retry policies**, and all **7 conflict resolutions**.

---

## 6. Deferred Decisions (`DEFERRED`)

| Decision Area | Why Deferred | Interface Seam Preserved |
|---|---|---|
| **External LLM SDK Integration (e.g., Gemini API)** | Not authorized in Phase 1/2 (`AFM-1` compliance & pending `SG-16` external PII consent); explicitly excluded from Phase 1/2 work. | Layer 4 `llmAdapter` interface (`server/src/config/adapters/`, `ADR-004` / `ADR-013`). |
| **Institutional SSO (OIDC / SAML)** | Blocked pending institute IdP configuration (`SG-15` Option B); local hardened auth addresses `SEC-01`–`SEC-02` first. | Layer 4 `authProviderAdapter` seam (`ADR-015`). |
| **Multilingual / Non-English OCR Models** | Pending `SG-04` language scope confirmation; English (`eng`) OCR adapter prioritized if binary OCR is approved. | Layer 4 `ocrAdapter` config (`ADR-004` / `ADR-013`). |
| **External Queue Broker (Redis / BullMQ)** | Unneeded at academic scale (`<= 200` users) and violates `AFM-1`; MongoDB-backed `ingestion_jobs` handles durability. | Layer 4 `jobQueueAdapter` interface (`ADR-014`). |

---

## 7. Phase 2 Entry Criteria *(Security, Error-Handling & Layer-Boundary Hardening on Existing Store)*

Phase 2 coding may begin **only after** the following gates pass:
1. Stakeholder sign-off on Phase 2 policy parameters: `SG-01` (`0.60`), `SG-02` (`8000 ms`), `SG-03` (`20 MB`/`200p`), `SG-06` Admin boundary (`ADR-010`), `SG-08`–`SG-11`, `SG-14`, `SG-15` local hardening (`SEC-01`–`SEC-08`), `SG-17`, and the 4 retry policies.
2. Stakeholder approval of `ADR-006` (L2/Worker→L3 refactoring), `ADR-009` Option B (`config/repositories/` + `config/adapters/` inside Lab 3 B3 folders), `ADR-013`, `ADR-014`, `ADR-015`, and `ADR-016`.
3. Baseline test protection confirmed: all **88 existing tests** (`8` Lab 4 + `80` AI Assistant TDR) remain passing and Lab 4's 5 functions remain untouched verbatim.
4. Explicit Phase 2 scope lock: **No MongoDB connection, no Mongoose install, and no Gemini/external LLM SDK integration** during Phase 2.

---

## 8. Phase 3 MongoDB Integration Prerequisites

Phase 3 database integration may begin **only after**:
1. Phase 2 refactoring passes all security, HTTP, RBAC, error-handling, and layer-boundary verification tests.
2. Explicit stakeholder approval of `ADR-007` (MongoDB + Mongoose), `ADR-008` (Hosting Option C: Local `rs0` + Atlas), `ADR-011` (`material_versions`), `ADR-012` (`FILE_STORAGE_DIR`), canonical `unitId`/`topicId` mapping, all **17 physical collections**, and **33 indexes** (with explicit confirmation of whether `CONDITIONAL` `365d` TTL applies under `SG-16` / `ADR-017`).
3. Stakeholder/faculty clearance of `SG-16` privacy & cloud Atlas student data residency terms.
4. Environment & local dev setup ready: MongoDB single-node replica set (`--replSet rs0`) documented for local transaction parity; environment variable names (`MONGO_URI`, `MONGO_DB_NAME`, `AUTH_SECRET`, `FILE_STORAGE_DIR`) configured locally without committing secrets.

---

## 9. Formal Sign-Off Record *(Pending Team / Faculty Signatures)*

| Sign-Off Gate | Reviewer / Approver | Decision Outcome | Date |
|---|---|---|---|
| **Phase 1 Documentation Completeness** | Engineering Audit & Architecture Review | Complete (Zero code/config changes) | `2026-12-16` |
| **Proposed SG & ADR Approvals (`Phase 2 Entry`)** | Project Lead / Instructor | *[ ] Approved / [ ] Revisions Requested* | *Pending* |
| **MongoDB 17-Collection, TTL & Atlas Approval (`Phase 3 Entry`)** | Project Lead / Faculty / Privacy Reviewer | *[ ] Approved / [ ] Revisions Requested* | *Pending* |
