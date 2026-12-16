# Phase 4 Implementation Details

- **Project:** AI-Assisted Personalized Learning System
- **Branch:** `abhi`
- **Date:** 2026-12-16

---

## 1. Environment & Configuration Changes

- **Installed Dependency (`server/package.json` & `server/package-lock.json`):**
  - `@google/genai@^3.10.0` (verified compatible with Node `v24.14.0`).
- **Updated `server/.env.example` (Placeholders Only):**
  - `AI_PROVIDER=gemini`
  - `GEMINI_API_KEY=replace-with-your-gemini-api-key`
  - `GEMINI_MODEL=gemini-3.5-flash-lite`
  - `GEMINI_TIMEOUT_MS=12000`
  - `GEMINI_MAX_RETRIES=2`
  - `AI_RELEVANCE_THRESHOLD=0.15`
- **Updated Local Untracked `server/.env` (Git-ignored):**
  - Added `AI_PROVIDER=gemini`, `GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_TIMEOUT_MS=12000` alongside existing valid `GEMINI_API_KEY` and `PERSISTENCE_DRIVER=mongo`.

---

## 2. Backend Layer-by-Layer File Inventory

### Layer 4 — Adapters & External Providers (`server/src/config/`)

| File | Action | Purpose & Key Symbols |
|---|---|---|
| `server/src/config/adapters/geminiConfig.js` | Created | `DEFAULT_GEMINI_MODEL` (`"gemini-3.5-flash-lite"`), `DEFAULT_GEMINI_TIMEOUT_MS` (`12000`), `DEFAULT_GEMINI_MAX_RETRIES` (`2`), `resolveAiProvider(env)`, `getGeminiConfig(env)`. Defaults test runtimes (`NODE_ENV=test` / `NODE_TEST_CONTEXT`) to `"deterministic"` unless overridden via `aiProvider` option or `ALLOW_LIVE_AI_IN_TESTS=true`; uses `"gemini"` outside tests when configured. |
| `server/src/config/adapters/geminiProvider.js` | Created | `createGeminiProvider`, `classifyGeminiError`, `stripJsonFences`, `parseStructuredJson`. Lazy-loads `@google/genai` `GoogleGenAI`; enforces `AbortController` + `Promise.race` timeout (`504`); classifies `401/403` -> `AUTH_INVALID` (0 retries), `404` -> `MODEL_NOT_FOUND` (0 retries), `RESOURCE_EXHAUSTED` -> `QUOTA_EXCEEDED` (0 retries), `400` -> `ValidationError` (0 retries), `429`/`5xx`/network -> max `2` retries; provides `generateStructuredJson` and `verifyConnection`. Never logs secrets or raw keys. |
| `server/src/config/adapters/geminiLlmAdapter.js` | Created | `createGeminiLlmAdapter`. Implements `generateExplanation`, `generateFollowUp`, and `generateMcqs` behind the Layer 4 LLM adapter interface. Enforces `<= 6` chunks (`<= 12000` chars) and `<= 6` history turns, filters `DOC_INJECTION_RE`, sanitizes `<script>`/HTML markup, validates `usedChunkIds` grounding and `insufficientEvidence` out-of-scope handling, and validates 4 unique MCQ options with grounded `(sourceFile, sourcePage)` citations. |
| `server/src/config/adapters/textUtils.js` | Modified | Added pure Node `zlib` ZIP parser (`extractZipEntries` supporting `STORE` method `0` and `DEFLATE` method `8`) to extract real `.docx` (`word/document.xml`) and per-slide `.pptx` (`ppt/slides/slide*.xml` sorted numerically preserving `\f` slide boundaries -> `pageNumber`) text; enhanced PDF `/FlateDecode` decompression + `Tj`/`TJ` extraction. |
| `server/src/config/adapters/ingestionAdapters.js` | Modified | Updated `ocrAdapter` so scanned PDFs (`isScanned`) without pre-extracted text fail explicitly with `"OCR engine unavailable for scanned PDF: no approved external OCR provider is configured (SG-04 UNRESOLVED)."`. |
| `server/src/config/adapters/mongoIngestionAdapters.js` | Modified | Hardened `MongoRetrievalAdapter` to fetch `repos.materials.listByCourse(courseId, { includeHidden: false })` and cross-check active, indexed, non-hidden materials at `currentVersion` against `repos.chunks.listByCourse(courseId, { activeOnly: true })` so superseded or soft-deleted material chunks are excluded from RAG. |
| `server/src/config/adapters.js` | Modified | Wired `resolveAiProvider`, `getGeminiConfig`, `createGeminiProvider`, and `createGeminiLlmAdapter` into `createAdapters`; exposes `aiProvider` and `geminiProvider` cleanly. |

