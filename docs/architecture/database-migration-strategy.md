# Database Hosting & Migration Strategy (`Phase 1 — Design Only`)

> **STATUS: `PROPOSED` — Pending Stakeholder Approval**  
> No MongoDB cluster, connection string, or Mongoose dependency has been added yet.

---

## 1. Hosting Strategy Evaluation

| Criterion | Option A: MongoDB Atlas Only | Option B: Local MongoDB Only | Option C: Local Dev + Atlas Staging/Prod *(Recommended)* |
|---|---|---|---|
| **Cost** | Free M0 tier (512 MB); paid if scaled | Free (runs on developer machine) | Free (`mongod` locally + Atlas M0 for shared/prod) |
| **Setup Complexity** | Requires internet, Atlas account, IP allowlist & credentials per dev | Requires local MongoDB / Docker install per machine | Low once `.env` template defines `MONGO_URI` |
| **Dev Convenience** | Fails offline; shared dev DB risks test collisions | Fast, offline-capable, isolated per developer | **Best:** offline local dev + shared cloud deployment |
| **Transactions Support** | Replica set built-in (supports Mongoose transactions) | Standalone `mongod` lacks transactions unless initialized as single-node replica set (`--replSet rs0`) | Works cleanly with `rs0` locally & Atlas natively |
| **Security** | TLS + IP allowlist + SCRAM auth; requires `SG-16` cloud consent | Localhost only; developer machine security | TLS + Secrets Manager in prod; no prod data on dev laptops |
| **Backup & Recovery** | Automated cloud snapshots (M10+) / `mongodump` | Manual `mongodump` | `mongodump` locally + Atlas automated backups in staging/prod |
| **Environment Config** | `MONGO_URI` points to Atlas everywhere | `MONGO_URI` points to `mongodb://127.0.0.1:27017` | Single `MONGO_URI` env var switches seamlessly between local & Atlas |

### Recommended Hosting Decision: **Option C — Local MongoDB for Development + MongoDB Atlas for Staging/Production** *(Pending Team Approval)*
- **Technical Justification:** Matches the project's `npm run dev` local workflow without blocking offline development or test isolation, while giving staging/production a managed replica set with TLS, automated recovery, and zero infrastructure maintenance.
- **Note on Local Transactions:** Development setup docs must configure local MongoDB as a single-node replica set (`rs0`) so Mongoose multi-document transactions behave identically in dev and Atlas.

---

## 2. Environment Variables Required *(Names Only — Never Commit Values)*

- `MONGO_URI` — MongoDB connection string (local or Atlas SRV URI).
- `MONGO_DB_NAME` — Target database name (e.g., `ai_learning_dev` / `ai_learning_prod`).
- `AUTH_SECRET` — Minimum 32-byte signing key for HMAC/JWT sessions.
- `FILE_STORAGE_DIR` — Local directory path for external uploaded binary materials (`server/uploads/`).
- `CORS_ORIGIN` — Allowed frontend origin(s).
- `PORT` — HTTP API listening port (default `5000`).
- `NODE_ENV` — `development` | `test` | `production`.
- `AI_RELEVANCE_THRESHOLD` — Grounding cutoff (`0.60` pending `SG-01`).
- `LLM_TIMEOUT_MS` — Upstream LLM timeout (`8000` pending `SG-02`).

---

## 3. JSON-to-MongoDB Migration Roadmap

### Step 1: Pre-Migration Architecture Prerequisites
1. Complete Layer 2 / Worker refactoring so **all** persistence calls pass strictly through Layer 4 repository interfaces (`docs/architecture/target-architecture.md`).
2. Keep `LocalStore` implementation intact as the `in-memory/JSON` repository adapter so fast unit tests (`NODE_ENV=test`) run without requiring a live MongoDB server.

### Step 2: Schema & Repository Implementation (Phase 4)
1. Install `mongoose` (after approval) and implement Layer 5 `mongoConnection.js` + Layer 4 Mongoose models & repository classes implementing the exact Layer 4 contracts.
2. Add connection-failure error translation (`InfrastructureError` → HTTP `503`) and Mongo duplicate-key translation (`11000` → `ConflictError` `409`).
3. Ensure `server/src/config/store.js` startup seed or dedicated CLI script seeds initial demo data idempotently (`upsert`) only in dev/demo mode.

### Step 3: One-Time Idempotent Data Migration Script
1. Read `server/src/config/store-data.json` (if present) and validate schema integrity.
2. Apply canonical schema normalizations during migration:
   - Map `courses.units[].id` → `unitId`, `courses.units[].topics[].id` → `topicId`, and single `prerequisiteTopicId` → `prerequisiteTopicIds: string[]`.
   - Backfill immutable `material_versions` rows from `materials.versions[]` and set `materialId` / `version` on historical chat citations and quiz answers where discoverable.
3. Upsert collections in dependency order across all **17 physical collections**:
   `users` → `courses` *(embedded `units`/`topics`)* → `enrolments` → `materials` & `material_versions` → `material_chunks` → `ingestion_jobs` → `conversations` & `messages` → `questions` → `quiz_attempts` → `activities` → `mastery_records` → `recommendations` → `notifications` → `feedback` → `audit_logs`.
4. Reconcile record counts and sample checksums between JSON source and MongoDB collections before switching `PERSISTENCE_DRIVER=mongo`.

### Step 4: Backup, Restore & Rollback
- **Pre-migration backup:** Copy `store-data.json` to timestamped backup archive.
- **MongoDB backup:** `mongodump --uri="$MONGO_URI" --out=backup-YYYYMMDD`.
- **Restore:** `mongorestore --uri="$MONGO_URI" backup-YYYYMMDD`.
- **Rollback:** Revert `PERSISTENCE_DRIVER` to `local` (with pre-cutover `store-data.json` snapshot) if critical regression occurs before new production writes diverge.

---

## 4. Migration Risks & Mitigations

| Risk | Mitigation |
|---|---|
| Text search ranking differs between JS stemming (`adapters.js`) and MongoDB `$text` | Validate Layer 4 `MongoRetrievalAdapter` against all 80 TDR test cases before cutover. |
| Atlas free-tier network latency or IP allowlist errors | Implement `InfrastructureError` (`503`) + connection retry + health check `/api/health` DB probe. |
| Orphaned binary files if DB write fails after disk upload | Write binary to `FILE_STORAGE_DIR` only after validation, clean up temp file on DB rollback, and run periodic orphan sweep. |
| Cloud Atlas data residency / student privacy (`SG-16`) | Obtain team/faculty sign-off on `SG-16` before storing student records on Atlas. |
