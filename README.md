# AI-Assisted Personalized Learning System for Engineering Courses

**Repository:** `https://github.com/sharanu-patil33/Ai-assisted-portal`  
**Working Branch:** `abhi`  

An engineering education platform implementing a **5-Layer Modular Architecture (ADR-001 to ADR-017)** with course-isolated Retrieval-Augmented Generation (RAG) powered by **Google Gemini**, adaptive MCQ assessments, time-decayed topic mastery analytics (`v2.0`), prerequisite-aware study recommendations, interactive SVG visualizations, and persistent storage across **LocalStore** and **MongoDB 9.0.4 (`rs0`) + Mongoose**.

---

## 1. Verified Technology Stack

| Component | Technology & Version | Role |
| :--- | :--- | :--- |
| **Frontend** | React `18.3.1`, Vite `5.4.21`, Lucide React `0.460.0` | Academic UI, SVG analytics charts, print-to-PDF reports |
| **Backend** | Node.js (CommonJS), Express `4.21.2`, Multer `1.4.5-lts.1` | 5-layer REST API, RBAC, security headers, async worker |
| **Database** | MongoDB Server `9.0.4` (`rs0` on `127.0.0.1:27018`), Mongoose `9.13.6` | 17 collections, 31 non-TTL indexes, ACID transactions, LocalStore fallback |
| **AI / RAG** | `@google/genai` `3.10.0` (`gemini-3.5-flash-lite` configured) | Course-grounded explanations, page citations, AI MCQ generation |
| **Testing** | Node.js built-in test runner (`node --test`), `npm audit`, Vite build | `45` backend tests + `80` AI adapter tests (no Playwright/Cypress installed) |

---

## 2. Architecture & Folder Structure

The codebase strictly preserves the Lab 3 downward-only 5-layer architecture (`ADR-001`):

```text
AI-Personalized-Learning/
├── client/                              # Layer 1: Presentation (React + Vite)
│   └── src/
│       ├── components/                  # AnalyticsCharts.jsx, CourseManagerPanel.jsx, CourseMaterialsPanel.jsx, Layout.jsx
│       ├── pages/                       # LoginPage.jsx, CourseWorkspacePage.jsx
│       ├── dashboards/                  # StudentDashboard.jsx, TeacherDashboard.jsx, AdminPanel.jsx
│       ├── chatbot/                     # CourseChatbot.jsx
│       ├── quizzes/                     # QuizWorkspace.jsx
│       └── services/                    # apiClient.js, platformService.js (calls Layer 2 APIs only)
├── server/                              # Layers 2–5: Node.js CommonJS Backend
│   ├── src/
│   │   ├── app.js                       # Express composition root (CORS, Helmet-style headers, rate limiters, /api/health)
│   │   ├── server.js                    # Startup lifecycle, MongoDB connect check, graceful socket drain
│   │   ├── config/                      # Layer 4–5: adapters/, repositories/ (local + 17 mongo models/repos), mongoConnection.js, store.js
│   │   ├── models/                      # DomainError hierarchy (ValidationError, AuthenticationError, InfrastructureError, ...)
│   │   ├── middleware/                  # authenticate/requireRole, asyncHandler, errorHandler, rateLimiter, securityHeaders
│   │   ├── modules/                     # Layer 2 routes & Layer 3 domain services:
│   │   │   ├── auth/                    # Login, Student-only register, Admin provisioning, token revocation
│   │   │   ├── courses/                 # Courses, units, topics, enrolment, DAG cycle validation
│   │   │   ├── materials/               # Uploads (magic-byte verified), versioning, visibility, read cooldown
│   │   │   ├── ingestion/               # Verified Lab 4 ingestAndIndexMaterial + async job orchestration
│   │   │   ├── ai-assistant/            # Verified Lab 4 RAG functions + injection guards + conversation history
│   │   │   ├── quizzes/                 # AI MCQ generation, Teacher review/approval, adaptive quiz builder
│   │   │   ├── assessment/              # Graded attempt submission, option-order grading, attempt history
│   │   │   ├── analytics/               # Mastery v2.0, student overview, batch teacher analytics, formula-safe CSV
│   │   │   ├── recommendations/         # DAG prerequisite & weak-topic recommender
│   │   │   ├── feedback/                # Student flagging & Teacher review workflow
│   │   │   └── notifications/           # Revision reminder cooldown dedupKey notifications
│   │   └── workers/                     # Background ingestion worker & revision reminder sweep
│   └── test/                            # Phase 2–7 & Lab 4 automated backend tests
├── ai-assistant-tests/                  # 80-case EP/BVA/EA/DT/SEC/NF AI assistant verification suite
├── docs/                                # Architecture, DB schema/indexes, security & Phase 0–7 engineering reports
└── README.md
```

