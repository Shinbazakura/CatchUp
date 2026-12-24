# Software Requirements Specification (SRS) — CatchUp v2

**Status:** Approved Plan / Specification | **Baseline:** CatchUp v1 (`7123acc`) | **Target Stack:** Single Docker container, SQLite (in-place versioned migrations), Node.js/Express 5, React 19/Tailwind v4/Recharts PWA, OpenAI-compatible Vision LLM, Stateless Streamable HTTP MCP

---

## 1. Overview & Goal
* **Problem Statement (v1 → v2):** CatchUp v1 solved fast receipt capture and basic expense/income logging, but intentionally left wallet balances fuzzy because bank→cash withdrawals and bank→e-wallet top-ups had to be logged as fake expenses/incomes, and wallets had no opening balances or reconciliation flow. Additionally, once transactions are logged, users still lack month-end clarity (cashflow trends, category breakdowns, budget limits) and have to manually re-enter recurring bills or remember to check their backlog.
* **North Star Goal:** Deliver **accurate wallet balances and month-end clarity** while keeping CatchUp's "capture fast, review when ready" philosophy effortless — including human-in-the-loop agent submissions (e.g., forwarding receipts or spending notes to Hermes via MCP) and mobile PWA capture.
* **Success Criteria:**
  1. Wallet balances match real-world cash, bank, and e-wallet balances via opening balances, first-class transfers (with optional transfer fees), and one-click Balance Reconciliation.
  2. Users can open **Insights** at month-end and immediately understand net cashflow, top spending categories, 6-month trends, and budget utilization — without transfers distorting totals.
  3. Users can receive and confirm photo receipts, bank transfer screenshots, due recurring bills, and MCP agent-submitted drafts in a single **Review Inbox**.
  4. Existing v1 SQLite databases (`catchup.db`) upgrade cleanly in-place on first v2 startup with zero data loss.

---

## 2. Scope (v2 vs. Deferred to v3)

### In Scope (v2)
* **First-class Transfers & Transfer Fees:** Single-row `transfer` transactions (`wallet_id` → `to_wallet_id`, optional `transfer_fee >= 0`). Atomic dual-wallet balance impact; transfer principal excluded from income/expense analytics while `transfer_fee` counts as an expense.
* **Wallet Opening Balance & Balance Reconciliation:** `initial_balance` on wallets + guided "Reconcile Balance" action that computes the gap against real balance and logs an auditable `is_adjustment` transaction (toggleable in Analytics).
* **Unified Review Inbox:** Evolves `photo_backlog` into `review_inbox` supporting three sources: `photo` (receipts & transfer screenshots), `mcp_agent` (text drafts & forwarded photos from personal agents), and `recurring` (due variable bills).
* **Upgraded Vision LLM Parser:** Detects both regular receipts (`expense`/`income`) and bank transfer / e-wallet top-up screenshots (`transfer`, `amount`, `transfer_fee`, and source/destination wallet hints).
* **Analytics Dashboard (Insights):** Monthly cashflow KPIs (Income, Expense, Net, Savings Rate), top expense categories with budget progress overlay, 6-month Income vs Expense bar chart, and wallet balance distribution using **Recharts**.
* **Budgets / Monthly Category Spending Limits:** Recurring monthly limits per category (set once, applies every month) plus an optional overall monthly spending cap, with 80% (warning) and 100% (over-budget) visual thresholds.
* **Recurring / Scheduled Transactions:** `daily`, `weekly`, `monthly`, and `yearly` rules for expenses, incomes, or transfers, with per-rule execution mode (`auto_log` or `queue_inbox`), driven by an in-process scheduler + startup/request catch-up.
* **MCP v2 (Scoped Read + Human-in-the-Loop Drafts):** Per-token scopes (`read_only` vs `read_and_draft`), expanded read tools (`get_budget_status`, `list_recurring_rules`, `list_review_inbox`, transfer-aware wallets/transactions/summary), plus `submit_transaction_draft` and `submit_receipt_photo_draft` (base64 image).
* **PWA & UX Polish:**
  * Installable PWA (`vite-plugin-pwa`) with cached app shell and Android **Web Share Target** to share receipt/transfer screenshots directly into CatchUp.
  * Light / Dark / System theme toggle with no flash on reload.
  * In-app stale-inbox banner + optional cooldown-protected webhook nudge (e.g., ntfy / Hermes).
  * Filtered UTF-8 CSV export (with BOM for Excel) on Transactions.
  * One-click SQLite online backup download (`.db`) in Settings.

