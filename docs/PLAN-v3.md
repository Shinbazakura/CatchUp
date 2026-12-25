# Implementation Plan — CatchUp v3

This plan breaks [SRS-v3.md](file:///D:/Project/CatchUp/docs/SRS-v3.md) and [ERD-v3.md](file:///D:/Project/CatchUp/docs/ERD-v3.md) into **4 vertical-slice phases**, keeping every phase testable and 100% backwards-compatible with CatchUp v2's REST API, UI workflows, and MCP v2 contract.

---

## Phase 1 — Knex.js Database Layer, Connection Config & Cross-Dialect Migrations
**Goal:** Introduce runtime-selectable `sqlite`, `postgres`, and `mysql` support with pooling, DB-pinging health check, graceful shutdown, and zero-loss v2 SQLite upgrade.

### Dependencies
* `server/`: add `knex`, `pg`, `mysql2` (keep `better-sqlite3` as default SQLite driver) plus `archiver` and `adm-zip` (for Phase 4 ZIP backup/restore).

### Backend Tasks
1. **Env & DB Config (`server/config/env.js`, `server/config/db.js`):**
   - Resolve `dbClient` (`sqlite` | `postgres` | `mysql`) from `DB_CLIENT` or `DATABASE_URL` scheme.
   - Support both `DATABASE_URL` and discrete `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, `DB_POOL_MIN`, `DB_POOL_MAX`.
   - Build Knex instance in `initDB(overrideConfig?)`:
     - `sqlite`: `client: 'better-sqlite3'`, `useNullAsDefault: true`, `pool.afterCreate` enabling `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`.
     - `postgres`: `client: 'pg'`, connection string or discrete host/port/user/password/db + SSL option, pool `min`/`max`.
     - `mysql`: `client: 'mysql2'`, connection string or discrete config + `decimalNumbers: true`, `timezone: 'Z'`, pool `min`/`max`.
   - Export `initDB()`, `getDB()` (returns Knex instance), `getDbClient()`, `pingDB()`, `closeDB()` (calls `await knex.destroy()`).
2. **Cross-Dialect Knex Migration (`server/config/migrations/202612250001_v3_initial_schema.js`):**
   - Handle both fresh SQLite/Postgres/MySQL creation AND in-place v2 SQLite upgrade (detecting legacy v2 tables, adding & backfilling `users.username_lower`, `budgets.category_key`, `review_inbox.processing_locked_at`, `review_inbox.locked_by`, and creating `job_locks`).
   - Run migrations automatically in `initDB()` via a custom in-memory Knex `migrationSource` (works identically in dev, tests, and bundled Docker builds without filesystem cwd quirks).
3. **Health Check & Graceful Shutdown (`server/routes/index.js`, `server/index.js`):**
   - `GET /api/health` calls `await pingDB()` and returns `200 { status: 'ok', db: { client, connected: true } }` or `503`.
   - `GET /api/config` exposes `dbClient` (`sqlite` | `postgres` | `mysql`) so Settings UI adapts cleanly.
   - Handle `SIGTERM` and `SIGINT` in `server/index.js` to stop scheduler, close HTTP server, and call `await closeDB()`.

---

## Phase 2 — Async Knex Models, Controllers, Middleware & MCP Server
**Goal:** Migrate every model, controller, middleware, and MCP tool from synchronous `better-sqlite3` to clean, dialect-neutral `async`/`await` Knex queries.

### Backend Tasks
1. **Async Models (`server/models/*.js`):**
   - `userModel.js`: query/insert using `username_lower` for case-insensitive uniqueness across all 3 engines.
   - `walletModel.js`: compute accurate balances (`initial_balance + income - expense - outgoing_transfers - outgoing_fees + incoming_transfers`) and `transaction_count`/`recurring_count` using Knex queries with `Number()` coercion.
   - `transactionModel.js`: async CRUD, cross-dialect search (`LOWER(COALESCE(note, '')) LIKE ?`), transfer-aware `wallet_id` filter, async `getSummaryByUser` and `getMonthlyTrendByUser` (aggregating by `date.slice(0, 7)` in JS from date-bounded rows or portable SQL so SQLite/Postgres/MySQL produce identical results!).
   - `reviewInboxModel.js`: async CRUD + atomic DB claim (`claimForProcessing`) + stale lease recovery (`recoverStuckProcessing(staleCutoffIso)`).
   - `budgetModel.js`: async upsert using `category_key` (`__overall__` or lowercased category) via transaction check-then-update/insert (100% dialect-neutral across SQLite, Postgres, MySQL, MariaDB).
   - `recurringRuleModel.js`: async CRUD + `findDueRules` + `markRuleAdvanced`.
   - `apiTokenModel.js`: async token creation, SHA-256 lookup + `last_used_at` update, revocation.
   - `userSettingsModel.js`: async upsert of `last_nudge_sent_at`.
   - `jobLockModel.js` (new): `acquireLease(lockKey, ownerId, ttlMs)` and `releaseLease(lockKey, ownerId)`.
2. **Async Middleware, Controllers & Services:**
   - Update `auth.js`, `mcpAuth.js`, all controllers (`auth`, `wallet`, `transaction`, `photo`, `analytics`, `budget`, `recurring`, `token`, `backup`), `fileService.js`, and `mcpService.js` to `await` model calls and use `await db.transaction(async (trx) => ...)` for atomic multi-step operations.
   - Ensure Express 5 automatically forwards async rejections to the centralized error handler.

---

## Phase 3 — Multi-Instance Job Locks, DB-Claimed LLM Leases & Migration CLI
**Goal:** Make background jobs safe across multiple replicas and deliver the one-command SQLite → PostgreSQL/MySQL migration CLI.

### Backend Tasks
1. **Distributed Scheduler & Nudge Locks (`server/services/schedulerService.js`, `server/services/nudgeService.js`):**
   - Guard `processDueRecurringRules` with `jobLockModel.acquireLease('recurring_scheduler', instanceId, 60_000)` and release in `finally`.
   - Guard `checkAndSendBacklogNudges` with `jobLockModel.acquireLease('nudge_dispatcher', instanceId, 60_000)` and release in `finally`.
   - Keep per-user on-demand catch-up lightweight and safe under concurrent requests.
2. **DB-Claimed LLM Photo Worker (`server/services/backlogWorker.js`):**
   - Atomically claim items in `review_inbox` with `processing_locked_at` and `locked_by = INSTANCE_ID` before calling `llmService`.
   - Release/clear `processing_locked_at` and `locked_by` when writing `ready`/`failed` result.
   - Run periodic stale-lease recovery (default 5 minutes) + startup recovery.
3. **Full-Instance SQLite → PG/MySQL Migration CLI (`server/scripts/migrate-data.js`):**
   - Add `"db:migrate-data": "node scripts/migrate-data.js"` to `server/package.json` and root `package.json`.
   - CLI options: `--from <sqlite_path_or_url>`, `--to <postgres_or_mysql_url>`, `--dry-run`, `--force`.
   - Opens source SQLite DB (automatically supporting both v2 and v3 SQLite schemas!), runs v3 Knex migrations on target Postgres/MySQL DB, verifies target is empty unless `--force`, copies all 8 tables in FK-safe order (`users` → `user_settings` → `wallets` → `recurring_rules` → `transactions` → `review_inbox` → `budgets` → `api_tokens`) inside a transaction, and verifies exact row-count parity per table.

---

## Phase 4 — Portable JSON / ZIP Backup & Restore, Settings UI & Docker Compose Profiles
**Goal:** Deliver engine-independent backup/restore (JSON or ZIP with receipt photos) and turnkey Docker Compose profiles for SQLite, PostgreSQL, and MySQL.

### Backend Tasks
1. **Portable Export & Restore Service (`server/services/backupService.js`, `server/controllers/backupController.js`, `server/routes/index.js`):**
   - `GET /api/backup/export?format=json|zip`:
     - Builds versioned backup payload (`format_version: 1`) scoped to `req.user.id`.
     - For `format=json`, returns downloadable JSON attachment.
     - For `format=zip`, streams ZIP archive via `archiver` containing `backup.json` + all existing owned receipt images under `uploads/<filename>`.
   - `POST /api/backup/restore/preview` & `POST /api/backup/restore`:
     - Uses `multer` memory/temp upload (max 100 MB) accepting `.json` or `.zip`.
     - Validates `format_version`, entity references, zip-slip protection, zip-bomb limit (150 MB uncompressed), and image MIME/extension allowlist.
     - Rewrites all `user_id` values to `req.user.id`.
     - `mode=replace`: inside `db.transaction`, deletes user's existing `review_inbox`, `transactions`, `recurring_rules`, `budgets`, `wallets`, `user_settings` (never touching `users` or `api_tokens`!), cleans orphaned images, and inserts backup rows + writes restored ZIP images.
     - `mode=merge`: inserts missing IDs and updates existing user-owned IDs cleanly.
   - Update `GET /api/backup/db` to work via underlying SQLite connection when `dbClient === 'sqlite'` and return HTTP `400` on Postgres/MySQL.

### Frontend Tasks
1. **Types & API Client (`client/src/types/index.ts`, `client/src/api/client.ts`):**
   - Add `dbClient` to `AppConfig`, `BackupPreviewResponse`, `BackupRestoreResponse`, plus `api.exportBackup('json' | 'zip')`, `api.previewBackupRestore(file)`, and `api.restoreBackup(file, mode)`.
2. **Settings Page Upgrades (`client/src/pages/SettingsPage.tsx`):**
   - Show active Database Engine badge (`SQLite` / `PostgreSQL` / `MySQL`) in Account/Runtime Config card.
   - Upgrade **Data & Backup** section:
     - **Export JSON** button + **Export ZIP (with receipts)** button (available on ALL database engines!).
     - **Download SQLite `.db` Snapshot** button shown conditionally only when `config.dbClient === 'sqlite'`.
     - **Restore Backup** file picker (`.json` / `.zip`) → shows dry-run preview counts modal/card → user selects **Replace all my data** or **Merge by ID** → confirms & refreshes wallets/transactions/inbox/budgets!

### Deployment & Docs Tasks
1. **Docker Compose Profiles (`docker-compose.yml`, `.env.example`, `README.md`):**
   - Keep `docker compose up -d` working out of the box with SQLite.
   - Add `postgres` profile (`postgres:16-alpine` service + healthcheck + `catchup-postgres` service or override profile env) and `mysql` profile (`mysql:8.4` service + healthcheck).
   - Document `DB_CLIENT`, `DATABASE_URL`, discrete `DB_*` vars, `db:migrate-data` CLI usage, and backup/restore in `.env.example` and `README.md`.

---

## Verification Matrix
* **Default SQLite suite (`pnpm test`):**
  - Existing v1 compatibility suite (`api-and-mcp.test.js`) passing 100% asynchronously.
  - Existing v2 feature suite (`v2-features.test.js`, including v1 → v3 and v2 → v3 in-place SQLite migration tests) passing 100%.
  - New `v3-multidb-and-backup.test.js` covering:
    - Knex config parser (`DATABASE_URL` + discrete `DB_*` for sqlite, postgres, mysql).
    - DB-pinging `/api/health`.
    - Distributed `job_locks` lease contention & expired-lease takeover.
    - DB-claimed LLM photo leases & stale-lease recovery.
    - Portable JSON export/restore (`replace` & `merge`), ZIP export/restore with receipt images + zip-slip rejection.
    - Full-instance `migrate-data` CLI test (SQLite source → fresh target DB with `--dry-run`, full copy, and row-count verification).
* **Optional live DB matrix:** Running `TEST_POSTGRES_URL=postgres://... pnpm test` or `TEST_MYSQL_URL=mysql://... pnpm test` executes the full integration suite directly against live PostgreSQL or MySQL/MariaDB servers!
* **Client verification:** `pnpm lint`, `pnpm typecheck`, `pnpm build`.