### Layer 2 & Layer 3 — Application, Routes & Domain Workflows (`server/src/`)

| File | Action | Purpose & Key Symbols |
|---|---|---|
| `server/src/app.js` | Modified | Wires `adapters.aiProvider` into app setup and exposes `aiProvider` status on `/api/health` without exposing secrets. |
| `server/src/modules/ingestion/ingestionOrchestrator.js` | Modified | Updated `NON_RETRYABLE_REASON_RE` to treat `"OCR engine unavailable"` as terminal (no blind retry loops for unsupported scanned PDFs). |
| `server/src/modules/ai-assistant/assistantWorkflowService.js` | Modified | Added `stripUnsafeOutputPreservingLines` sanitization on assistant `explanation` and `example` outputs while preserving course isolation and Lab 4 service calls. |
| `server/src/modules/quizzes/quizService.js` | Modified | Added optional `materialId` scoping on `generateMcqsForTopic` (verifying course ownership and material membership); enforced 4 unique non-empty options, `correctIndex` in `0..3`, grounded `(sourceFile, sourcePage)` matching active course chunks, strict `status: "PENDING_REVIEW"` (never auto-approved), and `MCQS_GENERATED_PENDING_REVIEW` audit log entry. Tightened `EDIT_AND_APPROVE` validation. |
| `server/src/modules/quizzes/quizRoutes.js` | Modified | Accepted optional `materialId` on `POST /api/quizzes/generate` and forwarded cleanly to `quizService.generateMcqsForTopic`. |

### Layer 1 — Frontend (`client/src/`)

| File | Action | Purpose |
|---|---|---|
| `client/src/services/apiClient.js` | Modified | Added `AbortController` `25000ms` default request timeout (`timeoutMs` option) so hung AI/upload calls surface clean client timeout errors. |
| `client/src/chatbot/CourseChatbot.jsx` | Modified | Added duplicate-submit protection during `loading` / `clearing`, surfaced errors cleanly on conversation clear, and replaced blocking `window.prompt` with an accessible inline flag-reason form. |
| `client/src/quizzes/QuizWorkspace.jsx` | Modified | Added Teacher approved `INDEXED` material selector (filtered by selected topic), duplicate-submit guards (`generating`, `submittingQuiz`), and inline 4-option / `correctIndex` / explanation editing before approving AI-generated MCQs. |

### Tests (`server/test/`)

| File | Action | Purpose |
|---|---|---|
| `server/test/phase4-gemini-rag.test.js` | Created | Phase 4 test suite covering Gemini config/provider error classification & retries, grounded/citation/out-of-scope/prompt-injection guardrails, `.docx`/`.pptx` ZIP extraction & scanned-PDF OCR rejection, and strict teacher-reviewed `PENDING_REVIEW` MCQ generation via HTTP routes. |

---

## 3. Protected Lab 4 Files Verification

`git diff -- server/src/modules/ingestion/ingestionService.js server/src/modules/ai-assistant/assistantService.js` returned **0 lines** (`LAB4_DIFF_LINES=0`). All 5 verified functions remain verbatim.
