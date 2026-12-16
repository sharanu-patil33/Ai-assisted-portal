# Phase 3 Stage 3G — MongoDB Cutover Rollback & Recovery Procedure

**Project:** AI-Assisted Personalized Learning System for Engineering Courses  
**Authoritative Source Backup:** `server/backups/store-data.2026-12-16T09-21-44-923Z.bak.json` (`22,623` bytes)  
**Verified Backup SHA-256:** `a0e098bc80763a60e766dc7ef2b9df08749bdae28bba71eb1e329adf4ab14a59`  
**Target Development MongoDB:** `ai_personalized_learning` (`127.0.0.1:27018`, replica set `rs0`)

---

## 1. Non-Negotiable Safety Principles

1. **Never delete `server/src/config/store-data.json` or `server/backups/store-data.2026-12-16T09-21-44-923Z.bak.json`.**
2. **Never discard or drop MongoDB data during rollback.** MongoDB holds all post-cutover application writes.
3. **Never run dual active drivers concurrently.** Quiesce traffic and stop the running backend before changing `PERSISTENCE_DRIVER` so split-brain writes cannot occur.

---

## 2. Identifying the Authoritative Database Before Rollback

- **Zero post-cutover writes on MongoDB:** `ai_personalized_learning` matches the parity baseline (`48` migrated docs across `11` collections). `store-data.json` and `ai_personalized_learning` contain equivalent baseline state.
- **Any writes created after cutover (`users`, `courses`, `enrolments`, `materials`, `messages`, `quiz_attempts`, `audit_logs`, etc.):** MongoDB `ai_personalized_learning` is the **sole authoritative database** for post-cutover state. Switching `PERSISTENCE_DRIVER=mongo` -> `local` alone will **not** copy post-cutover MongoDB records back into `store-data.json`.

---

## 3. Step-by-Step Controlled Rollback Procedure

### Step 1 — Stop the Running Backend Safely
1. Send `SIGINT` (`Ctrl+C`) or `SIGTERM` to the Node/Express process.
2. Confirm clean HTTP server close and `[MongoDB] Disconnected` shutdown log (registered in [server.js](file:///C:/Users/SATISH/Desktop/ai%20assisted%20learning%20platform/AI-Personalized-Learning/server/src/server.js)).
3. Verify port `5000` (or configured `PORT`) is no longer accepting writes before touching configuration.

### Step 2 — Preserve Post-Cutover MongoDB Writes
Before changing `.env`, capture an immutable MongoDB snapshot so zero post-cutover data is lost:
```powershell
mongodump --uri="mongodb://127.0.0.1:27018/ai_personalized_learning?replicaSet=rs0" --out="server/backups/mongodump-rollback-$(Get-Date -Format 'yyyyMMddTHHmmss')"
```
*(Or export changed collections via MongoDB Compass / Node export script into `server/backups/` if `mongodump` CLI is unavailable on the workstation.)*

### Step 3 — Verify `LocalStore` Integrity (Restore from Backup Only If Modified/Corrupted)
Check the SHA-256 of `server/src/config/store-data.json`:
```powershell
Get-FileHash "server\src\config\store-data.json" -Algorithm SHA256
```
- If intact (`A0E098BC80763A60E766DC7EF2B9DF08749BDAE28BBA71EB1E329ADF4AB14A59`), keep it untouched.
- Only if `store-data.json` was corrupted or unexpectedly overwritten and you intend to restore pre-cutover baseline, verify the backup hash first and copy (never delete backup):
```powershell
Get-FileHash "server\backups\store-data.2026-12-16T09-21-44-923Z.bak.json" -Algorithm SHA256
Copy-Item "server\backups\store-data.2026-12-16T09-21-44-923Z.bak.json" "server\src\config\store-data.json"
```

### Step 4 — Switch Persistence Driver Back to `local`
Update `server/.env` (untracked):
```env
PERSISTENCE_DRIVER=local
```
*(Optional: keep `MONGODB_URI` configured or unset; `LocalStore` uses `store-data.json` cleanly when `PERSISTENCE_DRIVER=local`.)*

### Step 5 — Restart & Verify `LocalStore` Runtime
1. Start the server (`npm --prefix server run dev` or `node server/src/server.js`).
2. Confirm `/api/health` returns:
   - `"status": "ok"`
   - `"persistenceDriver": "local"`
3. Run `node --test server/test/*.test.js` (`LocalStore` default mode) to verify full operational health.
