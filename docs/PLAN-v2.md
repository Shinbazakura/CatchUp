# Implementation Plan — CatchUp v2

This plan breaks [SRS-v2.md](file:///D:/Project/CatchUp/docs/SRS-v2.md) and [ERD-v2.md](file:///D:/Project/CatchUp/docs/ERD-v2.md) into **4 vertical-slice phases**. Each phase is independently testable, leaves the app deployable, and maintains zero-loss upgrades from CatchUp v1 (`catchup.db`).

---

## Phase 1 — Versioned Migrations, First-Class Transfers & Balance Accuracy
**Goal:** Eliminate v1's "fuzzy balances" problem so every wallet reflects real-world cash, bank, and e-wallet balances.

### Backend Tasks
1. **Migration Runner (`server/config/migrations.js` + `server/config/db.js`):**
   - Create `schema_migrations` table and ordered migration runner invoked automatically by `initDB()`.
   - Implement Migration `001_v2_wallets_and_transfers` (add `wallets.initial_balance`; rebuild `transactions` with `transfer` type, `to_wallet_id`, `transfer_fee`, `is_adjustment`, `recurring_rule_id`, and indexes; verify `PRAGMA foreign_key_check`).
   - Keep `initDB()` safe for both fresh installs and existing v1 databases.
2. **Wallet Model & API (`server/models/walletModel.js`, `server/controllers/walletController.js`, `server/routes/walletRoutes.js`):**
   - Update wallet balance SQL query to compute `initial_balance + income - expense + incoming_transfers - outgoing_transfers - outgoing_transfer_fees` and count transactions referencing either `wallet_id` or `to_wallet_id`.
   - Support `initial_balance` in `POST /api/wallets` and `PATCH /api/wallets/:id`.
   - Add `POST /api/wallets/:id/reconcile` creating an `is_adjustment = 1` expense or income transaction for `actual_balance - current_balance`.
3. **Transfer Validation & Model (`server/models/transactionModel.js`, `server/controllers/transactionController.js`):**
   - Extend `validateTransactionPayload` for `type = 'transfer'`, `to_wallet_id` (required, owned by user, `!= wallet_id`), and `transfer_fee >= 0`.
   - Update `listByUser` so `wallet_id` filter matches `(t.wallet_id = ? OR t.to_wallet_id = ?)` and joins `to_wallet_label`.
   - Update `getSummaryByUser` to exclude transfer principal from income/expense, include `transfer_fee` under expense (`Transfer Fee`), return `transfer_volume`, and support `include_adjustments`.
4. **Transfer-Aware Vision LLM (`server/services/llmService.js`):**
   - Upgrade system prompt & normalizer to support `type: 'transfer'`, `transfer_fee`, `source_wallet_hint`, and `destination_wallet_hint` (plus mock fixture filename `mock-transfer` for tests).

### Frontend Tasks
1. **Types & API Client (`client/src/types/index.ts`, `client/src/api/client.ts`):**
   - Add `transfer` type, `to_wallet_id`, `to_wallet_label`, `transfer_fee`, `is_adjustment`, `initial_balance`, and `api.reconcileWallet()`.
2. **Wallets UI (`client/src/pages/WalletsPage.tsx`):**
   - Add optional opening balance input on wallet creation and inline edit.
   - Add **Reconcile Balance** modal showing current computed balance, actual balance input, live difference preview, and confirm action.
3. **Transaction Modal & History (`client/src/components/TransactionModal.tsx`, `client/src/pages/TransactionsPage.tsx`):**
   - Add 3-way type toggle (`Expense | Income | Transfer`).
   - When `Transfer` is selected, show Source Wallet, Destination Wallet, Amount, and optional Transfer Fee.
   - Render transfer rows clearly (`BCA → GoPay`, neutral slate/indigo styling + subtle fee badge) and adjustment badges on reconciliation entries; add `Transfer` to the type filter.

### Phase 1 Verification
- Automated migration test loading an authentic v1 SQLite database fixture and asserting zero data loss + valid foreign keys after `initDB()`.
- Integration tests covering transfer creation/edit/delete, dual-wallet balance math with `transfer_fee`, blocked delete on destination wallet, and Reconcile Balance adjustment logging.

---

## Phase 2 — Unified Review Inbox & MCP v2 (Scoped Drafts + Photo Forwarding)
**Goal:** Unify photo receipts, Hermes agent drafts, and future recurring bills into one Review Inbox, and unlock human-in-the-loop MCP capture.

### Backend Tasks
1. **Migrations `002_v2_review_inbox` & `004_v2_token_scopes_and_settings`:**
   - Migrate `photo_backlog` → `review_inbox` (`source: photo | mcp_agent | recurring`, nullable `image_url`, `draft_payload`, `source_metadata`, `recurring_rule_id`).
   - Add `scope` (`read_only | read_and_draft`, default `read_only`) to `api_tokens`; create `user_settings`.
2. **Review Inbox Model, Worker & Routes (`server/models/reviewInboxModel.js`, `server/controllers/inboxController.js`, `server/routes/inboxRoutes.js`):**
   - Replace `photoBacklogModel` with `reviewInboxModel`; keep `/api/photos/backlog/*` routes mapped cleanly to the new controller for backwards compatibility alongside `/api/inbox/*`.
   - Update `confirm` handler to support expense, income, and transfer payloads atomically.
   - Update `backlogWorker.js` and `fileService.js` to operate on `review_inbox` and handle nullable `image_url`.
3. **Scoped API Tokens (`server/models/apiTokenModel.js`, `server/controllers/tokenController.js`, `server/middleware/mcpAuth.js`):**
   - Persist and expose `scope` on tokens; attach `req.apiTokenScope` in `requireMcpAuth`.
4. **MCP v2 Server (`server/services/mcpService.js`):**
   - Update existing read tools (`list_wallets`, `list_transactions`, `get_transaction`, `get_summary`) with v2 fields & transfer math.
   - Add `list_review_inbox` (`read_only`).
   - Add `submit_transaction_draft` (`read_and_draft`): validates payload and inserts a pending `mcp_agent` row into `review_inbox`.
   - Add `submit_receipt_photo_draft` (`read_and_draft`): validates base64 image + MIME type + 10 MB limit, saves to `UPLOADS_DIR`, inserts pending `mcp_agent` row with `image_url`, and enqueues `backlogWorker` LLM parsing.

### Frontend Tasks
1. **Review Inbox Page & Modal (`client/src/pages/InboxPage.tsx`, `client/src/components/InboxReviewModal.tsx`):**
   - Rename Backlog route/nav to **Inbox** (`/inbox`, keeping `/backlog` redirecting to `/inbox`).
   - Add source filter pills (`All`, `Photos`, `Agent Drafts`, `Recurring`) and clear source badges on each card.
   - Support photo-less text drafts cleanly in the review modal (single-column layout when `image_url` is null; split preview + form when photo exists) and pre-fill transfer fields + wallet-hint matching.
2. **Settings MCP Scope UI (`client/src/pages/SettingsPage.tsx`):**
   - Add scope selector (`Read-only` vs `Read & Submit Drafts`) when generating tokens; show scope badge on each active token; update MCP tools documentation snippet.
3. **Stale Inbox Banner (`client/src/pages/TransactionsPage.tsx`):**
   - Display dismissible stale-inbox nudge banner when pending items exceed threshold (`pendingCount > 0` and oldest age >= stale hours).

### Phase 2 Verification
- Integration tests for unified Inbox CRUD + backwards-compatible `/api/photos/backlog` endpoints.
- MCP tests verifying: `read_only` tokens cannot call draft tools; `read_and_draft` tokens successfully submit text drafts and base64 receipt images (triggering mocked LLM extraction) without altering wallet balances until confirmed in UI/API.

---

## Phase 3 — Analytics Dashboard (Insights) & Monthly Budgets
**Goal:** Give the user complete month-end visibility into cashflow, category trends, and monthly spending limits.

### Backend Tasks
1. **Migration `003_v2_budgets_and_recurring` (Budgets portion):**
   - Create `budgets` table with unique index on `(user_id, LOWER(COALESCE(category, '__OVERALL__')))`.
2. **Budget & Analytics Models/Controllers (`server/models/budgetModel.js`, `server/controllers/budgetController.js`, `server/controllers/analyticsController.js`, `server/routes/analyticsRoutes.js`, `server/routes/budgetRoutes.js`):**
   - `GET /api/analytics/overview?month=YYYY-MM&wallet_id=&include_adjustments=true`
   - `GET /api/analytics/trend?months=6&wallet_id=&include_adjustments=true`
   - `GET /api/budgets?month=YYYY-MM`, `PUT /api/budgets`, `DELETE /api/budgets/:id`
3. **MCP `get_budget_status` Tool (`server/services/mcpService.js`):**
   - Expose current or specified month's category + overall budget utilization and status (`ok` / `warning` / `over`).

### Frontend Tasks
1. **Install Recharts:** `pnpm --filter catchup-client add recharts`.
2. **Insights Page (`client/src/pages/InsightsPage.tsx`):**
   - Two clean sub-tabs: **Analytics** and **Budgets** (reachable via `/insights`).
   - Month selector (`< Dec 2026 >`), wallet filter dropdown, and "Include adjustments" toggle.
   - **Analytics Tab:**
     - 4 KPI cards: Total Income, Total Expense, Net Cashflow, Savings Rate (plus subtle Transfer Volume note if > 0).
     - 6-Month Income vs Expense grouped bar chart (Recharts `ResponsiveContainer` + `BarChart`).
     - Top Expense Categories horizontal bar / donut breakdown with percentage share and budget status indicator.
     - Wallet Balance Distribution summary.
   - **Budgets Tab:**
     - Overall monthly spending cap card with progress bar + inline edit/remove.
     - Per-category monthly limits list with green (`<80%`), amber (`80–99%`), and rose (`>=100%`) progress bars + "Add Budget" form.
3. **Navigation Upgrade (`client/src/components/Layout.tsx`):**
   - Mobile bottom nav: `History · Insights · (+) · Inbox · Wallets`, with `Recurring` and `Settings` icon buttons in the top header.
   - Desktop top nav: `Transactions · Insights · Inbox · Wallets · Recurring · Settings`.

### Phase 3 Verification
- Backend tests verifying analytics exclude transfer principal, include `transfer_fee` under `Transfer Fee`, respect `include_adjustments=false`, compute 6-month trend accurately, and enforce budget uniqueness + threshold math.
- MCP test for `get_budget_status`.

---

## Phase 4 — Recurring Rules, PWA, Dark Mode, Nudges & Backup/Export
**Goal:** Automate repetitive entries, enable instant mobile sharing/installation, add dark mode, and provide safe data portability.

### Backend Tasks
1. **Recurring Rules & Scheduler (`server/models/recurringRuleModel.js`, `server/services/schedulerService.js`, `server/controllers/recurringController.js`, `server/routes/recurringRoutes.js`):**
   - Implement `daily`, `weekly`, `monthly` (anchor-day clamping for 29/30/31), and `yearly` date advancement helpers.
   - Implement idempotent `processDueRecurringRules(userId?)` handling both `auto_log` (atomic transaction insert + advance `next_run_date`) and `queue_inbox` (insert `review_inbox` item with `source = 'recurring'` + advance `next_run_date`), respecting `end_date` and `is_active`.
   - Start hourly `setInterval` scheduler in `server/index.js` + run catch-up on startup and lazily before `/api/transactions`, `/api/inbox`, `/api/recurring`, and `/mcp` reads.
   - Add MCP `list_recurring_rules` tool (`read_only`).
2. **Webhook Backlog Nudge (`server/services/nudgeService.js`):**
   - Check stale pending `review_inbox` items against `BACKLOG_NUDGE_STALE_HOURS` (default `24`) and `user_settings.last_nudge_sent_at` cooldown (`BACKLOG_NUDGE_COOLDOWN_HOURS`, default `24`).
   - POST JSON payload to `BACKLOG_NUDGE_WEBHOOK_URL` if configured; record `last_nudge_sent_at` on success.
3. **CSV Export & Online SQLite Backup (`server/controllers/transactionController.js`, `server/controllers/backupController.js`):**
   - `GET /api/transactions/export`: filtered UTF-8 CSV with BOM and CSV formula-injection escaping.
   - `GET /api/backup/db`: authenticated (web JWT only) online backup using `db.backup(tmpFile)` → stream download → unlink temp file in `finally`.
4. **Docker & Env Template Updates (`.env.example`, `docker-compose.yml`, `README.md`):**
   - Document `BACKLOG_NUDGE_WEBHOOK_URL`, `BACKLOG_NUDGE_STALE_HOURS`, `BACKLOG_NUDGE_COOLDOWN_HOURS`, and `APP_PUBLIC_URL`.

### Frontend Tasks
1. **Recurring Management Page (`client/src/pages/RecurringPage.tsx`):**
   - List active & paused rules with cadence pill, next run date, mode badge (`Auto-log` vs `Queue in Inbox`), pause/resume toggle, "Run now" action, edit, and delete.
2. **Dark Mode (`client/index.html`, `client/src/index.css`, `client/src/context/ThemeContext.tsx`, `client/src/pages/SettingsPage.tsx`):**
   - Configure Tailwind v4 class-based dark variant (`@custom-variant dark (&:where(.dark, .dark *));`).
   - Add inline no-flash theme bootstrap script in `index.html` and Light / Dark / System selector in Settings.
   - Apply dark theme classes across all layouts, cards, tables, modals, and Recharts tooltips/axes.
3. **Installable PWA & Web Share Target (`client/vite.config.ts`, `client/public/`, `client/src/pages/ShareTargetPage.tsx`):**
   - Install `vite-plugin-pwa`; add manifest (name, theme color, 192px/512px maskable icons) and `share_target` for `image/*`.
   - Handle shared images in service worker / `/share-target` route by uploading straight to `POST /api/photos` and redirecting to `/inbox`.
4. **CSV Export & DB Backup UI (`client/src/pages/TransactionsPage.tsx`, `client/src/pages/SettingsPage.tsx`):**
   - Add **Export CSV** button next to Filters on Transactions (passes active filters, downloads `.csv` via authenticated fetch).
   - Add **Data & Backup** card in Settings with **Download Database Backup (`.db`)** button.

### Phase 4 Verification
- Unit & integration tests for monthly anchor-day clamping (Jan 31 → Feb 28 → Mar 31), idempotent recurring catch-up (`auto_log` and `queue_inbox`), webhook cooldown logic (mocked `fetch`), CSV export headers/escaping, and SQLite online backup download integrity.
- Full verification command: `pnpm test && pnpm lint && pnpm typecheck && pnpm build`, plus Docker image build check.

---

## Dependency & Risk Checklist
* **New packages:**
  - `client`: `recharts`, `vite-plugin-pwa`
  - `server`: none required (uses built-in `fetch`, `better-sqlite3` `.backup()`, and existing `@modelcontextprotocol/sdk`).
* **Primary Risks & Mitigations:**
  - *SQLite table rebuild during v1 → v2 migration:* Always wrap in a transaction, disable/re-enable `foreign_keys`, run `PRAGMA foreign_key_check`, and test directly on a seeded v1 DB snapshot.
  - *Duplicate recurring executions on concurrent requests:* Guard `processDueRecurringRules` with a lightweight in-process mutex + SQLite transaction checking `next_run_date <= today` before inserting.
  - *Web Share Target auth state:* If user is logged out when sharing an image on Android, redirect to `/login` with a clear message rather than dropping silently.
