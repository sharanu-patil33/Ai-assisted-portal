# Phase 1 Architecture & Database Decision Package

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Phase:** 1 — Architecture Decisions and Design Finalization *(Design & Decision Only — No Implementation)*  
**Baseline Commit:** `15f55785b7006fe033e36bfa70084cce0b3dcb01` (`main`)

---

## 1. Executive Decision Summary

This package resolves the architectural, specification, database, and security ambiguities identified during Phase 0 so the team can approve a single cohesive blueprint before Phase 2 coding begins.

| Area | Key Recommendation | Approval Status | Detailed Document |
|---|---|---|---|
| **Specification Gaps (`SG-01`–`SG-18`)** | 1 Full `APPROVED` (`SG-07`) + 3 Partial `APPROVED` (`SG-01`/`03`/`06`); 10 `PROPOSED`; 7 `UNRESOLVED` | `PROPOSED` / `UNRESOLVED` | [specification-gap-decisions.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/requirements/specification-gap-decisions.md) |
| **Five-Layer Architecture** | Refactor L2 (`authMiddleware`, `assistantRoutes`, `materialRoutes`, `quizRoutes`) and `ingestionWorker` to call L3 only; split L4 `config/repositories/` from `config/adapters/` (Lab 3 B3 compliant); preserve Lab 4's 5 verbatim functions | `ADR-001` selected; `ADR-006`/`009` `PROPOSED` | [target-architecture.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/target-architecture.md) |
| **MongoDB & Schema** | **17 physical collections** (canonical `unitId`/`topicId` in embedded `courses.units[].topics[]`), Mongoose behind L4 repositories, external UUID binary storage, multi-doc transactions | `ADR-007`, `011`, `012` `PROPOSED` | [database-schema-design.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-schema-design.md) |
| **Indexes & Hosting** | 33 query-justified indexes (31 `PROPOSED` + 2 `CONDITIONAL` single-field Date TTL indexes for `messages` & `audit_logs`, course-prefixed `$text` index); **Option C** hosting | `ADR-008` `PROPOSED`; TTL `CONDITIONAL` | [database-index-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-index-strategy.md), [database-migration-strategy.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/database-migration-strategy.md) |
| **Security Architecture** | Close `SEC-01` (`Admin`/`Teacher` self-registration), enforce `AUTH_SECRET` + `tokenVersion` revocation (`SEC-02`), upload magic bytes (`SEC-03`), route prompt-injection/length guards (`SEC-04`), CSV/header escaping (`SEC-05`), rate limits (`SEC-06`) | `ADR-010`, `013`, `015`–`017` Pending Approval | [security-architecture-decisions.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/security/security-architecture-decisions.md) |
| **ADR Register** | Preserves Lab 3 `ADR-001`–`ADR-005` and extends with `ADR-006`–`ADR-017` | Pending Approval | [architecture-decision-records.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/architecture-decision-records.md) |

---

## 2. Recommended Phased Execution Roadmap *(After Approval)*

1. **Phase 2 — Security, Error Handling & L2/L3/Worker Boundary Fixes (Pre-MongoDB):**
   - Fix `SEC-01`–`SEC-08`, worker `.catch()`, `InfrastructureError`/`SyntaxError` mapping, and L2→L3→L4 decoupling while keeping `LocalStore` active and all 88 existing tests green.
2. **Phase 3 — MongoDB + Mongoose Integration (Layer 4/5):**
   - Implement Mongoose models, L4 Mongo repositories, `fileStorageAdapter`, persistent `ingestion_jobs`, and idempotent JSON-to-MongoDB migration script.
3. **Phase 4 — Missing Functional Scope & Comprehensive QA:**
   - Implement `FR-06` delete API, `FR-09` approval toggle, `FR-20`/`FR-23` dynamic reminders & alerts, `FR-22` PDF export & filters, full `FR-01`–`FR-24` HTTP test suite, and frontend/accessibility tests.