---

## 3. Installation & Environment Setup

### Prerequisites
- **Node.js** `>= 20` (tested on Node `v24.14.0`) and `npm`
- **MongoDB Community Server** (`9.0.4` configured on standalone dev port `27018`, replica set `rs0`) — optional if running `PERSISTENCE_DRIVER=local`

### Step 1: Install Dependencies
```bash
npm --prefix server install
npm --prefix client install
```

### Step 2: Configure Backend Environment (`server/.env`)
Copy `server/.env.example` to `server/.env` and replace placeholder secrets locally (**never commit `server/.env`**):

| Variable | Description | Placeholder / Dev Value |
| :--- | :--- | :--- |
| `PORT` | Backend HTTP port | `5000` |
| `NODE_ENV` | Runtime environment (`development` / `production`) | `development` |
| `PERSISTENCE_DRIVER` | `local` (JSON store) or `mongo` (MongoDB `rs0`) | `mongo` |
| `MONGODB_URI` | Local MongoDB replica set URI (dev only) | `mongodb://127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0` |
| `MONGO_DB_NAME` | Target database name | `ai_personalized_learning` |
| `AUTH_SECRET` | **Mandatory >= 32-char signing secret** (fail-fast if omitted) | `<replace-with-32-plus-char-hex-secret>` |
| `CORS_ORIGIN` | Allowed frontend origins (comma-separated) | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174` |
| `FILE_STORAGE_DIR` | External binary upload root (`ADR-012`) | `./uploads` |
| `AI_PROVIDER` | `gemini` or `deterministic` (offline test mode) | `gemini` |
| `GEMINI_API_KEY` | Google Gemini API key (backend only) | `<replace-with-your-gemini-api-key>` |
| `GEMINI_MODEL` | Gemini model identifier | `gemini-3.5-flash-lite` |
| `GEMINI_TIMEOUT_MS` | Interactive Gemini request timeout (ms) | `12000` |
| `GEMINI_MAX_RETRIES` | Transient upstream retry cap | `2` |
| `AI_RELEVANCE_THRESHOLD` | Server-enforced RAG chunk relevance floor (`[0.05..0.95]`) | `0.15` |

---

## 4. Running the Application

### Option A: Start Local MongoDB Development Instance (`27018`, `rs0`)
*Note: Leaves any existing Windows MongoDB service on port `27017` (e.g., PatentFind) completely untouched.*
```powershell
& "C:\Program Files\MongoDB\Server\9.0\bin\mongod.exe" --port 27018 --bind_ip 127.0.0.1 --replSet rs0 --dbpath "C:\Users\SATISH\mongodb-ai-learning\data" --logpath "C:\Users\SATISH\mongodb-ai-learning\log\mongod.log"
```

### Option B: Start Backend & Frontend
From the repository root:
```bash
npm run dev
```
Or run separately:
```bash
npm --prefix server run dev      # Express API on http://localhost:5000
npm --prefix client run dev      # Vite React app on http://localhost:5173 (proxies /api -> :5000)
```
Verify API & DB health at: `GET http://localhost:5000/api/health`

### Seeded Development Accounts (`development` login helper)
- **Student:** `student@edu.local` / `Student@123` (also `ananya@edu.local` / `Student@123`)
- **Teacher:** `teacher@edu.local` / `Teacher@123`
- **Admin:** `admin@edu.local` / `Admin@123`

---

## 5. Automated Testing & Build Commands

Run sequentially with live MongoDB (`127.0.0.1:27018`) running for integration/parity coverage:

```bash
# 1. All Backend Unit, Security, MongoDB Parity, RAG, Adaptive & Analytics Suites (45 tests)
npm --prefix server test

# 2. 80-Case AI Assistant Behavior Suite (EP / BVA / EA / DT / SEC / NF)
node ai-assistant-tests/ai-assistant-tests/ai-assistant.test.js

# 3. Frontend Production Bundle Check
npm --prefix client run build

# 4. Dependency Security Audits
npm --prefix server audit
npm --prefix client audit
```

