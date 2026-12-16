# Phase 3 Formal Readiness Approval Matrix *(MongoDB Integration Gate)*

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Baseline:** Phase 2 Hardening Verified (`20/20` server HTTP/unit tests + `80/80` TDR tests + Vite prod build `PASS`)  
**Prepared:** `2026-12-16T13:51:16+05:30`  
**Phase Gate Status:** **AWAITING EXPLICIT STAKEHOLDER APPROVAL — STOP BEFORE PHASE 3**

> **Strict Classification Standard (Zero Inferred Approvals):**  
> - **`APPROVED`** — Explicitly supported by existing approved project documentation (Lab 3 / Lab 4).  
> - **`PROPOSED`** — Technical/architectural recommendation prepared in Phase 1/2/3 docs; requires explicit stakeholder approval before Phase 3 execution.  
> - **`UNRESOLVED`** — Stakeholder/faculty policy clarification required before locking design or production rules.  
> - **`CONDITIONAL`** — Implementation or activation depends strictly on another unresolved/pending decision (`SG-16` / `ADR-017` or `ADR-007`).  

---

## 1. Master Phase 3 Governance Approval Matrix (Items 1–10)

| # | Phase 3 Governance Item | Current Technical Recommendation & Scope | `APPROVED` Elements | `PROPOSED` Elements *(Awaiting Sign-Off)* | `UNRESOLVED` Elements *(Clarification Required)* | `CONDITIONAL` Elements *(Dependent)* |
|---|---|---|---|---|---|---|
| **1** | **ADR-007: MongoDB and Mongoose** | Use MongoDB + Mongoose behind Layer 4 interfaces in `server/src/config/repositories/mongo/` while retaining `LocalStore` for DB-free `NODE_ENV=test` runs. | Lab 4 persistence independence behind Layer 4 ports (`ADR-004` principle). | Adopting Mongoose ODM + MongoDB persistence (`AFM-1` transition from local JSON), canonical `unitId`/`topicId` schema & mappers, and `<= 2` transient transaction retries (`200/600ms`). | Academic concurrency/scale target justification (`SG-18` `<= 200` users, `< 500ms` CRUD p95). | Switching runtime default driver (`PERSISTENCE_DRIVER=mongo`) is **conditional** on approving `ADR-007` + passing post-migration parity tests. |
| **2** | **ADR-008: Local MongoDB & MongoDB Atlas** | **Option C** hybrid hosting: Local MongoDB (`--replSet rs0`) for dev + MongoDB Atlas (TLS + IP allowlist + least-privilege DB user) for staging/prod switched via `MONGO_URI`. | Local zero-config `npm run dev` workflow principle (`AFM-1`). | Option C split hosting topology, `.env.example` variable names (`MONGO_URI`, `MONGO_DB_NAME`), and Atlas M0/dedicated backup plan. | Approved institutional cloud region & hosting budget tier (`SG-16` / `SG-18`). | Atlas staging/production rollout of student PII is **conditional** on `SG-16` / `ADR-017` cloud privacy clearance. |
| **3** | **ADR-011: Immutable Material Versioning** | Separate immutable `material_versions` collection (`unique(materialId, version)`), atomic transactional chunk deactivation (`v1` -> `active: false`), and storing `{ materialId, version }` on saved messages/quiz answers (`SG-05`). | Lab 4 rule that hidden/inactive chunks are excluded from active retrieval & `{ fileName, pageNumber }` citation contract. | Immutable `material_versions` schema, historical citation enrichment in stored DB records, and multi-document transaction on version switch. | None (`SG-05` technical path clear, awaiting formal sign-off). | Atomic transaction wrapper on activation is **conditional** on replica-set enablement (`ADR-007` / Item 9). |
| **4** | **ADR-012: External File Storage** | Store uploaded raw `PDF`/`DOCX`/`PPTX`/`TXT` binaries outside MongoDB via `fileStorageAdapter` in `FILE_STORAGE_DIR` using UUID `storageKey`, storing only metadata & `checksumSha256` in `material_versions`. | Lab 4 supported formats (`PDF`, `DOCX`, `PPTX`, `TXT`) & Phase 2 magic-byte/basename checks (`SEC-03`). | Local `FILE_STORAGE_DIR` disk adapter (`storageKey`) vs MongoDB GridFS, orphan-file cleanup on rollback, and `20 MB` / `200p` standardization (`SG-03`). | Final storage target for multi-instance deployment (shared volume / S3 / GridFS) & `20 MB`/`200p` confirmation (`SG-03`). | Temporary file rollback hook relies **conditionally** on Mongo transaction outcome (`ADR-007`). |
| **5** | **ADR-017: Privacy & Retention** | Explicit student privacy consent notice at signup/chat, Teacher access scoped to enrolled students in owned courses (`FR-23`), Admin excluded from private student chats/grades, PII-free server logs, and separated retention tiers. | Course-isolated student & teacher data boundaries (`ADR-003` / Lab 4). | Consent notice banner, PII-free logs, and preserving `activities`/`quiz_attempts`/`mastery_records` long-term without auto-expiry TTL. | Retention period duration (`365d` vs semester/indefinite audit), individual student grade visibility approval, and third-party cloud PII consent (`SG-16`). | Auto-expiry `365d` TTL indexes on `messages` (`#20`) and `audit_logs` (`#32`) are **`CONDITIONAL`** on explicit `SG-16` / `ADR-017` sign-off. |
| **6** | **SG-06: Admin Course Permissions (`ADR-010`)** | Enforce mandatory `courseId` scoping in Layer 4, and restrict `Admin` to user/role/catalog-metadata/teacher-assignment/audit governance (`403` on private student chats, individual student scores, or unassigned content writes). | Student enrolment isolation & Teacher `teacherId === user.id` ownership isolation (`Lab 4` / `ADR-003` + Phase 2 HTTP verified). | Option B governance-only `Admin` authorization matrix ([security-architecture-decisions.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/security/security-architecture-decisions.md) Section 2). | Whether `Admin` should keep unrestricted course bypass (current `courseService.js` behavior) or be restricted to governance/metadata unless explicitly assigned. | Modifying `courseService.assertCourseAccess` Admin branch is **conditional** on faculty/stakeholder `SG-06` decision. |
| **7** | **All 17 Physical Collections** | Normalized 17-collection schema embedding `courses.units[].topics[]` & `quiz_attempts.answers[]` and referencing multi-writer/unbounded collections. | `courseId`, `active`, `approved` logical chunk filtering rules (Lab 4). | Full 17 physical collection schemas & relationships (detailed in Section 2 below). | Long-term audit retention scope for `audit_logs` & `messages` (`SG-16`). | Multi-document transaction boundaries across `quiz_attempts`/`activities`/`mastery_records` and `materials`/`material_versions`/`material_chunks` depend **conditionally** on `ADR-007` + Item 9. |
| **8** | **All 33 Documented Indexes** | 31 query-justified unique, compound & course-prefixed `$text` indexes + 2 single-field Date TTL indexes (`#20` & `#32`). Zero compound TTL indexes. | None yet created in MongoDB (`LocalStore` active). | Indexes `#1`–`#19`, `#21`–`#31`, `#33` (`31 PROPOSED`, listed in Section 3 below), including non-authorization warning on `#14`. | Confirming whether `audit_logs` should auto-expire or retain indefinitely (`SG-16`). | Indexes **`#20`** (`messages` `{ createdAt: 1 }`) and **`#32`** (`audit_logs` `{ createdAt: 1 }`) TTL options are **`CONDITIONAL`** on `SG-16` / `ADR-017`. |
| **9** | **Local MongoDB Replica-Set (`rs0`)** | Local dev MongoDB runs as single-node replica set (`mongod --replSet rs0` + `rs.initiate()`) so ACID Mongoose transactions work identically in local dev and Atlas. | None (`LocalStore` has no replica set). | Requiring `--replSet rs0` setup in dev docs & startup transaction readiness check (`ADR-007` / `ADR-008`). | None (technical MongoDB requirement once transactions are used). | Mandatory **conditional** prerequisite for executing Phase 3 transaction code & integration tests. |
| **10** | **Data Migration, Backup & Rollback Strategy** | One-time idempotent JSON-to-Mongo upsert script normalizing legacy `id`/`prerequisiteTopicId` -> `unitId`/`topicId`/`prerequisiteTopicIds[]`, pre-cutover `store-data.json` archive + `mongodump`/`mongorestore`, and `PERSISTENCE_DRIVER=local` rollback switch. | `LocalStore` schema baseline preserved for `NODE_ENV=test`. | Full 4-step migration roadmap, checksum reconciliation, orphan binary handling, backup & rollback procedure (`database-migration-strategy.md`). | Target cutover window & Atlas production backup tier (`M0` manual `mongodump` vs `M10+` cloud snapshots). | Cloud Atlas migration execution is **conditional** on `SG-16` privacy clearance, `ADR-007`/`008` approval, and passing the 80 TDR + 20 HTTP parity suites. |

