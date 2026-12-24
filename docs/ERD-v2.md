# Entity-Relationship Diagram & Schema Design — CatchUp v2

This document specifies the CatchUp v2 SQLite schema, balance/analytics invariants, and in-place v1 → v2 migration sequence. It supersedes [ERD.md](file:///D:/Project/CatchUp/docs/ERD.md) for v2 while maintaining zero-loss upgrade compatibility from v1 databases.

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
        string id PK
        string username UK
        string password_hash
        timestamp created_at
    }

    Wallet {
        string id PK
        string user_id FK
        string label
        decimal initial_balance "default 0"
        timestamp created_at
    }

    Transaction {
        string id PK
        string user_id FK
        string wallet_id FK "source wallet"
        string to_wallet_id FK "nullable; required for transfer"
        enum type "expense | income | transfer"
        decimal amount "must be > 0"
        decimal transfer_fee "default 0; >= 0"
        string category
        string note "nullable"
        string image_url "nullable"
        date date "YYYY-MM-DD"
        boolean is_adjustment "0 or 1; default 0"
        string recurring_rule_id FK "nullable"
        timestamp created_at
        timestamp updated_at
    }

    ReviewInbox {
        string id PK
        string user_id FK
        enum source "photo | mcp_agent | recurring"
        string image_url "nullable"
        json llm_result "nullable; photo extraction envelope"
        json draft_payload "nullable; pre-filled draft fields"
        json source_metadata "nullable; agent note, token label, rule info"
        string recurring_rule_id FK "nullable"
        enum status "pending | confirmed | discarded"
        string confirmed_transaction_id FK "nullable"
        timestamp created_at
    }

    Budget {
        string id PK
        string user_id FK
        string category "nullable; NULL = overall monthly cap"
        decimal monthly_limit "must be > 0"
        timestamp created_at
        timestamp updated_at
    }

    RecurringRule {
        string id PK
        string user_id FK
        string wallet_id FK
        string to_wallet_id FK "nullable"
        enum type "expense | income | transfer"
        decimal amount "must be > 0"
        decimal transfer_fee "default 0"
        string category
        string note "nullable"
        enum cadence "daily | weekly | monthly | yearly"
        integer anchor_day "1-31 for monthly clamping"
        date next_run_date "YYYY-MM-DD"
        date end_date "nullable"
        enum execution_mode "auto_log | queue_inbox"
        boolean is_active "0 or 1; default 1"
        timestamp last_run_at "nullable"
        timestamp created_at
        timestamp updated_at
    }

    ApiToken {
        string id PK
        string user_id FK
        string label
        string token_hash UK
        string token_prefix
        enum scope "read_only | read_and_draft"
        timestamp created_at
        timestamp last_used_at "nullable"
    }

    UserSettings {
        string user_id PK,FK
        timestamp last_nudge_sent_at "nullable"
        timestamp updated_at
    }

    SchemaMigration {
        integer version PK
        string name
        timestamp applied_at
    }
```

---

## 2. Balance, Transfer & Analytics Invariants

### Wallet Computed Balance Formula
For any wallet `W`:
```text
balance(W) = W.initial_balance
  + SUM(t.amount)                     WHERE t.wallet_id = W.id AND t.type = 'income'
  - SUM(t.amount)                     WHERE t.wallet_id = W.id AND t.type = 'expense'
  - SUM(t.amount + t.transfer_fee)    WHERE t.wallet_id = W.id AND t.type = 'transfer'
  + SUM(t.amount)                     WHERE t.to_wallet_id = W.id AND t.type = 'transfer'
