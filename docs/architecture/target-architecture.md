# Target Five-Layer Architecture & Refactoring Blueprint

**Phase:** Phase 1 — Design Only (no source files modified)  
**Compliance Standard:** Lab 3 `ADR-001` through `ADR-005` + Lab 4 Verified Contracts (`FR-07`–`FR-12`)

---

## 1. Strict Dependency Direction

```text
Layer 1 (client/) ──► Layer 2 (API / App) ──► Layer 3 (Domain) ──► Layer 4 (Repos & Adapters) ──► Layer 5 (MongoDB / Files / External AI)
                                                    ▲
Background Workers (workers/) ──────────────────────┘ (Layer 3 ONLY)
```

**Non-Negotiable Rules:**
1. Dependencies point strictly downward (`1 → 2 → 3 → 4 → 5`).
2. Routes/Controllers & Middleware (Layer 2) never import repositories, Mongoose models, or `store.js`.
3. Domain modules (Layer 3) never import Express, `req`/`res`, `fs`, Mongoose, or external AI/OCR SDKs.
4. All DB operations pass through Layer 4 Repository interfaces enforcing `courseId` scoping (`ADR-003`).
5. All AI, OCR, extraction, file storage, and job dispatch pass through Layer 4 Adapters (`ADR-004`).
6. Background Workers call Layer 3 orchestration/domain functions only (`ADR-002`).
7. Lab 4's 5 functions (`ingestAndIndexMaterial`, `retrieveCourseContext`, `generateGroundedAnswer`, `attachSourceCitations`, `handleFollowUpRequest`) remain **signature- and rule-verbatim**; new orchestration wraps around them.

---

## 2. Layer-by-Layer Specification

### Layer 1 — Presentation (`client/src/`)
- **Components:** `components/`, `pages/`, `dashboards/`, `chatbot/`, `quizzes/`, `services/apiClient.js`, `services/platformService.js`.
- **Responsibilities:** Render role-based UI, manage client UI state (loading, inline errors, form validation), attach Bearer token, map API error responses to readable alerts.
- **Permitted Dependencies:** React, UI icons (`lucide-react`), Layer 2 HTTP APIs exclusively through `client/src/services/`.
- **Forbidden Dependencies:** Direct business calculations (mastery/adaptive formulas), authorization trust (UI hiding is convenience only, never security), direct DB/AI calls, hardcoded production secrets/passwords.
- **I/O Contract:** Sends JSON / `FormData` to `/api/*`; consumes `{ ...data }` or `{ error: { code, message, details } }`.
- **Error Handling:** Every async action (`loadWorkspaceData`, `handleClear`, `handleMarkNotificationRead`, forms) wrapped in `try/catch` displaying accessible inline error banners (no unhandled rejections, no `window.prompt` in production UX).
- **Testing Strategy:** Component/unit tests (Vitest + React Testing Library) for forms, role views, citation display, and error states + manual/Playwright keyboard accessibility verification (`TC-AI-NF-07`).

### Layer 2 — API and Application (`server/src/app.js`, `middleware/`, `modules/*/*Routes.js`, `*Controller.js`)
- **Responsibilities:** Express setup, CORS/Helmet/rate limiting, request & multipart file validation (MIME + size + JSON syntax), authentication middleware (`authenticate`, `requireRole`), invoking Layer 3 services, mapping `DomainError` & `InfrastructureError` to HTTP status codes via `errorHandler`.
- **Permitted Dependencies:** Express, `multer`, security middleware (`cors`, `helmet`, rate limiter), Layer 3 domain services, `models/domainErrors.js`.
- **Forbidden Dependencies:** Layer 4 repositories/adapters directly (`adapters.repos.*`), Layer 5 (`store.js`, `mongoose`), Workers directly (`workers/ingestionWorker.js`), business formulas.
- **I/O Contract:** Accepts HTTP `req`; passes `(validatedInput, actorContext, layer3Deps)` to Layer 3; returns consistent JSON responses.
- **Error Handling:** Shared `asyncHandler` forwards all sync/async errors to centralized `errorHandler.js` (mapping `ValidationError`/`TypeError`/`SyntaxError`/`MulterError` → `400`, `AuthenticationError` → `401`, `AuthorizationError` → `403`, `NotFoundError` → `404`, `ConflictError` → `409`, `OutOfScopeError` → `422`, `InfrastructureError` → `503`/`504`, unknown → `500` masked in non-dev).
- **Testing Strategy:** HTTP integration tests (Supertest or `node:test` + `fetch`) exercising every endpoint, RBAC 401/403, malformed JSON 400, upload MIME rejection, and rate limiting.

