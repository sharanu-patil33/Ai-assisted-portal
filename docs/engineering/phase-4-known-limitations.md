# Phase 4 Known Limitations & Unresolved Governance Items

- **Project:** AI-Assisted Personalized Learning System
- **Branch:** `abhi`
- **Date:** 2026-12-16

---

## 1. Unresolved Technical & Specification Limitations

| ID / Topic | Status | Description & Observed Behavior | Safe Interim Mitigation |
|---|---|---|---|
| **SG-04 — External OCR for Scanned PDFs** | `UNRESOLVED` / `PARTIAL` | No external OCR engine (e.g., Tesseract binary, Google Cloud Vision, or Document AI) is approved or installed. Upload/ingestion of scanned image-only PDFs without embedded text streams cannot extract text. | `ocrAdapter` (`ingestionAdapters.js`) and `ingestionOrchestrator.js` fail explicitly and non-retryably with `"OCR engine unavailable for scanned PDF: no approved external OCR provider is configured (SG-04 UNRESOLVED)."` Failed materials stay marked `FAILED` and are never exposed to retrieval. |
| **SG-01 — Numerical Relevance Threshold (`0.15` vs `0.60`)** | `PROPOSED` / Unvalidated | `AI_RELEVANCE_THRESHOLD` defaults to `0.15` (`textUtils.js` / `server/.env.example`), matching the deterministic unit baseline, rather than an empirically benchmarked `0.60` threshold against real engineering corpora. | Configurable via `AI_RELEVANCE_THRESHOLD` without code changes once stakeholder evaluation completes. |
| **SG-06 — Admin Course Access Scope** | `PROPOSED` (Governance-only) | Admin unrestricted bypass remains disallowed; governance/metadata scope requires formal team confirmation before expanding any course/AI read routes. | No silent Admin bypass added to student chats, grades, or teacher materials. |
| **SG-16 / ADR-017 — Retention, PII & Cloud Atlas** | `UNRESOLVED` | Student PII retention windows (`audit_logs`, chat `messages`), consent, and cloud data handling remain unapproved. | Local development MongoDB only (`127.0.0.1:27018`); `LIVE_TTL_INDEX_COUNT=0` (conditional TTL indexes remain deactivated); not deployed to Atlas. |
| **SG-03 — Upload Limits & Page Caps** | `UNRESOLVED` | Maximum file size and page ceiling (`15 MB` vs `20 MB` / `200` pages) remain open pending stakeholder confirmation. | Existing Phase 2 upload validation (extension, MIME, magic bytes, configured size limit) preserved intact. |

---

## 2. Gemini Model Availability Note

- During live API verification with `@google/genai@^3.10.0`, `gemini-2.5-flash` returned `404 NOT_FOUND` on the configured key, whereas **`gemini-3.5-flash-lite`** succeeded for both grounded course QA (`~1894ms`) and structured MCQ generation (`~5781ms`).
- Model selection is environment-driven via `GEMINI_MODEL` (`server/.env` / `geminiConfig.js`), allowing seamless model updates without editing business logic.

---

## 3. Environment & Testing Scope Limitations

1. **Automated Browser UI E2E (`NOT RUN`):** React frontend compilation (`vite build` + `CLIENT_SECRET_MATCHES=0`) and backend HTTP integration (`server.js` + live MongoDB + live Gemini `gemini-3.5-flash-lite`) passed, while interactive browser DOM E2E tests (Playwright/Cypress) are not yet installed in the repository.
2. **Pre-Existing Live MongoDB User Records:** Pre-Phase-4 interactive testing created `1` extra user, `3` extra enrolments, and `3` extra audit logs in local `ai_personalized_learning`. Because Phase 4 strictly forbade resetting or altering existing user data, `phase3-stage3-cutover.test.js` reports `2` baseline parity mismatches against the static 48-document Phase 3 backup snapshot.
3. **Pure-Node PDF/Office Extraction Scope:** Pure Node `zlib` ZIP extraction handles standard uncompressed/`DEFLATE` `.docx` and `.pptx` XML slides and standard `/FlateDecode` PDF text streams (`Tj`/`TJ`); encrypted/password-protected documents and rasterized scanned PDFs without embedded text fail explicitly with tracked `FAILED` diagnostics.
