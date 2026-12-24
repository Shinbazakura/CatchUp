# CatchUp v2

Receipt-first personal finance wallet with accurate multi-wallet balances, first-class transfers, balance reconciliation, monthly analytics & budgets, recurring schedules, a unified Review Inbox, installable PWA + Share Target, and a scoped MCP v2 server for personal agents.

## Stack
- **Backend:** Node.js ESM, Express 5, SQLite (`better-sqlite3` with versioned in-place v1 → v2 migrations), `bcryptjs`, `jsonwebtoken`, `multer`, `@modelcontextprotocol/sdk`
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4 (Light/Dark/System), React Router, Recharts, `vite-plugin-pwa`
- **Package Manager:** `pnpm` workspace (`client/` + `server/`)
- **Deployment:** Single Docker container serving Web UI + REST API + stateless Streamable HTTP `/mcp`

## Local Development

```bash
cp .env.example .env
pnpm install
pnpm dev
```

- Web UI: `http://localhost:5173`
- API & MCP server: `http://localhost:5000`
- Tip: set `LLM_MOCK=true` in `.env` to test receipt and transfer-screenshot parsing locally without an API key, or configure `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` for any OpenAI-compatible vision model (OpenAI, OpenRouter, Ollama, etc.).

## Verification & Tests

```bash
pnpm test       # Backend integration, v1->v2 migration, scheduler, backup & MCP v2 tests
pnpm lint       # Client oxlint check
pnpm typecheck  # Client TypeScript check
pnpm build      # Production client + PWA service worker build
```

## Docker (Single Container)

```bash
cp .env.example .env
# Edit .env and set JWT_SECRET + LLM_API_KEY
docker compose up -d --build
```

SQLite database and uploaded receipt images persist in the mounted `catchup_data` Docker volume (`/data`). Existing v1 `catchup.db` files migrate automatically on first boot.

## Connecting an MCP Agent (e.g. Hermes)

1. Open **Settings → MCP v2 Agent Access** in the CatchUp UI and generate a Personal Access Token (`Read-only` or `Read + Submit Drafts`).
2. Point your MCP client at `http://<host>:5000/mcp` (Streamable HTTP) with header:
   ```
   Authorization: Bearer <your-generated-token>
   ```
3. Exposed tools:
   - **Read (`read_only`):** `list_wallets`, `list_transactions`, `get_transaction`, `get_summary`, `get_budget_status`, `list_recurring_rules`, `list_review_inbox`
   - **Human-in-the-loop Drafts (`read_and_draft`):** `submit_transaction_draft`, `submit_receipt_photo_draft`