### Layer 3 — Domain and Business Logic (`server/src/modules/*/*Service.js`)
- **Responsibilities:** Authentication & session rules, course/topic/enrolment lifecycle, material approval/version/soft-hide lifecycle, ingestion job orchestration wrapping Lab 4 `ingestAndIndexMaterial`, AI assistant workflow orchestration wrapping Lab 4's 4 assistant functions, MCQ generation/review/quiz assembly, grading, mastery/adaptive rules, prerequisite recommendations, feedback, and notifications.
- **Permitted Dependencies:** `models/domainErrors.js`, acyclic published interfaces of sibling Layer 3 modules, injected Layer 4 interfaces (`repositories`, `adapters`).
- **Forbidden Dependencies:** `express`, `req`/`res`, `multer`, `fs`, `mongoose`, `store.js`, `process.env` (except via injected config), external AI/OCR SDKs.
- **I/O Contract:** Plain JS objects/primitives + injected port interfaces; throws `DomainError` subclasses (or returns Lab 4 verified shapes for the 5 verbatim functions).
- **Error Handling:** Validates domain invariants and raises `ValidationError`, `AuthenticationError`, `AuthorizationError`, `NotFoundError`, `ConflictError`, or `OutOfScopeError`. Never returns HTTP codes.
- **Testing Strategy:** Fast, DB-free unit tests with in-memory/mock Layer 4 ports + static import-linting test verifying zero Layer 2/4/5 leaks or cycles.

### Layer 4 — Data Access and Integration (`server/src/config/repositories/`, `server/src/config/adapters/` — Lab 3 B3 Compliant)
- **Responsibilities:**
  - **Repositories (`server/src/config/repositories/`):** Implement domain repository contracts (`UserRepository`, `CourseRepository`, `EnrolmentRepository`, `MaterialRepository`, `ChunkRepository`, `JobRepository`, `ConversationRepository`, `QuestionRepository`, `AttemptRepository`, `ActivityRepository`, `MasteryRepository`, `RecommendationRepository`, `NotificationRepository`, `FeedbackRepository`, `AuditLogRepository`), **enforcing `courseId` filtering on every course-scoped read/write (`ADR-003`)** and normalizing legacy JS `id`/`prerequisiteTopicId` to canonical `unitId`/`topicId`/`prerequisiteTopicIds`.
  - **Integration Adapters (`server/src/config/adapters/`):** `textExtractor`, `ocrAdapter`, `indexAdapter`, `retrievalAdapter`, `llmAdapter`, `fileStorageAdapter`, `jobQueueAdapter`, `cryptoAdapter`.
- **Permitted Dependencies:** Layer 5 (`mongoose` models, `config/mongoConnection.js`, `fs`/object storage, external AI/OCR HTTP clients), `models/domainErrors.js` (`InfrastructureError`).
- **Forbidden Dependencies:** Layer 1, Layer 2 (`express`), Layer 3 business logic (no mastery/adaptive/RBAC rules).
- **I/O Contract:** Accepts plain domain DTOs + mandatory `courseId`; returns plain decoupled JS objects (never raw Mongoose `Document` instances with `.save()`).
- **Error Handling:** Catches driver/network/provider exceptions using distinct retry policies (`<= 2` transient DB transaction retries `200ms`/`600ms`, `<= 2` transient OCR I/O retries `500ms`/`1500ms`, `0` retries for deterministic validation errors & interactive AI timeout/4xx); maps Mongo `11000` → `ConflictError` (`409`), DB failures → `InfrastructureError` (`503`), and LLM timeout (`8000 ms`) → `InfrastructureError` (`504`) without exposing raw stack traces upward.
- **Testing Strategy:** Repository contract tests (running identical assertions against both in-memory/JSON store and MongoDB test instance) + fault-injection tests for OCR/LLM/DB failures.

