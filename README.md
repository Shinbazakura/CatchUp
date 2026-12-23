# CatchUp v1

Receipt-first personal finance wallet with multi-wallet tracking, background LLM receipt parsing, a photo backlog queue, and a read-only MCP server for personal agents.

## Stack
- **Backend:** Node.js ESM, Express 5, SQLite (`better-sqlite3`), `bcryptjs`, `jsonwebtoken`, `multer`, `@modelcontextprotocol/sdk`
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, React Router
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
- Tip: set `LLM_MOCK=true` in `.env` to test receipt parsing locally without an API key, or configure `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` for any OpenAI-compatible vision model (OpenAI, OpenRouter, Ollama, etc.).

## Verification & Tests

```bash
pnpm test       # Backend integration & MCP tests
pnpm lint       # Client oxlint check
pnpm typecheck  # Client TypeScript check
pnpm build      # Production client build
```

## Docker (Single Container)

```bash
cp .env.example .env
# Edit .env and set JWT_SECRET + LLM_API_KEY
docker compose up -d --build
```

SQLite database and uploaded receipt images persist in the mounted `catchup_data` Docker volume (`/data`).

## Connecting an MCP Agent (e.g. Hermes)

1. Open **Settings → MCP Agent Access** in the CatchUp UI and generate a Personal Access Token.
2. Point your MCP client at `http://<host>:5000/mcp` (Streamable HTTP) with header:
   ```
   Authorization: Bearer <your-generated-token>
   ```
3. Exposed read-only tools: `list_wallets`, `list_transactions`, `get_transaction`, `get_summary`.