### Out of Scope (Deferred to v3 / Future)
* Multi-currency support & FX exchange rates.
* Bank / e-wallet statement CSV or PDF bulk import.
* OAuth / social login.
* Full offline IndexedDB write queue / background sync.
* Native mobile app (iOS/Android).
* Multi-user SaaS hosting / Postgres or MySQL migration.

---

## 3. Functional Requirements

| ID | Feature / Area | Expected Behavior & Edge Cases |
| :--- | :--- | :--- |
| **FR-1** | **Versioned SQLite Migrations** | On startup, server runs pending numbered SQL migrations recorded in `schema_migrations` inside transactions. Upgrading a v1 `catchup.db` preserves all users, wallets, transactions, photos, and tokens. Existing wallets default to `initial_balance = 0`; existing `api_tokens` default to `scope = 'read_only'`; existing `photo_backlog` rows migrate to `review_inbox` with `source = 'photo'`. |
| **FR-2** | **First-class Transfers** | Users can create, view, edit, and delete `type = 'transfer'` transactions specifying source `wallet_id`, destination `to_wallet_id`, `amount > 0`, optional `transfer_fee >= 0` (defaults to `0`), `date`, and optional `note`. Validation rejects `to_wallet_id === wallet_id`, missing `to_wallet_id` on transfers, non-null `to_wallet_id` or `transfer_fee > 0` on non-transfers, and wallets not owned by the user. Source wallet balance decreases by `amount + transfer_fee`; destination wallet balance increases by `amount`. Deleting a wallet is blocked (HTTP 409 with count) if referenced in either `wallet_id` OR `to_wallet_id`. |
| **FR-3** | **Wallet Opening Balance & Reconciliation** | Wallets support `initial_balance` (numeric, can be 0, positive, or negative; editable in Wallets UI). Wallet computed balance equals `initial_balance + income - expense + incoming_transfers - outgoing_transfers - outgoing_transfer_fees`. A **Reconcile Balance** modal accepts the real-world balance, previews the discrepancy (`actual - current`), and on confirm creates an `is_adjustment = 1` expense or income transaction (category `Adjustment`, customizable note) so the computed balance immediately matches reality. If discrepancy is `0`, no transaction is created and a confirmation message is shown. |
| **FR-4** | **Unified Review Inbox** | Consolidates pending items from `photo`, `mcp_agent`, and `recurring` sources under `/inbox` (nav badge shows total pending count). Items show source badge, optional `<AuthImage>` preview (for photo-backed items), parse/draft status, and pre-filled confirmation form (supporting expense, income, and transfer). Confirming atomically creates the `Transaction` (inheriting `image_url` if present) and marks the inbox item `confirmed` with `confirmed_transaction_id`. Discarding marks `discarded` and deletes unused image files from disk. Existing `/api/photos/backlog/*` routes remain functional as backwards-compatible aliases. |
| **FR-5** | **Transfer-Aware Vision LLM Parsing** | Receipt/screenshot LLM prompt is extended to return `type` in `expense | income | transfer`, optional `transfer_fee`, and optional `source_wallet_hint` / `destination_wallet_hint` strings. When confirming in the Review Inbox, wallet hints are fuzzy-matched case-insensitively against the user's wallet labels to pre-select source/destination dropdowns. Low-confidence or failed parses preserve the image and prompt manual entry with Retry. |
| **FR-6** | **Analytics Dashboard (Insights)** | Dedicated `/insights` view with month picker (default current month) and optional wallet filter + toggle for "Include reconciliation adjustments" (defaults to included or toggleable clearly in UI). Displays: (a) Monthly KPI cards: Total Income, Total Expense (including `transfer_fee`), Net Cashflow, Savings Rate (when income > 0); (b) Top Expense Categories chart & table with percentage share and budget progress bar when a limit exists; (c) 6-month Income vs Expense grouped bar chart; (d) Wallet Balance distribution chart/list. Transfer principal is strictly excluded from income/expense totals and reported separately as transfer volume if non-zero. |
| **FR-7** | **Monthly Budgets** | Users configure monthly recurring limits per category (case-insensitive unique per user) plus an optional overall monthly spending cap (`category = null`) under Insights → Budgets tab. Progress bars compute current month's spending (expenses + transfer fees under `Transfer Fee` category, respecting adjustment toggle): green `< 80%`, amber `80%–99.9%`, rose `>= 100%` ("Over budget"). Budgets persist automatically across months without needing re-creation. |
| **FR-8** | **Recurring / Scheduled Transactions** | Users create, edit, pause/resume, and delete recurring rules (`expense`, `income`, or `transfer`) with cadence (`daily`, `weekly`, `monthly`, `yearly`), `next_run_date`, optional `end_date`, and `execution_mode` (`auto_log` or `queue_inbox`). Monthly dates on the 29th–31st clamp cleanly to the last day of shorter months (e.g., Feb 28/29) while preserving the anchor day for subsequent months. An in-process scheduler runs on startup, hourly, and lazily on authenticated requests (idempotent catch-up) so container restarts never drop or duplicate occurrences. `auto_log` inserts directly into `transactions` (`recurring_rule_id` linked); `queue_inbox` creates a `review_inbox` item (`source = 'recurring'`). |
| **FR-9** | **MCP v2 Server (`/mcp`)** | Tokens gain a `scope` (`read_only` or `read_and_draft`), selectable on creation in Settings. Existing v1 tools are updated to be transfer- and balance-accurate (`list_wallets`, `list_transactions`, `get_transaction`, `get_summary`). New read tools: `get_budget_status`, `list_recurring_rules`, `list_review_inbox`. New draft tools (rejected with clear JSON-RPC permission error if token is `read_only`): `submit_transaction_draft` (creates a pending `mcp_agent` inbox item for expense/income/transfer) and `submit_receipt_photo_draft` (accepts base64 image + MIME type up to 10 MB, writes to `UPLOADS_DIR`, creates a `photo` or `mcp_agent` inbox item, and enqueues LLM extraction). No MCP tool directly creates, modifies, or deletes finalized transactions or wallets. |
| **FR-10** | **PWA & Web Share Target** | App ships with a valid Web App Manifest, maskable app icons, and service worker caching the static app shell (`vite-plugin-pwa`). Manifest registers a `share_target` (`POST /share-target` or handled via SW fetch intercept → redirects to `/inbox` with shared image files uploaded into the Review Inbox) so mobile users can share receipt or bank-transfer screenshots directly from their gallery or banking app. |
| **FR-11** | **Backlog Nudges & Webhook** | When pending Review Inbox items exist (especially older than `BACKLOG_NUDGE_STALE_HOURS`, default `24`), the Transactions page shows a dismissible (per-session) stale-inbox banner showing count + age of oldest pending item + "Review now" CTA. If `BACKLOG_NUDGE_WEBHOOK_URL` is configured, the in-process scheduler POSTs a JSON summary `{ pending_count, oldest_created_at, app_url }` at most once per cooldown window (`BACKLOG_NUDGE_COOLDOWN_HOURS`, default `24`, persisted in `user_settings` so restarts do not spam). |
| **FR-12** | **Dark Mode, CSV Export & SQLite Backup** | **Theme:** Light / Dark / System toggle in Settings, stored in `localStorage` with an inline `<head>` script to prevent flash of wrong theme. **CSV Export:** `GET /api/transactions/export` accepts the exact same filter query params as `GET /api/transactions` and streams a UTF-8 CSV (with BOM, proper CSV escaping, and columns: `date,type,wallet,to_wallet,category,amount,transfer_fee,is_adjustment,note`). **DB Backup:** `GET /api/backup/db` (authenticated) uses `better-sqlite3`'s online `.backup()` API to create a consistent temporary snapshot and streams `catchup-backup-YYYY-MM-DD.db` as an attachment, removing the temp file immediately after response. |

