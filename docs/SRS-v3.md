# Software Requirements Specification (SRS) — CatchUp v3

**Status:** Approved Plan / Specification | **Baseline:** CatchUp v2 (`67adc1f`) | **Target Stack:** Node.js ESM, Express 5, Knex.js (`better-sqlite3` | `pg` | `mysql2`), React 19 / Tailwind v4 / Recharts PWA, Stateless Streamable HTTP MCP, Docker Compose (`sqlite` / `postgres` / `mysql` profiles)

---

## 1. Overview & Goal
* **Problem Statement (v2 → v3):** CatchUp v2 runs exclusively on synchronous `better-sqlite3` with in-process memory locks for recurring jobs and LLM photo processing, and relies on SQLite's `.backup()` API for database backups. Users deploying CatchUp onto home-lab servers, managed cloud databases, or multi-container setups need first-class **PostgreSQL** and **MySQL / MariaDB** support, a clean one-command path to migrate existing SQLite data, safe multi-instance job coordination without adding Redis, and dialect-agnostic backup/restore.
* **North Star Goal:** Make CatchUp a **multi-database, operationally resilient** personal finance server supporting **SQLite (default), PostgreSQL 14+, and MySQL 8.0+ / MariaDB 10.6+** from a single codebase and single Docker image, with 100% backwards compatibility for v2 REST APIs, existing SQLite databases, and MCP v2 agents.
* **Success Criteria:**
  1. The exact same server binary and Docker image runs seamlessly against SQLite, PostgreSQL, or MySQL/MariaDB via `DB_CLIENT` / `DATABASE_URL` or discrete `DB_*` environment variables.
  2. Existing v2 SQLite `catchup.db` files upgrade in-place automatically on boot with zero data loss.
  3. Existing SQLite instances can be migrated in full (including users, password hashes, and Hermes MCP token hashes) to PostgreSQL or MySQL via a single CLI command with `--dry-run` and row-count verification.
  4. Multiple server replicas sharing a PostgreSQL or MySQL database never duplicate recurring postings, webhook nudges, or LLM receipt parses.
  5. Users on any database engine can export and restore their account data as lightweight **JSON** or a **ZIP bundle including receipt images**, choosing between **Replace** and **Merge-by-ID** after a dry-run preview.

---

## 2. Scope (v3 vs. Deferred to v4)