### Layer 5 — Persistence and External Resources
- **Responsibilities:** MongoDB (`mongod` / Atlas), external binary file storage (`FILE_STORAGE_DIR` / object bucket), external OCR/LLM services (when enabled).
- **Permitted Dependencies:** None.
- **Forbidden Dependencies:** Layers 1–4.
- **Error Handling:** Managed by Layer 4 connection pool & circuit/timeout wrappers.

### Background Workers (`server/src/workers/`)
- **Responsibilities:** Poll/claim `PENDING` jobs (`ingestion_jobs`), invoke Layer 3 `ingestionOrchestratorService.executeJob(jobId)`, run periodic analytics/reminder refresh via Layer 3 `notificationService`/`analyticsService`, recover stale `PROCESSING` jobs on startup.
- **Permitted Dependencies:** **Layer 3 services only** (plus injected Layer 3 dependency bundle wired at worker bootstrap).
- **Forbidden Dependencies:** Express, direct Mongoose/store queries, mutating `repos.jobs`/`repos.materials` directly.
- **Error Handling:** Never swallow exceptions (`.catch(() => {})` prohibited); unexpected worker exceptions must be logged and transitioned to `FAILED` via Layer 3 error handler.

---

## 3. Refactoring Plan for Identified Phase 0 Violations *(To Execute in Phase 2/3 After Approval)*

| Violating File | Current Violation | Target Refactoring (Which Responsibilities Move Where) |
|---|---|---|
| `server/src/middleware/authMiddleware.js:13` | Calls `adapters.repos.users.findById` directly (L2 → L4) | Move user lookup & `active`/`tokenVersion` validation into Layer 3 `authService.authenticateSession(token, userRepo)`; middleware only extracts Bearer header and calls `authService`. |
| `server/src/modules/ai-assistant/assistantRoutes.js:15,60,89,92,125,165,185` | Directly calls `repos.conversations` & `repos.activities` and orchestrates workflow in Layer 2 | Create Layer 3 `assistantWorkflowService.js` (`askCourseAssistant`, `followUpCourseAssistant`, `getCourseHistory`, `clearCourseHistory`) which enforces access, calls the 4 verbatim Lab 4 functions in `assistantService.js`, saves turns, and logs `AI_DOUBT` via injected repos. Route becomes thin HTTP wrapper. |
| `server/src/modules/materials/materialRoutes.js:63-72` | Directly calls `adapters.repos.materials.findById` and imports `workers/ingestionWorker.js` | Move job dispatch behind a Layer 4 `jobQueueAdapter` injected into `materialService`; `createOrUpdateMaterial` returns the authoritative material & job state without route querying `repos`. |
| `server/src/modules/quizzes/quizRoutes.js:84` | Calls `analyticsService.determineAdaptiveDifficulty` directly in Layer 2 | Move adaptive quiz orchestration into Layer 3 `quizService.buildAdaptiveQuizForStudent(...)` (which depends on `analyticsService` cleanly inside Layer 3). |
| `server/src/workers/ingestionWorker.js:16-90` | Mutates `adapters.repos.jobs` & `materials` directly and swallows `.catch(() => {})` | Add Layer 3 `ingestionOrchestrator.processJob(jobId, deps)` calling verbatim `ingestAndIndexMaterial` and updating job/material lifecycle via injected repos; worker entry point calls `ingestionOrchestrator` only and logs/handles top-level rejections. |
| `server/src/config/adapters.js` | Mixes 12 persistence `repos` with AI/OCR/file adapters and exposes raw `store` (`line 691`) | Split cleanly **inside Lab 3's approved `config/` directory** into `server/src/config/repositories/` (interfaces + `local/` & `mongo/` implementations + canonical DTO mappers) and `server/src/config/adapters/` (AI/OCR/extractor/storage/queue/crypto), keeping `config/adapters.js` as a thin composition facade without raw `store`. |
| `server/src/config/store.js` | Implements `hashPassword` (`lines 10-14`), swallows I/O errors (`lines 634,649`), keeps runtime JSON inside `src/config/` | Remove `hashPassword` duplication (seed via `authService` or precomputed hashes), surface I/O errors as `InfrastructureError`, and move runtime data path outside `src/` (`server/data/`). |