---

## 4. Non-Functional Requirements
* **Upgrade Safety:** v1 → v2 migrations must be idempotent, atomic per migration file, and tested directly against a v1-schema fixture database.
* **Performance:** Analytics aggregation queries (`GET /api/analytics/*`) under 200ms on 10,000+ transactions using composite SQLite indexes. CSV export streams cleanly without loading excessive memory.
* **Security:**
  * MCP `read_only` tokens must be strictly blocked from `submit_transaction_draft` and `submit_receipt_photo_draft`.
  * `submit_receipt_photo_draft` enforces the same MIME allowlist and 10 MB size cap as multipart uploads.
  * Webhook nudge URLs are configured server-side via environment variables (no user-supplied SSRF surface in v2).
  * SQLite backup endpoint requires authenticated web JWT (not accessible via MCP tokens).
  * CSV export sanitizes formula-injection prefixes (`=`, `+`, `-`, `@`) on text fields (`note`, `category`, `wallet`) when needed.
* **Responsiveness & Accessibility:** Mobile (375px) bottom navigation stays at 5 slots (`History · Insights · (+) · Inbox · Wallets`) with `Recurring` and `Settings` icons in the top header; desktop (1280px+) top bar shows all 6 primary sections. Charts include accessible summaries/tooltips and high contrast in both light and dark themes.

