# Five-Layer Architecture Compliance Audit

**Reference Standard:** Lab 3 Architecture Design — Section B2 & `ADR-001` through `ADR-005`  
**Audit Mode:** Read-only inspection of all imports, responsibilities, and dependencies in `client/src/` and `server/src/`.

---

## 1. Intended Five-Layer Architecture (`ADR-001`)

| Layer | Responsibility | Permitted Dependencies |
|---|---|---|
| **Layer 1: Presentation (`client/`)** | UI rendering only; no business rules | Layer 2 HTTP API via `client/src/services/` only |
| **Layer 2: API / Application (`server/src/app.js`, `middleware/`, `*Routes.js`)** | Request/file validation, auth & RBAC, course-access orchestration, domain error → HTTP JSON mapping | Layer 3 only |
| **Layer 3: Domain / Business Modules (`server/src/modules/*/*Service.js`)** | All business rules, lifecycle state, grounding, mastery, grading, recommendations | Layer 4 interfaces + acyclic Layer 3 module interfaces |
| **Layer 4: Data Access & Integration (`adapters`, `repositories`)** | Persistence repositories (enforcing `courseId` at boundary), search index, file extraction, OCR, LLM, job queue | Layer 5 only |
| **Layer 5: Persistence & External Resources (`store.js`, `store-data.json`, future MongoDB)** | Data storage and external services | None |
| **Background Workers (`server/src/workers/`)** | Async extraction, OCR, indexing, alerts, retries | **Layer 3 only** |

---

## 2. File-by-File Layer Mapping & Compliance Table

| File / Module | Current Layer(s) | Expected Layer | Violation | Severity | Recommendation |
|---|---|---|---|---|---|
| `client/src/**/*` | Layer 1 | Layer 1 | None (uses `apiClient.js` & `platformService.js` only) | **None** | Keep strict; move demo credentials out of `LoginPage.jsx` |
| `server/src/app.js` | Layer 2 (Composition Root) | Layer 2 | Instantiates `createAdapters()` (expected at composition root) | **None** | Add `rateLimiter` & `helmet` in Phase 2 |
| `server/src/middleware/authMiddleware.js` | Layer 2 | Layer 2 | **Skips Layer 3:** line 13 calls `adapters.repos.users.findById(payload.sub)` directly | **HIGH** | Route lookup through `authService.resolveSessionUser(token, userRepo)` |
| `server/src/middleware/errorHandler.js` | Layer 2 | Layer 2 | Missing `InfrastructureError` & JSON `SyntaxError` mapping; `line 38` leaks `err.message` in non-prod | **MEDIUM** | Add `SyntaxError` (400) & `InfrastructureError` (502/503) mappings |
| `server/src/models/domainErrors.js` | Shared Domain Model | Layer 3 Model | `OutOfScopeError` is unused; lacks `InfrastructureError` separation | **LOW** | Align `OutOfScopeError` usage & separate infrastructure errors |
| `server/src/modules/auth/authService.js` | Layer 3 | Layer 3 | Direct `require("crypto")` + `process.env.AUTH_SECRET` (`lines 4, 14`) instead of injected config/crypto adapter | **LOW** | Inject `tokenConfig` / crypto adapter from composition root |
| `server/src/modules/courses/courseService.js` | Layer 3 | Layer 3 | Admin unconditionally bypasses `requireTeacherOwnership` (`lines 20-26`) | **MEDIUM** | Enforce explicit `SG-16` Admin scope rule |
| `server/src/modules/materials/materialService.js` | Layer 3 | Layer 3 | Inconsistent DI: `createOrUpdateMaterial` takes `repos`, `setMaterialVisibility` takes `(..., repos, indexAdapter)` | **LOW** | Standardize injected repository/adapter bundle |
| `server/src/modules/materials/materialRoutes.js` | Layer 2 | Layer 2 | **Skips Layer 3:** `line 69` calls `adapters.repos.materials.findById(...)` directly; `lines 63-66` imports & triggers `ingestionWorker` directly from HTTP route | **HIGH** | Return updated material from Layer 3 & decouple job dispatch behind Layer 4 `jobQueue` adapter |
| `server/src/modules/ingestion/ingestionService.js` | Layer 3 (Lab 4 verbatim) | Layer 3 | **Compliant** (calls `ocrAdapter`, `textExtractor`, `indexAdapter` only) | **None** | Keep verbatim; add outer Layer 3 job-orchestration wrapper if needed |
| `server/src/modules/ai-assistant/assistantService.js` | Layer 3 (Lab 4 verbatim) | Layer 3 | **Compliant** (calls `retrievalAdapter`, `llmAdapter` only) | **None** | Keep verbatim |
| `server/src/modules/ai-assistant/assistantRoutes.js` | Layer 2 | Layer 2 | **Skips Layer 3 & holds business logic:** `lines 15, 60, 89, 92, 125, 165, 185` call `adapters.repos.conversations` & `activities` directly; orchestrates chat history & doubt logging in Layer 2 | **HIGH** | Move conversation persistence & `AI_DOUBT` tracking into a Layer 3 orchestrator function calling the 4 verbatim Lab 4 functions |
| `server/src/modules/quizzes/quizRoutes.js` | Layer 2 | Layer 2 | `line 84` orchestrates `analyticsService.determineAdaptiveDifficulty` directly in Layer 2 | **LOW** | Move adaptive quiz assembly into `quizService` |
| `server/src/modules/quizzes/quizService.js` | Layer 3 | Layer 3 | Takes full `adapters` in `generateMcqsForTopic` (`line 16`) vs `repos` in `listQuestions`/`reviewQuestion` | **LOW** | Standardize DI contract |
| `server/src/modules/assessment/assessmentService.js` | Layer 3 | Layer 3 | **Compliant** | **None** | Add `questionVersion` snapshot per answer (`AD-04`) |
| `server/src/modules/analytics/analyticsService.js` | Layer 3 | Layer 3 | **Compliant** (pure domain calculations via `repos`) | **None** | Document approved `SG-09`/`SG-10`/`SG-12` constants |
| `server/src/modules/recommendations/recommendationService.js` | Layer 3 | Layer 3 | **Compliant** (acyclic dependency on `courses` & `analytics`) | **None** | Fix prerequisite-dedup dropping target weak topic |
| `server/src/modules/feedback/feedbackService.js` | Layer 3 | Layer 3 | **Compliant** | **None** | Add student notification on resolution |
| `server/src/modules/notifications/notificationService.js` | Layer 3 | Layer 3 | **Compliant** (`createNotification` is dead code) | **LOW** | Wire into assessment/analytics/worker flows |
| `server/src/workers/ingestionWorker.js` | Background Worker | Worker (calls L3 only) | **Skips Layer 3:** `lines 16-84` directly read/update `adapters.repos.jobs` & `materials`; `line 90` swallows `.catch(() => {})` | **HIGH** | Move job/material state transitions into Layer 3 `ingestionOrchestrator` / `materialService`; log & mark unexpected errors `FAILED` |
| `server/src/config/adapters.js` | Layer 4 (Mixed) | Layer 4 (Repositories + Adapters separated) | Mixes all 12 persistence `repos` (`lines 411-682`) with AI/OCR/extraction adapters (`lines 102-408`) and leaks raw `store` (`line 691`) | **MEDIUM** | Split into dedicated `repositories/` and `adapters/` behind clear interfaces; remove raw `store` export |
| `server/src/config/store.js` | Layer 5 (+ Domain leak) | Layer 5 | `lines 10-14` duplicate `hashPassword` domain logic; `store-data.json` stored inside `src/config/` | **MEDIUM** | Move runtime data outside `src/`, remove `hashPassword` duplication, surface I/O errors |