### In Scope (v3)
* **Multi-Database Support via Knex.js:** Runtime-selectable `DB_CLIENT=sqlite | postgres | mysql` (default `sqlite`), supporting both unified `DATABASE_URL` (`sqlite://`, `postgres://`, `postgresql://`, `mysql://`, `mariadb://`) and discrete `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, `DB_POOL_MIN`, `DB_POOL_MAX`.
* **Cross-Dialect Async Repository Layer & Migrations:** Convert all 8 models, controllers, services, and MCP tools from synchronous `better-sqlite3` to `async`/`await` Knex queries with strict cross-dialect types (PostgreSQL 14+, MySQL 8.0+, MariaDB 10.6+, SQLite 3).
* **Zero-Loss v2 → v3 SQLite Upgrade:** Automatic detection and in-place upgrade of existing v2 SQLite `catchup.db` databases into the v3 Knex schema.
* **SQLite → PostgreSQL / MySQL Full-Instance Migration CLI:** Copies all tables in FK-safe order (`users`, `user_settings`, `wallets`, `recurring_rules`, `transactions`, `review_inbox`, `budgets`, `api_tokens`) preserving UUIDs, password hashes, and MCP token hashes, with `--dry-run`, `--force`, and row-count verification.
* **Multi-Instance Safety (No Redis):**
  * DB-backed distributed lease table (`job_locks`) guarding recurring rule processing and stale-inbox webhook nudges.
  * DB-claimed LLM photo leases (`processing_locked_at`, `locked_by` on `review_inbox`) with automatic stale-lease recovery after crashes or restarts.
* **Portable Backup & Restore (JSON or ZIP with Receipt Images):**
  * Export choice: **JSON only** (`GET /api/backup/export?format=json`) or **ZIP bundle with receipt photos** (`GET /api/backup/export?format=zip`).
  * Restore flow: `POST /api/backup/restore/preview` (validation + counts + existing ID conflict count) → `POST /api/backup/restore` with mode `replace` or `merge` inside an atomic DB transaction (preserving user credentials & API tokens; zip-slip & MIME validated).
  * Retain `GET /api/backup/db` when `DB_CLIENT=sqlite` (disabled with clear `400` on Postgres/MySQL, hidden cleanly in Settings UI).
* **Operational Readiness & Docker Compose Profiles:**
  * DB-pinging `GET /api/health` returning `200` (`{ status: 'ok', db: { client, connected: true } }`) or `503` if DB is unreachable.
  * Graceful `SIGTERM`/`SIGINT` shutdown draining HTTP, scheduler, worker, and Knex connection pool.
  * Active DB engine (`sqlite` | `postgres` | `mysql`) surfaced in Settings UI.
  * Docker Compose profiles (`sqlite`, `postgres`, `mysql`) with healthchecks and persistent volumes.
  * Automated test suite running against SQLite by default + optional `TEST_POSTGRES_URL` / `TEST_MYSQL_URL` live matrix targets.

### Out of Scope (Deferred to v4 / Future)
* Multi-currency wallets & FX exchange rates.
* S3-compatible object storage (`STORAGE_DRIVER=s3`) — v3 keeps local disk `UPLOADS_DIR`.
* Bank / e-wallet statement CSV or PDF bulk import.
* OAuth / OIDC social login.
* Offline IndexedDB write queue / background sync.
* Native mobile app.

---

## 3. Functional Requirements

| ID | Feature / Area | Expected Behavior & Edge Cases |
| :--- | :--- | :--- |
| **FR-1** | **Runtime DB Configuration & Pooling** | Server resolves engine from `DB_CLIENT` or `DATABASE_URL` scheme (defaulting to `sqlite` using `DB_PATH`). Supports both `DATABASE_URL` and discrete `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL`, `DB_POOL_MIN`, `DB_POOL_MAX`. Rejects invalid `DB_CLIENT` or incomplete Postgres/MySQL credentials at boot with a clear error message. Normalizes `pg` `NUMERIC` and `mysql2` `DECIMAL` values to JS numbers consistently. |
| **FR-2** | **Cross-Dialect Migrations & v2 SQLite Upgrade** | On boot, Knex runs pending migrations (`knex_migrations`). If an existing v2 SQLite DB is detected (legacy `schema_migrations` table present without `knex_migrations`), migration bootstrapper safely upgrades tables in-place (adding `users.username_lower`, `budgets.category_key`, `review_inbox.processing_locked_at`, `review_inbox.locked_by`, `job_locks`) and backfills normalized keys with zero data loss. Fresh SQLite, PostgreSQL, and MySQL databases initialize cleanly from scratch. |
| **FR-3** | **Full Async Model & API Parity** | All v1/v2 REST endpoints (`/api/auth`, `/api/wallets`, `/api/transactions`, `/api/inbox`, `/api/photos`, `/api/analytics`, `/api/budgets`, `/api/recurring`, `/api/tokens`, `/api/uploads`) and all 9 MCP v2 tools behave identically across SQLite, PostgreSQL, and MySQL/MariaDB. All multi-step writes (confirming an inbox item, executing a recurring occurrence, restoring a backup) execute inside Knex transactions (`db.transaction`). |
| **FR-4** | **DB-Backed Distributed Job Leases** | Recurring rule execution (`recurring_scheduler`) and webhook nudges (`nudge_dispatcher`) acquire a TTL lease row in `job_locks` (`lock_key`, `owner_id`, `locked_until`). Acquisition uses atomic conditional update/insert inside a transaction so only one instance executes a job at a time. Expired leases (`locked_until < now`) are automatically reclaimable after a crash. |
| **FR-5** | **DB-Claimed LLM Photo Worker** | Pending photo items in `review_inbox` are claimed atomically via `processing_locked_at` and `locked_by` (instance ID). A periodic sweeper recovers items whose `processing_locked_at` exceeds the lease timeout (default 5 minutes) back to `failed` (or re-claimable) so crashed pods never leave receipts stuck spinning forever. |
| **FR-6** | **SQLite → PG/MySQL Migration CLI** | Command `pnpm --filter catchup-server run db:migrate-data` accepts `--from <sqlite_path_or_url>` and `--to <postgres_or_mysql_url>` (or env fallbacks `SOURCE_DB_PATH` and `DATABASE_URL`), plus `--dry-run` and `--force`. Runs v3 schema migrations on the target, verifies target is empty unless `--force`, copies all 8 user/app tables in FK order inside a transaction, and asserts source row count === target row count per table. Existing user passwords and Hermes MCP tokens work immediately on the new DB. |
| **FR-7** | **Portable Backup Export (JSON & ZIP)** | Authenticated `GET /api/backup/export?format=json|zip` exports the logged-in user's data (`format_version: 1`, `exported_at`, `user_summary`, `wallets`, `recurring_rules`, `transactions`, `review_inbox`, `budgets`, `user_settings`). `format=json` downloads `catchup-export-YYYY-MM-DD.json`. `format=zip` streams `catchup-export-YYYY-MM-DD.zip` containing `backup.json` plus `uploads/<filename>` for all existing receipt image files owned by that user. `GET /api/backup/db` stays available only when `DB_CLIENT=sqlite` (returns HTTP 400 with helpful message on Postgres/MySQL). |
| **FR-8** | **Portable Backup Restore (Preview + Replace / Merge)** | `POST /api/backup/restore/preview` accepts multipart `.json` or `.zip` upload (max 100 MB), validates schema & `format_version`, prevents zip-slip (`..` paths) and disallowed non-image files inside `uploads/`, and returns a dry-run summary: item counts per entity, attached image count, and number of existing IDs that would be skipped/updated in merge mode. `POST /api/backup/restore` accepts the file + `mode=replace|merge` and runs atomically inside a DB transaction: `replace` clears only the authenticated user's financial data (preserving login & API tokens) and inserts the backup; `merge` inserts missing IDs and updates matching user-owned IDs without deleting unrelated existing rows. |
| **FR-9** | **Health Check, Graceful Shutdown & Engine UI** | `GET /api/health` executes `SELECT 1` against the active DB; returns `200 { status: 'ok', db: { client, connected: true } }` or `503 { status: 'degraded', db: { client, connected: false } }`. On `SIGTERM`/`SIGINT`, server stops accepting new requests, halts scheduler intervals, and destroys the Knex pool cleanly. Settings UI displays the active database engine (`SQLite`, `PostgreSQL`, or `MySQL`), shows Export JSON / Export ZIP + Restore UI on all engines, and shows the raw `.db` backup button only on SQLite. |
| **FR-10** | **Docker Compose Profiles** | `docker-compose.yml` defines optional profiles (`postgres`, `mysql`) alongside default `sqlite`, allowing `docker compose up -d` (SQLite), `docker compose --profile postgres up -d` (CatchUp + PostgreSQL 16), or `docker compose --profile mysql up -d` (CatchUp + MySQL 8.4) with healthchecks and persistent named volumes. |

---

## 4. Non-Functional Requirements
* **Zero Breaking Changes:** All v2 frontend flows, REST routes, and all 9 MCP v2 tools work without breaking changes.
* **Cross-Dialect Determinism:** No SQLite-only SQL functions (`datetime('now')`, `substr`, `INSERT OR IGNORE`) in application models; timestamps are generated as ISO-8601 UTC strings in Node or via dialect-neutral Knex helpers, and month filtering uses portable `date >= 'YYYY-MM-01' AND date <= 'YYYY-MM-DD'` / `LIKE 'YYYY-MM%'` or JS aggregation on indexed date ranges.
* **Security:**
  * ZIP restore strictly rejects path traversal entries (`..`, absolute paths), symlinks, oversized decompressed payloads (zip-bomb guard: max 150 MB total uncompressed), and non-image files under `uploads/`.
  * Restore is strictly scoped to `req.user.id` — exported `user_id` fields are ignored and rewritten to `req.user.id` on restore so a backup from one user/instance cleanly imports into another account without cross-user contamination.
  * DB credentials are never logged or returned in `/api/health` or `/api/config`.
* **Performance:** Connection pooling configured cleanly (`min: 2, max: 10` default for Postgres/MySQL; single connection with WAL for SQLite); all hot queries backed by composite indexes.

---

## 5. Key Technical Trade-offs & Decisions
* **Decision 1 — Knex.js query builder over Prisma / Drizzle.**
  A single Docker image must switch dynamically at runtime between `sqlite`, `postgres`, and `mysql` via `DB_CLIENT`. Knex supports all three natively at runtime with one query API, first-class transactions, and standard migrations — without Prisma's multi-client codegen or Drizzle's three separate dialect table schemas.
* **Decision 2 — Normalized uniqueness columns (`username_lower`, `category_key`) instead of functional indexes.**
  SQLite, PostgreSQL, MySQL 8.0, and MariaDB 10.6 diverge sharply on functional unique indexes and `NULL` uniqueness semantics. Storing explicit `username_lower` (`UNIQUE NOT NULL`) and `budgets.category_key` (`'__overall__'` or lowercased category, `UNIQUE(user_id, category_key)`) makes constraints 100% identical across all four engines.
* **Decision 3 — DB-backed `job_locks` instead of Redis.**
  Keeps deployment simple (just CatchUp + optional Postgres/MySQL, no extra Redis container) while providing safe distributed mutual exclusion for recurring rules, webhook nudges, and LLM photo processing.
* **Decision 4 — Portable JSON & ZIP backup/restore alongside SQLite `.db` snapshot.**
  Gives users on PostgreSQL and MySQL first-class UI backup/restore (with optional receipt photos in ZIP) and enables engine-to-engine portability even without shell access to the migration CLI.
* **Decision 5 — Defer multi-currency & S3 to v4.**
  Keeps v3 focused on rock-solid database abstraction, data integrity, and operational reliability without conflating schema dialect refactoring with FX accounting complexity.
