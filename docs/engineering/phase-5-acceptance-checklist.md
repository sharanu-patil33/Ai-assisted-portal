# Phase 5 Readiness & Acceptance Checklist

- **Project:** AI-Assisted Personalized Learning System
- **Branch:** `abhi` (`d726cef3cb6957a223a90d4d6d91a676e9bd3294`)
- **Date:** 2026-12-16
- **Gate:** **DESIGN & PLANNING COMPLETE — AWAITING APPROVAL BEFORE IMPLEMENTATION**

---

## 1. Stakeholder Approvals Required Before Coding Starts

| ID | Decision Item | Proposed Rule / Default | Status | Required Before Stage |
|---|---|---|---|---|
| **SG-09** | Adaptive Difficulty Window & Thresholds | Rolling `2` topic attempts (`0.65` latest / `0.35` prior): `>= 80% -> hard`, `50–79% -> medium`, `< 50% -> easy`, cold start `easy` | `PROPOSED` | Stage 3 |
| **SG-10** | Topic Mastery Formula (`v2.0`) Weights & Thresholds | Exponential decay (`H = 14d`), trend bonus `[-8, +8]`, recent doubt penalty `[0, 15]` (follow-ups excluded), `strong >= 75`, `moderate >= 50`, `weak < 50`, `completed >= 60 && attempts >= 1` | `PROPOSED` | Stage 2 |
| **SG-08** | Quiz Question Repeat Avoidance Window | Exclude questions answered correctly in last `2` attempts per topic until pool exhausted | `PROPOSED` | Stage 3 |
| **FR-17** | `MATERIAL_READ` Dedup Cooldown | `30-minute` cooldown per `(studentId, courseId, topicId, materialId)` | `PROPOSED` | Stage 1 |
| **SG-11** | Multi-Prerequisite DAG Behavior | Keep unmet prerequisites ranked first, retain downstream topic in recommendation list, reject cycles | `PROPOSED` | Stage 4 |
| **SG-12** | Reminder Cooldown & Class Alert Min Sample | Daily/7-day revision reminder cooldown via `dedupKey`; class alert `ALERT_MIN_ATTEMPTS = 3` (`>= 40%` scores `< 60`) | `UNRESOLVED` | Stage 6 |
| **SG-04 / SG-16 / SG-06** | External OCR Engine, PII TTL Retention (`365d`), Admin Governance Confirmation | Carry-over governance items (`LIVE_TTL_INDEX_COUNT=0`, no Atlas PII deploy, explicit OCR failure for scanned PDFs) | `UNRESOLVED` | Separate Approval (Non-blocking for Stages 1–5 on local MongoDB) |

---

## 2. Phase 5 Exit Criteria *(Post Stage 8 Implementation Verification)*

- [x] **Functional Completeness (`FR-16`..`FR-20`):**
  - [x] Activity deduplication (`MATERIAL_READ` cooldown + `materialId`) and follow-up separation (`AI_FOLLOW_UP`) operational on both `mongo` and `local` drivers.
  - [x] Explainable `MasteryRecord` (`v2.0` + `factorBreakdown`) persisted & synced after quiz submissions, material reads, and initial doubts.
  - [x] Rolling 2-attempt adaptive difficulty + repeat-avoidance + question/option shuffle + transparent fallback metadata active on `POST /quizzes/course/:courseId/build`.
  - [x] Multi-prerequisite DAG recommendations preserve both unmet prerequisite first and downstream weak topic second with cycle rejection, evidence summary, and structured `actionTarget`.
  - [x] Idempotent `REVISION_REMINDER` generation uses `dedupKey` (`idx_notifications_dedupKey_unique`) with zero duplicates under retries, plus `PATCH /notifications/read-all`.
- [x] **Architecture & Protected Code Preserved:**
  - [x] `LAB4_DIFF_LINES=0` (5 verified Lab 4 functions untouched).
  - [x] Workers (`ingestionWorker.js` `runReminderSweep`) call Layer 3 only (`phase2-step5-worker-arch.test.js` `PASS`).
  - [x] Layer 3 never imports Express, Mongoose, or Gemini SDK; Layer 4 enforces `courseId` scoping.
  - [x] `COLLECTION_COUNT=17`, `LIVE_TTL_INDEX_COUNT=0` (pending `SG-16` approval); PatentFind (`27017`) untouched.
- [ ] **Verification & Security:**
  - [x] Phase 5 unit + HTTP integration suites (`phase5-adaptive-learning.test.js`) pass on both `local` and `mongo`.
  - [x] Cross-student and cross-course isolation tests pass (`403`/`404`).
  - [x] `phase3-stage3-cutover.test.js` test-assumption defect fixed without deleting user DB records or weakening integrity checks.
  - [x] Complete regression suite (`39/39` server tests + `80/80` TDR tests) and Vite production build (`1.46s`, `CLIENT_SECRET_MATCHES=0`) pass with zero regressions.
  - [ ] Recommended browser E2E smoke test (**`NOT RUN`** — Playwright/Cypress not installed).
