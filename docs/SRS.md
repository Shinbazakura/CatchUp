# Software Requirements Specification (SRS) — CatchUp (Finance Wallet App)

**Status:** Draft / MVP | **Target Stack:** Docker container, Web UI, LLM-based image parsing, MCP server

---

## 1. Overview & Goal
* **Problem Statement:** The user holds money across a physical wallet, a bank, and e-wallets. They "pay and forget" — money moves between these locations but is rarely logged, so at month-end they cannot remember where the money went or the total balance. Physical receipts from offline payments exist but are never entered into any app.
* **Target User:** A user who rarely touches their phone while spending money, so transactions happen offline and go untracked. They want to catch up by photographing receipts, and optionally query their finances through a personal agent (e.g., Hermes) via MCP.
* **Success Criteria:** A user can photograph a receipt, have the app auto-fill amount, category, and note via LLM, confirm or edit it, and see it in their transaction list. They can also backlog photos for later confirmation without blocking.

## 2. Scope (MVP vs. Out of Scope)
* **In Scope (v1):**
  * Photo-based transaction logging: upload a receipt image → LLM extracts amount, category, type (expense/income) → user confirms/edits → saved to a wallet.
  * Multiple free-label wallets: user creates as many labeled accounts as they want (physical, bank, e-wallet, etc.). Wallet is a user-defined label, not a fixed taxonomy.
  * Transaction list view (newest first): browse logged transactions; filter by wallet, category, and date range.
  * Photo backlog: unconfirmed photos queue for later review; user confirms at convenience.
  * Manual expense/income entry (no photo required) — fallback for transactions without a physical receipt.
  * MCP server endpoint exposing read access to transactions and wallets for external agents.

* **Out of Scope (v2 / Future):**
  * **Transfers as a first-class type** — Moving value between two wallets (bank→cash, bank→e-wallet) as a zero-impact record with two wallet links and an atomic dual-balance update.
    *Reason for deferral:* Requires a two-wallet atomic transaction (risk of balance desync if one leg fails) and changes the data model from 1 wallet FK to 2. In v1, users log these as manual expense/income against the source wallet. Revisit in v2 when the "I moved money and the app counts it wrong" complaint becomes the top user story.
  * Recurring / scheduled transactions.
  * Multi-currency support.
  * Analytics dashboard (monthly summary, top-5 expense categories, charts).
  * OAuth / social login.
  * Dark mode.
  * Native mobile app (v1 is web, responsive).

## 3. Functional Requirements
| ID | Feature / User Story | Expected Behavior & Edge Cases |
| :--- | :--- | :--- |
| **FR-1** | **Authentication** | Users sign up/log in via username + password. Invalid credentials show a clear inline error; unauthenticated users redirect to `/login`. |
| **FR-2** | **Wallet Management** | Users can create, rename, and delete wallets (free-label). At least one wallet must exist before a transaction can be logged. Deleting a wallet that has transactions blocks deletion with an inline warning showing transaction count. Empty wallet list shows a "Create your first wallet" prompt. |
| **FR-3** | **Photo Logging (LLM Autofill)** | User uploads a receipt image. LLM extracts: amount, type (expense/income), category, note, date. Result auto-fills a form; user confirms or edits before saving. If LLM fails or returns low confidence, fields show as blank with a hint to fill manually. Unconfirmed photos enter a backlog queue; user can confirm them later from the backlog view. |
| **FR-4** | **Manual Transaction Entry** | User can create a transaction without a photo: amount, type, category, wallet, note (optional), date (defaults to today). Required fields: amount, type, wallet. Empty / zero-amount entries are rejected with an inline error. |
| **FR-5** | **Transaction List** | Browse transactions newest-first. Filter by wallet, category, date range, and type. No-match filters show a "No transactions found" state. Each row is tappable to view/edit/delete. |
| **FR-6** | **Validation & Errors** | Client and server validate required fields on all write operations. LLM API failures show a non-blocking toast with a retry option; the photo is preserved in backlog so no data is lost. Network/API failures on other endpoints show a similar toast. |
| **FR-7** | **MCP Server** | Exposes a read-only MCP endpoint allowing an external agent to query wallets and transactions for the authenticated user. Write operations are not exposed in v1. Unauthorized / malformed MCP requests return a clear error. |

## 4. Non-Functional Requirements
* **Performance:** Initial page load under 2s; transaction list API responses under 300ms. LLM autofill may take longer (user confirmed backlog is acceptable; no hard deadline for the LLM step, but the UI should show a spinner and allow cancel).
* **Responsiveness:** Fully usable on mobile (375px) and desktop (1280px+) viewports. Photo upload must work on mobile cameras.
* **Security:** Passwords hashed; protected API routes verify session/token; all inputs sanitized against injection. LLM API keys stored server-side, never exposed to the client. MCP endpoint requires valid session authentication.
* **Accessibility:** Semantic HTML, keyboard-navigable forms, sufficient color contrast on all data tables and filters.