---

## 5. Primary API Routes & MCP v2 Contract

### REST API Additions & Updates
* **Wallets:**
  * `POST /api/wallets` — accepts optional `initial_balance` (default `0`)
  * `PATCH /api/wallets/:id` — updates `label` and/or `initial_balance`
  * `POST /api/wallets/:id/reconcile` — `{ actual_balance, date?, note? }` → logs adjustment transaction if diff ≠ 0 and returns `{ wallet, adjustment_transaction }`
* **Transactions:**
  * `GET /api/transactions` — now supports `type=transfer` and `wallet_id` matching either source `wallet_id` or destination `to_wallet_id`; optional `include_adjustments`
  * `POST /api/transactions` & `PATCH /api/transactions/:id` — supports `type='transfer'`, `to_wallet_id`, `transfer_fee`
  * `GET /api/transactions/export` — filtered UTF-8 CSV download
* **Review Inbox (with backwards-compatible `/api/photos/backlog` aliases):**
  * `GET /api/inbox` — `?status=pending|confirmed|discarded|all&source=photo|mcp_agent|recurring`
  * `POST /api/inbox/:id/confirm` — confirms any inbox item (expense, income, or transfer) into `transactions`
  * `POST /api/inbox/:id/discard` — discards item & cleans up unused image file
  * `POST /api/inbox/:id/retry` — retries LLM extraction on photo-backed items
  * `POST /api/photos` — unchanged entry point, writes to `review_inbox` with `source='photo'`
* **Analytics & Budgets:**
  * `GET /api/analytics/overview?month=YYYY-MM&wallet_id=&include_adjustments=true` — KPIs, top categories with budget utilization, transfer volume, wallet balances
  * `GET /api/analytics/trend?months=6&wallet_id=&include_adjustments=true` — monthly income/expense/net series
  * `GET /api/budgets?month=YYYY-MM` — configured limits + current month spent/remaining/percentage
  * `PUT /api/budgets` — upsert monthly limit for a category (or `category: null` for overall monthly cap)
  * `DELETE /api/budgets/:id` — remove budget limit