```

### Transaction Integrity Rules
* When `type IN ('expense', 'income')`:
  * `to_wallet_id` MUST be `NULL`.
  * `transfer_fee` MUST be `0`.
* When `type = 'transfer'`:
  * `to_wallet_id` MUST be non-null, belong to the same `user_id`, and satisfy `to_wallet_id != wallet_id`.
  * `transfer_fee` MUST be `>= 0`.
  * `category` defaults to `'Transfer'` (displayed cleanly in history, excluded from expense category rankings).
* Wallet deletion check:
  * Count all transactions where `wallet_id = W.id OR to_wallet_id = W.id` (and active recurring rules referencing `W.id`). If `> 0`, block deletion with HTTP `409` and exact counts.

### Analytics & Budget Math
* **Total Income:** `SUM(amount)` for `type = 'income'` (filtered by `is_adjustment = 0` when adjustments are excluded).
* **Total Expense:** `SUM(amount)` for `type = 'expense'` **plus** `SUM(transfer_fee)` for `type = 'transfer' AND transfer_fee > 0` (filtered by `is_adjustment = 0` when adjustments are excluded).
* **Transfer Volume:** `SUM(amount)` for `type = 'transfer'` (reported separately, never added to income or expense).
* **Category Spending (for Analytics & Budgets):**
  * Expense rows aggregate under `t.category`.
  * Transfer rows with `transfer_fee > 0` contribute `t.transfer_fee` under the category `'Transfer Fee'`.
* **Budget Uniqueness:**
  * Enforced via SQLite expression unique index:
    `CREATE UNIQUE INDEX idx_budgets_user_category ON budgets(user_id, LOWER(COALESCE(category, '__OVERALL__')))`.

### Review Inbox JSON Envelopes
* `llm_result` (used when `source = 'photo'` or photo-backed `mcp_agent`):
  ```json
  {
    "parse_status": "processing | ready | failed",
    "confidence": "high | medium | low | null",
    "extracted": {
      "amount": 50000,
      "type": "expense | income | transfer",
      "transfer_fee": 0,
      "category": "Food",
      "note": "Merchant / Transfer summary",
      "date": "2026-12-25",
      "source_wallet_hint": "BCA",
      "destination_wallet_hint": "GoPay"
    },
    "error": null
  }
  ```
* `draft_payload` (used for `mcp_agent` text drafts and `recurring` queued items):
  ```json
  {
    "wallet_id": "uuid-or-null",
    "to_wallet_id": "uuid-or-null",
    "type": "expense | income | transfer",
    "amount": 150000,
    "transfer_fee": 0,
    "category": "Bills",
    "note": "Monthly electricity bill",
    "date": "2026-12-25"
  }
  ```

---

## 3. Versioned v1 → v2 Migration Sequence

SQLite cannot `ALTER` existing `CHECK` constraints directly, so table rebuilds follow the official SQLite 12-step pattern inside a transaction (`PRAGMA foreign_keys = OFF` during migration, re-enabled & verified via `PRAGMA foreign_key_check` afterward):

| Version | Migration Name | Operations |
| :--- | :--- | :--- |
| **001** | `v2_wallets_and_transfers` | Add `initial_balance REAL NOT NULL DEFAULT 0` to `wallets`; rebuild `transactions` adding `to_wallet_id`, `transfer_fee`, `is_adjustment`, `recurring_rule_id`, and `CHECK (type IN ('expense', 'income', 'transfer'))`; add index `idx_transactions_to_wallet_id` and `idx_transactions_user_type_date`. |
| **002** | `v2_review_inbox` | Create `review_inbox` table with `source`, nullable `image_url`, `llm_result`, `draft_payload`, `source_metadata`, `recurring_rule_id`, `status`, `confirmed_transaction_id`; copy all existing `photo_backlog` rows with `source = 'photo'`; drop `photo_backlog`; add index `idx_review_inbox_user_status`. |
| **003** | `v2_budgets_and_recurring` | Create `budgets` table + unique expression index on `(user_id, LOWER(COALESCE(category, '__OVERALL__')))`; create `recurring_rules` table + index `idx_recurring_active_next_run ON recurring_rules(is_active, next_run_date)`. |
| **004** | `v2_token_scopes_and_settings` | Add `scope TEXT NOT NULL DEFAULT 'read_only' CHECK (scope IN ('read_only', 'read_and_draft'))` to `api_tokens`; create `user_settings` table for webhook nudge cooldown tracking. |