---

## 3. Verified Import & Dependency Map

```text
Layer 2 (*Routes.js, authMiddleware.js)
  ├──► Layer 3 (*Service.js)                 [Compliant]
  ├──► Layer 4 (adapters.repos)              [VIOLATION: authMiddleware, assistantRoutes, materialRoutes]
  └──► Workers (ingestionWorker.js)          [Coupling: materialRoutes directly calls worker instead of Layer 4 jobQueue]

Layer 3 (*Service.js)
  ├── courses/courseService.js      ◄── materials, quizzes, assessment, analytics, feedback
  ├── analytics/analyticsService.js ◄── recommendations
  ├── auth, ingestion, ai-assistant, notifications  (no intra-Layer-3 dependencies)
  └──► Layer 4 interfaces (injected repos / adapters)

Workers (ingestionWorker.js)
  ├──► Layer 3 (ingestionService.ingestAndIndexMaterial)   [Compliant]
  └──► Layer 4 (adapters.repos.jobs, adapters.repos.materials) [VIOLATION]

Layer 4 (config/adapters.js)
  └──► Layer 5 (config/store.js -> store-data.json)
```

- **Circular Dependencies:** **0 circular dependencies** detected in Layer 3 or Layer 2.

---

## 4. Recommended Architecture Corrections

*(Detailed Layer 1–5 contracts, I/O boundaries, and file-by-file refactoring plan finalized in Phase 1: see [target-architecture.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/target-architecture.md) and `ADR-006` / `ADR-009` in [architecture-decision-records.md](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/docs/architecture/architecture-decision-records.md).)*

1. **Enforce Layer 2 → Layer 3 Only:**
   - Add `authService.getUserSession(token, userRepo)` for `authMiddleware.js`.
   - Add a Layer 3 `assistantWorkflowService` (separate from verbatim `assistantService.js`) to handle conversation history persistence, `AI_DOUBT` activity logging, and orchestration of the 4 verbatim Lab 4 functions.
   - Route `materialRoutes.js` job enqueueing through a Layer 4 `jobQueueAdapter` instead of importing `workers/ingestionWorker.js` directly in an Express route.
2. **Enforce Worker → Layer 3 Only:**
   - Have `ingestionWorker.js` call a Layer 3 `runMaterialIngestionJob(jobId, deps)` service method instead of mutating `repos.jobs` and `repos.materials` inside the worker.
3. **Separate Layer 4 Repositories from AI/OCR/File Adapters:**
   - Decouple persistence `repositories` from `textExtractor` / `ocrAdapter` / `indexAdapter` / `retrievalAdapter` / `llmAdapter`, and stop returning raw `store` from `createAdapters()`.

---

## 5. Proposed MongoDB Placement in Layer 4 and Layer 5

When approved, **MongoDB + Mongoose** must reside strictly in **Layer 4 and Layer 5**:
- **Layer 5 (Persistence & External Resources):**
  - `server/src/config/mongoConnection.js`: Manages Mongoose connection lifecycle, `MONGO_URI`, graceful shutdown, and health checks.
  - `MongoDB Atlas` or local `mongod` instance.
- **Layer 4 (Data Access Repositories):**
  - Mongoose schemas/models and repository implementations (e.g., `MongoUserRepository`, `MongoCourseRepository`, `MongoChunkRepository`, etc.) implementing the **exact same repository method contracts** currently exposed by `adapters.repos` and `indexAdapter`/`retrievalAdapter` (enforcing `courseId` filters at every query boundary per `ADR-003`).
- **Layer 3 (`*Service.js`):** Remains **100% untouched by Mongoose imports**, continuing to receive repository interfaces via dependency injection (`ADR-001`, `ADR-004`).