* **Recurring Rules:**
  * `GET /api/recurring` — list rules (runs idempotent due-check first)
  * `POST /api/recurring` — create rule
  * `PATCH /api/recurring/:id` — edit or pause/resume rule
  * `DELETE /api/recurring/:id` — delete rule (keeps already-logged transactions)
  * `POST /api/recurring/:id/run-now` — manually trigger one occurrence immediately
* **Tokens & Backup:**
  * `POST /api/tokens` — accepts `{ label, scope: 'read_only' | 'read_and_draft' }`
  * `GET /api/backup/db` — streams online SQLite backup snapshot

### MCP v2 Tools (`POST /mcp`, Stateless Streamable HTTP)
| Tool | Required Scope | Purpose |
| :--- | :--- | :--- |
| `list_wallets` | `read_only` | Wallets with `initial_balance`, accurate `balance`, and `transaction_count` |
| `list_transactions` | `read_only` | Filtered list (transfer-aware `wallet_id`, `type`, `category`, dates, `search`, pagination) |
| `get_transaction` | `read_only` | Full single transaction details including transfer fields |
| `get_summary` | `read_only` | Income, expense (incl. transfer fees), net, transfer volume, category & wallet breakdowns, optional `include_adjustments` |
| `get_budget_status` | `read_only` | Month's category & overall spending vs configured limits and status (`ok` / `warning` / `over`) |
| `list_recurring_rules` | `read_only` | Active/paused recurring rules and upcoming `next_run_date` |
| `list_review_inbox` | `read_only` | Pending Review Inbox items (`photo`, `mcp_agent`, `recurring`) with age and parse status |
| `submit_transaction_draft` | `read_and_draft` | Submits an expense/income/transfer draft into Review Inbox for human confirmation |
| `submit_receipt_photo_draft` | `read_and_draft` | Submits a base64 receipt/transfer image into Review Inbox and enqueues LLM vision parsing |

---

## 6. Key Technical Trade-offs & Decisions
* **Decision 1 — Single-row `transfer` with `to_wallet_id` + `transfer_fee` on `transactions`.**
  Avoids dual-row sync bugs, keeps edits/deletes atomic in one SQL statement, allows interleaved history without `UNION`, and captures Indonesian/e-wallet top-up & bank fees accurately without forcing two separate entries.
* **Decision 2 — Auditable `is_adjustment` transactions for Balance Reconciliation.**
  Instead of silently overwriting `initial_balance`, logging a flagged adjustment preserves historical accuracy and lets the user see how much spending went untracked, while giving them a toggle to exclude adjustments from spending analytics.
* **Decision 3 — Unified `review_inbox` replacing `photo_backlog`.**
  Receipt photos, Hermes agent drafts, and due variable bills share the exact same lifecycle (`pending → confirmed | discarded`) and confirmation form. Consolidating them avoids duplicate UIs and gives the user one inbox badge to clear.
* **Decision 4 — Scoped MCP human-in-the-loop drafts (no direct MCP ledger writes).**
  Agents like Hermes can capture transactions and forwarded chat receipts anytime without risking hallucinated amounts silently corrupting wallet balances. Existing v1 tokens migrate as `read_only` so permissions never widen unexpectedly.
* **Decision 5 — In-process scheduler + lazy catch-up (no external cron/Redis container).**
  Preserves CatchUp's single-container Docker architecture. Running due checks on startup, hourly, and lazily before reading transactions/inbox/recurring guarantees due bills and webhook nudges fire reliably even if the container was paused.
* **Decision 6 — Recharts for Analytics + `vite-plugin-pwa` for PWA/Share Target.**
  Recharts provides accessible, responsive tooltips and smooth dark-mode styling with minimal maintenance compared to hand-rolled SVG charts. Keeping PWA focused on cached app shell + Web Share Target delivers 90% of mobile capture ergonomics without IndexedDB conflict-resolution complexity.