---

## 2. Status Verification of All 17 Proposed Physical Collections

*(All physical Mongoose collections & schemas are **`PROPOSED`** — pending `ADR-007` approval; none are `APPROVED` without explicit sign-off.)*

| # | Physical Collection | Storage Model | Key References & Isolation Boundary | Approval Status | Conditional Dependency |
|---|---|---|---|---|---|
| 1 | `users` | Separate collection | Self profile / Admin governance; `tokenVersion` | **`PROPOSED`** | `ADR-007`, `ADR-015` |
| 2 | `courses` | Separate *(embeds `units[].topics[]`, `_id: false`)* | `teacherId` → `users`; canonical `unitId`, `topicId`, `prerequisiteTopicIds[]` | **`PROPOSED`** | `ADR-007`, `SG-11` |
| 3 | `enrolments` | Separate collection | `courseId` → `courses`, `studentId` → `users` (`unique(courseId, studentId)`) | **`PROPOSED`** | `ADR-007` |
| 4 | `materials` | Separate collection | `courseId`, `topicId`, `uploadedBy`; logical pointer (`currentVersion`) | **`PROPOSED`** | `ADR-007`, `ADR-011` |
| 5 | `material_versions` | Separate collection | `materialId`, `courseId`; immutable version + external `storageKey` | **`PROPOSED`** | `ADR-007`, `ADR-011`, `ADR-012` |
| 6 | `material_chunks` | Separate collection | `courseId`, `materialId`, `topicId`, `version`; mandatory `courseId` filter | **`PROPOSED`** | `ADR-007`, `ADR-011` |
| 7 | `ingestion_jobs` | Separate collection | `courseId`, `materialId`, `version`; `nextRunAt`, `lockedAt`, `attempts` | **`PROPOSED`** | `ADR-007`, `ADR-014` |
| 8 | `conversations` | Separate collection | `courseId`, `studentId` (`unique(courseId, studentId)`) | **`PROPOSED`** | `ADR-007` |
| 9 | `messages` | Separate collection | `conversationId`, `courseId`, `studentId`; `{ materialId, version }` citations | **`PROPOSED`** *(Schema)* / **`CONDITIONAL`** *(TTL)* | `SG-16` / `ADR-017` controls `createdAt` TTL (`#20`) |
| 10 | `questions` | Separate collection | `courseId`, `topicId`, `materialId`, `materialVersion`, `status` | **`PROPOSED`** | `ADR-007`, `SG-08` |
| 11 | `quiz_attempts` | Separate *(embeds immutable `answers[]`)* | `courseId`, `studentId`, `topicId`, sparse unique `clientAttemptId`; zero TTL | **`PROPOSED`** | `ADR-007` (+ `rs0` tx w/ `#12`/`#13`) |
| 12 | `activities` | Separate collection | `studentId`, `courseId`, `topicId`, `type`; zero TTL | **`PROPOSED`** | `ADR-007` |
| 13 | `mastery_records` | Separate collection | `courseId`, `studentId`, `topicId`, `formulaVersion`; zero TTL | **`PROPOSED`** | `ADR-007`, `SG-10` |
| 14 | `recommendations` | Separate collection | `courseId`, `studentId`, `topicId`, `materialId`; zero TTL | **`PROPOSED`** | `ADR-007`, `SG-11` |
| 15 | `notifications` | Separate collection | `userId`, `courseId`, `topicId`, sparse unique `dedupKey` | **`PROPOSED`** | `ADR-007`, `SG-12` |
| 16 | `feedback` | Separate collection | `courseId`, `studentId`, `reviewedBy`, `targetType`, `targetId` | **`PROPOSED`** | `ADR-007`, `SG-14` |
| 17 | `audit_logs` | Separate collection | `action`, `actorId`, `targetId`, `courseId`, `outcome` | **`PROPOSED`** *(Schema)* / **`CONDITIONAL`** *(TTL)* | `SG-16` / `ADR-017` controls `createdAt` TTL (`#32`) |