## 5. Data Model & Key Endpoints
* **Core Entities:**
  * `User`: `id`, `username`, `password_hash`, `created_at`
  * `Wallet`: `id`, `user_id` (FK), `label`, `created_at`
  * `Transaction`: `id`, `user_id` (FK), `wallet_id` (FK), `type` (enum: expense / income), `amount` (decimal), `category`, `note` (text, nullable), `image_url` (nullable, for photo-backed entries), `date`, `created_at`, `updated_at`
  * `PhotoBacklog`: `id`, `user_id` (FK), `image_url`, `llm_result` (JSON, nullable), `status` (enum: pending / confirmed / discarded), `confirmed_transaction_id` (FK to Transaction, nullable), `created_at`
* **Primary API Routes:**
  * `POST /api/auth/register` — Create account
  * `POST /api/auth/login` — Authenticate user and issue session
  * `GET /api/wallets` — List wallets for current user
  * `POST /api/wallets` — Create a new wallet
  * `PATCH /api/wallets/:id` — Rename wallet
  * `DELETE /api/wallets/:id` — Delete wallet (blocked if transactions exist)
  * `POST /api/transactions` — Create a transaction (manual or confirmed from backlog)
  * `GET /api/transactions` — Fetch paginated/filtered list (filter: wallet_id, category, date_from, date_to, type)
  * `PATCH /api/transactions/:id` — Update transaction
  * `DELETE /api/transactions/:id` — Delete transaction
  * `POST /api/photos` — Upload receipt image; triggers LLM extraction; creates a PhotoBacklog entry
  * `GET /api/photos/backlog` — List unconfirmed / pending photos
  * `POST /api/photos/backlog/:id/confirm` — Confirm a backlog photo into a Transaction
  * `MCP /mcp` — Read-only agent access to wallets and transactions (session-authenticated)

## 6. Key Technical Trade-offs & Decisions
* **Decision 1 — Transaction types: expense + income only (no first-class transfer type).**
  Chose two types to keep the data model simple (one wallet FK per transaction) and ship v1 fast. In v1, money movements between wallets (bank withdrawal, e-wallet top-up) are logged as manual expense or income against the source wallet — balance semantics are intentionally fuzzy. This is a known, accepted compromise: the "money moved and got counted wrong" issue is deferred to v2's first-class transfer feature (see Out of Scope).

* **Decision 2 — Photo backlog pattern instead of real-time LLM confirmation.**
  Chose a backlog queue because the user confirmed LLM latency is acceptable if it's async. The photo is preserved server-side; the LLM result (or null on failure) is attached to the backlog entry; the user confirms at their convenience. Trading off: user must remember to revisit the backlog (a UX nudge could be added in v2). Gains: no dropped data on LLM failure, no hard timeout on the upload step.

* **Decision 3 — Docker container with web UI + MCP server in one deployment.**
  Chose a single Docker container to simplify deployment and keep the app self-contained for the user's personal-agent use case. Trading off: the container must manage its own database (embedded or a sidecar DB volume). The MCP server runs inside the same process or a thin sidecar, sharing the same auth context.

* **Decision 4 — LLM provider: [TBD — your choice].**
  Recommend a cost-effective vision-capable model that accepts image + structured-output (JSON schema for amount, category, type, note). The choice affects latency and cost per receipt; document the specific model and the structured-prompt format in the implementation notes once decided.

* **Decision 5 — Database: SQLite, single-container in-process worker.**
  Chose SQLite because v1 is a single-user, single-container personal app; it gives one-file portability and zero-ops deployment, matching the self-contained Docker goal (Decision 3). The LLM worker runs **in-process** (same Node process as the Express server), so there is only one writer at a time and SQLite's single-writer lock is safe.
  *Accepted risk:* SQLite's single-writer lock. If a future version adds multi-user SaaS or a decoupled background worker container, migrate to MySQL — the ORM layer means the schema (ERD) is unchanged, only the driver.
  *Revisit trigger:* "database is locked" errors, or adding multi-user.

* **Decision 6 — Photos stored on disk, not in the database.**
  Receipt images are written to a filesystem path (a volume mounted in the container); the `image_url` field on `Transaction` and `PhotoBacklog` holds the relative path, not the blob. Keeps the SQLite file small, allows cheap backup (copy the volume), and avoids base64-encoding overhead on every read.
