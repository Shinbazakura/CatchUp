# Entity-Relationship Diagram & Cross-Dialect Schema — CatchUp v3

This document defines the CatchUp v3 cross-dialect schema for **SQLite 3**, **PostgreSQL 14+**, and **MySQL 8.0+ / MariaDB 10.6+**, extending [ERD-v2.md](file:///D:/Project/CatchUp/docs/ERD-v2.md) with normalized uniqueness keys, multi-instance job locks, and DB-claimed LLM photo leases.

---

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
    User ||--o{ Wallet : "owns"
    User ||--o{ Transaction : "owns"
    User ||--o{ ReviewInbox : "owns"
    User ||--o{ Budget : "sets"
    User ||--o{ RecurringRule : "schedules"
    User ||--o{ ApiToken : "issues"
    User ||--o| UserSettings : "configures"

    Wallet ||--o{ Transaction : "source wallet (wallet_id)"
    Wallet ||--o{ Transaction : "destination wallet (to_wallet_id)"
    Wallet ||--o{ RecurringRule : "source wallet (wallet_id)"
    Wallet ||--o{ RecurringRule : "destination wallet (to_wallet_id)"

    RecurringRule ||--o{ Transaction : "auto-logged"
    RecurringRule ||--o{ ReviewInbox : "queued due item"
    Transaction ||--o| ReviewInbox : "confirmed from"

    User {
        varchar id PK
        varchar username
        varchar username_lower UK "normalized lowercase unique key"
        varchar password_hash
        varchar created_at "ISO-8601 UTC"
    }

    Wallet {
        varchar id PK
        varchar user_id FK
        varchar label
        decimal initial_balance "default 0"
        varchar created_at
    }

    Transaction {
        varchar id PK
        varchar user_id FK
        varchar wallet_id FK "source wallet"
        varchar to_wallet_id FK "nullable; required for transfer"
        varchar type "expense | income | transfer"
        decimal amount "must be > 0"
        decimal transfer_fee "default 0; >= 0"
        varchar category
        text note "nullable"
        varchar image_url "nullable"
        varchar date "YYYY-MM-DD"
        boolean is_adjustment "default false"
        varchar recurring_rule_id FK "nullable"
        varchar created_at
        varchar updated_at
    }

    ReviewInbox {
        varchar id PK
        varchar user_id FK
        varchar source "photo | mcp_agent | recurring"
        varchar image_url "nullable"
        text llm_result "nullable JSON string"
        text draft_payload "nullable JSON string"
        text source_metadata "nullable JSON string"
        varchar recurring_rule_id FK "nullable"
        varchar status "pending | confirmed | discarded"
        varchar confirmed_transaction_id FK "nullable"
        varchar processing_locked_at "nullable ISO-8601 UTC lease"
        varchar locked_by "nullable instance id"
        varchar created_at
    }

    Budget {
        varchar id PK
        varchar user_id FK
        varchar category "nullable; NULL = overall cap"
        varchar category_key "NOT NULL; __overall__ or lower(category)"
        decimal monthly_limit "must be > 0"
        varchar created_at
        varchar updated_at
    }

    RecurringRule {
        varchar id PK
        varchar user_id FK
        varchar wallet_id FK
        varchar to_wallet_id FK "nullable"
        varchar type "expense | income | transfer"
        decimal amount "must be > 0"
        decimal transfer_fee "default 0"
        varchar category
        text note "nullable"
        varchar cadence "daily | weekly | monthly | yearly"
        integer anchor_day "1-31"
        varchar next_run_date "YYYY-MM-DD"
        varchar end_date "nullable YYYY-MM-DD"
        varchar execution_mode "auto_log | queue_inbox"
        boolean is_active "default true"
        varchar last_run_at "nullable"
        varchar created_at
        varchar updated_at
    }

    ApiToken {
        varchar id PK
        varchar user_id FK
        varchar label
        varchar token_hash UK
        varchar token_prefix
        varchar scope "read_only | read_and_draft"
        varchar created_at
        varchar last_used_at "nullable"
    }

    UserSettings {
        varchar user_id PK,FK
        varchar last_nudge_sent_at "nullable"
        varchar updated_at
    }

    JobLock {
        varchar lock_key PK "e.g. recurring_scheduler | nudge_dispatcher"
        varchar owner_id "instance UUID"
        varchar locked_until "ISO-8601 UTC expiry"
        varchar updated_at
    }
```

---

## 2. Cross-Dialect Column Type Mapping

To guarantee identical behavior across SQLite 3, PostgreSQL 14+, MySQL 8.0+, and MariaDB 10.6+:

| Logical Type | Knex Definition | SQLite 3 | PostgreSQL 14+ | MySQL 8.0+ / MariaDB 10.6+ |
| :--- | :--- | :--- | :--- | :--- |
| UUID PK / FK | `t.string(col, 36)` | `varchar(36)` | `varchar(36)` | `varchar(36)` |
| Short Label / Category | `t.string(col, 64)` | `varchar(64)` | `varchar(64)` | `varchar(64)` |
| Enum String | `t.string(col, 24)` | `varchar(24)` | `varchar(24)` | `varchar(24)` |
| Date (`YYYY-MM-DD`) | `t.string(col, 10)` | `varchar(10)` | `varchar(10)` | `varchar(10)` |
| UTC Timestamp | `t.string(col, 32)` | `varchar(32)` | `varchar(32)` | `varchar(32)` |
| Money / Amount | `t.decimal(col, 18, 4)` | `numeric(18, 4)` | `numeric(18, 4)` | `decimal(18, 4)` |
| Boolean Flag | `t.boolean(col)` | `boolean` (0/1) | `boolean` | `tinyint(1)` |
| Notes / JSON Envelopes | `t.text(col)` | `text` | `text` | `text` |
| SHA-256 Token Hash | `t.string(col, 64)` | `varchar(64)` | `varchar(64)` | `varchar(64)` |
| File Relative Path | `t.string(col, 255)` | `varchar(255)` | `varchar(255)` | `varchar(255)` |

### Cross-Dialect Conventions
* **Timestamps:** Stored as ISO-8601 UTC strings (`new Date().toISOString()`, e.g. `2026-12-25T10:15:30.000Z`) generated in Node so lexical ordering (`ORDER BY created_at DESC`, `locked_until < ?`) is 100% consistent across all 3 engines without timezone-session drift.
* **Numbers:** Every monetary value read from Knex is explicitly coerced with `Number(val || 0)` in model hydrators (because `pg` returns `NUMERIC` as strings and `mysql2` may return `DECIMAL` as strings).
* **Booleans:** Coerced with `Boolean(val)` on reads and passed as `true`/`false` (Knex maps cleanly to `1/0` on SQLite/MySQL and `TRUE/FALSE` on Postgres).
* **Normalized Unique Constraints:**
  * `users`: `UNIQUE(username_lower)` — avoids case-sensitivity mismatch between PostgreSQL (case-sensitive by default) and MySQL (`utf8mb4_0900_ai_ci` case-insensitive by default).
  * `budgets`: `UNIQUE(user_id, category_key)` where `category_key = category ? category.trim().toLowerCase() : '__overall__'` — works identically on SQLite, Postgres, MySQL, and MariaDB without functional unique indexes.

---

## 3. Indexes & Multi-Instance Lease Semantics

### Required Indexes
* `idx_wallets_user_id` on `wallets(user_id)`
* `idx_transactions_user_date` on `transactions(user_id, date, created_at)`
* `idx_transactions_wallet_id` on `transactions(wallet_id)`
* `idx_transactions_to_wallet_id` on `transactions(to_wallet_id)`
* `idx_transactions_user_type_date` on `transactions(user_id, type, date)`
* `idx_review_inbox_user_status` on `review_inbox(user_id, status, created_at)`
* `idx_review_inbox_user_source` on `review_inbox(user_id, source, status)`
* `idx_budgets_user_catkey` (`UNIQUE`) on `budgets(user_id, category_key)`
* `idx_recurring_active_next_run` on `recurring_rules(is_active, next_run_date)`
* `idx_api_tokens_user_id` on `api_tokens(user_id)`

### Distributed Lease Protocol (`job_locks`)
```text
acquireLease(lockKey, ownerId, ttlMs):
  now = new Date().toISOString()
  expires = new Date(Date.now() + ttlMs).toISOString()
  inside transaction:
    existing = SELECT * FROM job_locks WHERE lock_key = lockKey
    if !existing:
      INSERT (lock_key, owner_id, locked_until, updated_at) -> return true
    if existing.locked_until <= now OR existing.owner_id == ownerId:
      UPDATE job_locks SET owner_id = ownerId, locked_until = expires, updated_at = now
        WHERE lock_key = lockKey AND (locked_until <= now OR owner_id = ownerId)
      return updatedRows === 1
    return false
```
* On PostgreSQL/MySQL, the `INSERT` race is caught via unique-constraint conflict handling so concurrent instances safely fall through to `false` without throwing errors.
* LLM photo worker claims items atomically with `UPDATE review_inbox SET processing_locked_at = now, locked_by = instanceId WHERE id = ? AND status = 'pending' AND (processing_locked_at IS NULL OR processing_locked_at <= staleCutoff)`.

---

## 4. Migration Strategy (Fresh Install vs. v2 SQLite Upgrade)

* **Migration `202612250001_v3_initial_schema.js`:**
  * Checks `knex.schema.hasTable('users')`:
    * **Fresh DB (SQLite, PostgreSQL, or MySQL):** Creates all 9 v3 tables (`users`, `wallets`, `recurring_rules`, `transactions`, `review_inbox`, `budgets`, `api_tokens`, `user_settings`, `job_locks`) with exact cross-dialect types and indexes.
    * **Existing v2 SQLite DB:** Leaves existing tables and data intact, adds missing v3 columns (`users.username_lower`, `budgets.category_key`, `review_inbox.processing_locked_at`, `review_inbox.locked_by`), backfills `username_lower = LOWER(username)` and `category_key = LOWER(COALESCE(category, '__overall__'))`, adds unique indexes, and creates `job_locks`.
  * Knex records completion in `knex_migrations`; subsequent boots are instant no-ops.
