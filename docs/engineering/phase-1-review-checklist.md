# Phase 1 Review & Approval Checklist

**Sign-Off Package:** [phase-1-signoff.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-1-signoff.md)  
**Purpose:** Gatekeeper checklist before starting Phase 2 implementation. Only baseline items verified in existing Lab 3 / Lab 4 documentation are checked `[x]` (`APPROVED`); all Phase 1 recommendations (`PROPOSED`), stakeholder policy questions (`UNRESOLVED`), and dependent TTL rules (`CONDITIONAL`) remain unchecked `[ ]` pending explicit sign-off.

---

## 0. Baseline Pre-Approved Decisions (`APPROVED` via Lab 3 / Lab 4 Documentation)
- [x] **Lab 4 Verbatim Services (`APPROVED`):** Exact 5 CommonJS functions (`ingestAndIndexMaterial`, `retrieveCourseContext`, `generateGroundedAnswer`, `attachSourceCitations`, `handleFollowUpRequest`) retained without alteration.
- [x] **Lab 3 Section B3 Layout (`APPROVED`):** Top-level `client/src/` and `server/src/{config,models,middleware,modules,workers}` folder structure preserved.
- [x] **SG-07 (`APPROVED`):** Topic association derived from highest-scoring chunk (`topChunk.topicId || null`).
- [x] **SG-03 Formats (`APPROVED`):** Supported material formats limited to `PDF`, `DOCX`, `PPTX`, `TXT`.
- [x] **SG-01 Grounding Rules (`APPROVED`):** Answers grounded strictly in approved active chunks with `{ fileName, pageNumber }` citations and zero-fabrication out-of-scope handling.
- [x] **SG-06 Core Isolation (`APPROVED`):** Enrolment-verified Student access, owner-only Teacher course access, and mandatory Layer 4 `courseId` retrieval filtering.

---

## 1. Specification Gap Sign-Off (`SG-01`–`SG-18` — Unchecked Pending Approval)
- [ ] **SG-01** `[PROPOSED]`: Approve `0.60` production AI relevance threshold (aligning API with TDR).
- [ ] **SG-02** `[PROPOSED]`: Approve `5000 ms` target / `8000 ms` upstream LLM timeout (`504` on expiry, `0` interactive chat timeout retries).
- [ ] **SG-03 Limits** `[PROPOSED]`: Approve `20 MB` max upload size & `200 pages` max page limit across API and UI.
- [ ] **SG-04** `[UNRESOLVED]`: Confirm OCR engine & language(s) (`eng`), min text density (`< 20` chars), **`<= 2` transient OCR adapter I/O retries** (`500 ms`/`1500 ms`), and `0` retries on deterministic validation failures.
- [ ] **SG-05** `[PROPOSED]`: Approve immutable `material_versions` + `{ materialId, version }` historical citation traceability.
- [ ] **SG-06 & SG-16** `[UNRESOLVED / CONDITIONAL]`: Confirm **Admin** authorization scope (metadata/user governance only vs course-content inspection), **Teacher** individual student grade visibility, and **`CONDITIONAL`** `365d` single-field `{ createdAt: 1 }` TTL on `messages` & `audit_logs` (retaining `activities`/`quiz_attempts`/`mastery_records` long-term).
- [ ] **SG-08** `[PROPOSED]`: Approve quiz repeat-avoidance window (`2` prior attempts), 4 distinct options, and distractor quality standard.
- [ ] **SG-09 & SG-10** `[PROPOSED]`: Approve rolling 2-attempt adaptive difficulty rules (`>= 80` hard, `50–79` medium, `< 50` easy) and explicit mastery weights (`0.70/0.15/0.15` − doubt penalty, `75/50`).
- [ ] **SG-11** `[PROPOSED]`: Approve canonical `topicId` + `prerequisiteTopicIds[]` DAG model preserving both unmet prerequisite and weak target topic.
- [ ] **SG-12** `[UNRESOLVED]`: Confirm struggling-topic alert min sample size (`>= 3` attempts) & ratio (`>= 0.40` scoring `< 60%`) plus reminder schedule.
- [ ] **SG-13** `[UNRESOLVED]`: Confirm Teacher dashboard filter fields (`topicId`, `fromDate`, `toDate`) and PDF export scope.
- [ ] **SG-14** `[PROPOSED]`: Approve `48h` feedback review SLA and student notification on resolution.
- [ ] **SG-15** `[PROPOSED / UNRESOLVED]`: Approve local hardening (`Student`-only signup, Admin-provisioned staff, password `>= 8` chars, mandatory `AUTH_SECRET`, `tokenVersion`) and confirm institutional SSO remains **`DEFERRED`**.
- [ ] **SG-17 & SG-18** `[PROPOSED / UNRESOLVED]`: Approve DB-backed `ingestion_jobs` queue (`maxRetries: 3`, `1s/5s/15s` backoff, stale recovery — distinct from OCR/AI/DB retry policies) and target academic scale (`<= 200` concurrent users).

---

## 2. Architecture, Security & Retry Sign-Off (`ADR-001`–`ADR-017`)
- [ ] Confirm Lab 3 `ADR-001` *(Selected — detailed confirmation pending)* & `ADR-002`–`ADR-005` *(Proposed — team approval required)*, and explicitly approve/clarify `ADR-006`–`ADR-017`.
- [ ] `[PROPOSED]` Approve Layer 2/Worker refactoring plan (`authMiddleware.js`, `assistantRoutes.js`, `materialRoutes.js`, `quizRoutes.js`, `ingestionWorker.js`, `adapters.js` → `config/repositories/` + `config/adapters/` inside Lab 3 B3 folders, `store.js`) keeping Lab 4's 5 functions verbatim.
- [ ] `[PROPOSED]` Approve Phase 2 security controls (`SEC-01`–`SEC-08`) and 4 separated retry policies.
- [ ] `[DEFERRED]` Confirm external LLM SDK integration (e.g., Gemini API) remains deferred out of Phase 1 and Phase 2 behind Layer 4 `llmAdapter`.

---

## 3. MongoDB Design & Hosting Sign-Off (`Phase 3 Entry Gate`)
- [ ] `[PROPOSED]` Approve **17 physical MongoDB collections** (canonical `unitId`/`topicId` inside `courses.units[].topics[]`, normalized `material_versions` and `messages`) and **33 candidate indexes** (`31 PROPOSED` + `2 CONDITIONAL` single-field Date TTL indexes `#20` & `#32` + course-prefixed `{ courseId: 1, text: "text", fileName: "text" }`).
- [ ] `[PROPOSED]` Approve external binary file storage (`FILE_STORAGE_DIR` via UUID `storageKey`) outside MongoDB (`ADR-012`).
- [ ] `[PROPOSED]` Approve **Option C Hosting** (Local MongoDB `rs0` for dev + MongoDB Atlas for staging/prod via `MONGO_URI`).

---

## 4. Phase 1 Checkpoint & Read-Only Verification Gate
- [x] Zero application source files modified (`client/`, `server/`).
- [x] Zero tests modified (`server/test/`, `ai-assistant-tests/`).
- [x] Zero packages installed (`package.json`, `package-lock.json` untouched).
- [x] No MongoDB connection, Mongoose schema, or Gemini integration added.
- [x] Complete Phase 1 sign-off & review documentation package assembled ([phase-1-signoff.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/engineering/phase-1-signoff.md)).
- [ ] **Stakeholder Sign-Off Received:** Explicit team/instructor approval granted for Phase 2 Entry *(Phase 2 coding blocked until checked)*.