---

## 6. REST API Overview

All routes except `/api/auth/login`, `/api/auth/register`, and `/api/health` require `Authorization: Bearer <token>`.

- **Health & Auth (`/api/auth`):** `GET /api/health`, `POST /register` (Student-only), `POST /login`, `POST /logout` (revokes token version), `GET /me`, `GET|POST /users` (Admin), `PATCH /users/:userId` (Admin), `GET /audit-logs` (Admin).
- **Courses & Materials (`/api/courses`, `/api/materials`):** `GET|POST /courses`, `GET /courses/:courseId`, `POST /courses/:courseId/topics`, `PATCH /courses/:courseId/topics/:topicId/prerequisites`, `POST /courses/enrol`, `GET /materials/course/:courseId`, `POST /materials/course/:courseId/upload` (202 async ingestion), `PATCH /materials/course/:courseId/:materialId/visibility`, `POST /materials/course/:courseId/read` (30m cooldown dedup).
- **AI Assistant & Quizzes (`/api/ai-assistant`, `/api/quizzes`, `/api/assessment`):** `GET|DELETE /ai-assistant/course/:courseId/history`, `POST /ai-assistant/course/:courseId/ask`, `POST /ai-assistant/course/:courseId/follow-up`, `POST /quizzes/course/:courseId/generate`, `GET /quizzes/course/:courseId/questions`, `PATCH /quizzes/course/:courseId/questions/:questionId/review`, `POST /quizzes/course/:courseId/build`, `POST /assessment/course/:courseId/submit`, `GET /assessment/course/:courseId/attempts` (filterable by `topicId`, `difficulty`, `fromDate`, `toDate`).
- **Analytics, Recommendations, Feedback & Notifications:** `GET /api/analytics/student/overview`, `GET /api/analytics/course/:courseId/student-dashboard`, `GET /api/analytics/course/:courseId/activities`, `GET /api/analytics/course/:courseId/teacher-dashboard`, `GET /api/analytics/course/:courseId/teacher-export` (`?section=topics|students`), `GET /api/recommendations/course/:courseId`, `GET|POST /api/feedback/course/:courseId`, `PATCH /api/feedback/course/:courseId/:feedbackId`, `GET /api/notifications`, `PATCH /api/notifications/:notificationId/read`, `PATCH /api/notifications/read-all`.

---

## 7. Known Limitations & Troubleshooting

### Known Limitations & Pending Governance
1. **Scanned PDF OCR (`SG-04`):** Text extraction supports native PDFs, DOCX, PPTX, and TXT. Scanned image-only PDFs fail ingestion safely with explicit `FAILED` status (`OCR_NOT_CONFIGURED`) until an OCR engine (e.g., Tesseract / Cloud Vision) is approved.
2. **Privacy, Retention & TTL Activation (`SG-16` / `ADR-017`):** `0` TTL indexes are activated on MongoDB (`messages` and `audit_logs` retention awaits institutional sign-off); do not deploy student PII to Atlas until approved.
3. **Admin Course Scope (`SG-06` / `ADR-010`):** Admin course access remains documented as **PROPOSED/UNRESOLVED** pending stakeholder sign-off.
4. **Browser DOM Tests & Dev Vite Advisory:** No automated Playwright/Cypress suite is installed (`NOT VERIFIED` via DOM runner). `client` runs `vite@5.4.21` (`esbuild@0.21.5`, latest 5.x patch); npm advisories for `vite <= 6.4.5` affect dev-server usage only and require a breaking Vite 8 upgrade (`0` server runtime vulnerabilities).

### Troubleshooting
- **`Error: listen EADDRINUSE :::5000` / `[vite] http proxy error`:** An older server process is already holding port `5000`. Check with `netstat -ano | findstr :5000` on Windows and stop the stale PID (`taskkill /PID <pid> /F`), or wait cleanly before restarting `npm run dev`.
- **`AUTH_SECRET missing or too short`:** Ensure `server/.env` defines `AUTH_SECRET` with at least `32` characters.
- **`[MongoDB] Connection error`:** Confirm the separate local replica set daemon on port `27018` (`rs0`) is running before starting with `PERSISTENCE_DRIVER=mongo`.