---

## 3. Status Verification of All 33 Documented Indexes

*(Summary: **`31 PROPOSED`** + **`2 CONDITIONAL`** = **`33` Total Indexes**; zero invalid compound TTL indexes; **`0`** marked `APPROVED` prior to sign-off.)*

| # | Collection | Index Key Specification | Options / Constraints | Approval Status | Condition / Notes |
|---|---|---|---|---|---|
| 1 | `users` | `{ email: 1 }` | `unique: true` | **`PROPOSED`** | Auth lookup & uniqueness |
| 2 | `users` | `{ role: 1, active: 1 }` | — | **`PROPOSED`** | Admin user filtering |
| 3 | `courses` | `{ code: 1 }` | `unique: true` | **`PROPOSED`** | Enrolment & uniqueness |
| 4 | `courses` | `{ teacherId: 1 }` | — | **`PROPOSED`** | Teacher course listing |
| 5 | `enrolments` | `{ courseId: 1, studentId: 1 }` | `unique: true` | **`PROPOSED`** | `assertCourseAccess` & idempotency |
| 6 | `enrolments` | `{ studentId: 1 }` | — | **`PROPOSED`** | Student catalog lookup |
| 7 | `courses` | `{ "units.topics.topicId": 1 }` | — | **`PROPOSED`** | Canonical `topicId` lookup |
| 8 | `materials` | `{ courseId: 1, active: 1, deletedAt: 1, topicId: 1 }` | — | **`PROPOSED`** | Active/topic material list |
| 9 | `material_versions` | `{ materialId: 1, version: 1 }` | `unique: true` | **`PROPOSED`** | Version uniqueness |
| 10 | `material_versions` | `{ courseId: 1, materialId: 1, version: -1 }` | — | **`PROPOSED`** | Latest version lookup |
| 11 | `material_chunks` | `{ chunkId: 1 }` | `unique: true` | **`PROPOSED`** | Citation ID grounding |
| 12 | `material_chunks` | `{ courseId: 1, active: 1, approved: 1, topicId: 1 }` | — | **`PROPOSED`** | Primary RAG & MCQ query |
| 13 | `material_chunks` | `{ materialId: 1, version: 1 }` | — | **`PROPOSED`** | Atomic version deactivation |
| 14 | `material_chunks` | `{ courseId: 1, text: "text", fileName: "text" }` | `default_language: "english"`, `weights: { fileName: 3, text: 1 }` | **`PROPOSED`** | Advisory candidate pruning only (requires exact `courseId` equality; never substitutes for L2/L3/L4 auth) |
| 15 | `ingestion_jobs` | `{ status: 1, nextRunAt: 1 }` | — | **`PROPOSED`** | Due job claim & backoff sweep |
| 16 | `ingestion_jobs` | `{ courseId: 1, materialId: 1, version: 1 }` | — | **`PROPOSED`** | Material status join |
| 17 | `conversations` | `{ courseId: 1, studentId: 1 }` | `unique: true` | **`PROPOSED`** | 1 conversation per student/course |
| 18 | `messages` | `{ conversationId: 1, createdAt: -1 }` | — | **`PROPOSED`** | Recent `contextTurns` pagination |
| 19 | `messages` | `{ courseId: 1, studentId: 1, createdAt: -1 }` | — *(NO TTL)* | **`PROPOSED`** | Course-scoped history clear/read |
| **20** | `messages` | `{ createdAt: 1 }` | `expireAfterSeconds: 31536000` *(365d)* | **`CONDITIONAL`** | Single-field Date TTL — enabled **only** if `SG-16` / `ADR-017` auto-expiry is approved |
| 21 | `questions` | `{ courseId: 1, status: 1, topicId: 1, difficulty: 1 }` | — | **`PROPOSED`** | Approved MCQ pool & quiz assembly |
| 22 | `quiz_attempts` | `{ studentId: 1, courseId: 1, clientAttemptId: 1 }` | `unique: true, sparse: true` | **`PROPOSED`** | Idempotent duplicate attempt guard |
| 23 | `quiz_attempts` | `{ courseId: 1, studentId: 1, submittedAt: -1 }` | — | **`PROPOSED`** | Rolling window & student trends |
| 24 | `quiz_attempts` | `{ courseId: 1, topicId: 1, submittedAt: -1 }` | — | **`PROPOSED`** | Teacher topic stats & date filters |
| 25 | `activities` | `{ courseId: 1, studentId: 1, topicId: 1, type: 1 }` | — *(zero TTL)* | **`PROPOSED`** | Doubt/read counts for mastery |
| 26 | `activities` | `{ courseId: 1, type: 1, createdAt: -1 }` | — *(zero TTL)* | **`PROPOSED`** | Most-asked doubts aggregation |
| 27 | `mastery_records` | `{ courseId: 1, studentId: 1, topicId: 1 }` | `unique: true` *(zero TTL)* | **`PROPOSED`** | 1 mastery record per student/topic |
| 28 | `recommendations` | `{ courseId: 1, studentId: 1, severity: 1 }` | — *(zero TTL)* | **`PROPOSED`** | Ranked student recommendations |
| 29 | `notifications` | `{ userId: 1, read: 1, createdAt: -1 }` | — | **`PROPOSED`** | Unread count & notification inbox |
| 30 | `notifications` | `{ dedupKey: 1 }` | `unique: true, sparse: true` | **`PROPOSED`** | Alert deduplication guard |
| 31 | `feedback` | `{ courseId: 1, status: 1, createdAt: -1 }` | — | **`PROPOSED`** | Teacher feedback queue & `48h` SLA |
| **32** | `audit_logs` | `{ createdAt: 1 }` | `expireAfterSeconds: 31536000` *(only if approved; else `{ createdAt: -1 }` plain)* | **`CONDITIONAL`** | Single-field Date TTL — depends **strictly** on `SG-16` / `ADR-017` retention sign-off |
| 33 | `audit_logs` | `{ action: 1, createdAt: -1 }` | — | **`PROPOSED`** | Security event filtering |

---

## 4. Explicit Approval Block Required to Unlock Phase 3

No Phase 3 Mongoose dependency installation, schema coding, or database connection will proceed until you explicitly reply confirming:
1. Approval of **`ADR-007`**, **`ADR-008`** (Hosting Option C + local `--replSet rs0`), **`ADR-011`**, and **`ADR-012`** (alongside the **17** collections, **31 `PROPOSED`** indexes, and migration/backup/rollback strategy).
2. Resolution of **`ADR-017` / `SG-16`** (confirming whether **`#20` `messages` TTL** and **`#32` `audit_logs` TTL** are activated at `365d` or adjusted/omitted, and confirming cloud Atlas PII approval).
3. Resolution of **`SG-06` (`ADR-010`)** (`Admin` course-access permissions: governance/metadata-only vs existing bypass).

**STOPPED — AWAITING EXPLICIT STAKEHOLDER APPROVAL BEFORE STARTING PHASE 3.**
