# CatchUp v3

Receipt-first personal finance wallet with **SQLite, PostgreSQL, and MySQL/MariaDB** support, accurate multi-wallet balances, first-class transfers, balance reconciliation, monthly analytics & budgets, recurring schedules, a unified Review Inbox, multi-instance job locks, portable JSON/ZIP backup & restore, installable PWA + Share Target, and a scoped MCP server for personal agents.

## Stack
- **Backend:** Node.js ESM, Express 5, **Knex.js** (`better-sqlite3` | `pg` | `mysql2`), `bcryptjs`, `jsonwebtoken`, `multer`, `archiver`, `adm-zip`, `@modelcontextprotocol/sdk`
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4 (Light/Dark/System), React Router, Recharts, `vite-plugin-pwa`
- **Package Manager:** `pnpm` workspace (`client/` + `server/`)
- **Deployment:** Single Docker image with Compose profiles for **SQLite** (default), **PostgreSQL 16**, and **MySQL 8.4**

## Local Development

```bash
cp .env.example .env
pnpm install
pnpm dev
```

- Web UI: `http://localhost:5173`
- API & MCP server: `http://localhost:5000`
- Defaults to SQLite (`server/data/catchup.db`). To use PostgreSQL or MySQL locally, set `DB_CLIENT` + `DATABASE_URL` (or `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME`) in `.env`.

## Docker Deployment Profiles

```bash
cp .env.example .env
# Edit .env and set JWT_SECRET + LLM_API_KEY

# Default SQLite (single container)
docker compose up -d --build

# PostgreSQL 16 + CatchUp
docker compose --profile postgres up -d --build

# MySQL 8.4 + CatchUp
docker compose --profile mysql up -d --build
```

## Migrating SQLite → PostgreSQL or MySQL

Transfer an existing v2/v3 SQLite database (including users, password hashes, and Hermes MCP token hashes) with one command:

```bash
# Preview row counts first
pnpm db:migrate-data -- --from ./server/data/catchup.db --to postgres://catchup:secret@localhost:5432/catchup --dry-run

# Run verified full-instance migration
pnpm db:migrate-data -- --from ./server/data/catchup.db --to postgres://catchup:secret@localhost:5432/catchup
```

## Portable Backup & Restore
Open **Settings → Portable Backup & Restore** to export your data as **JSON only** or a **ZIP bundle with receipt photos**, and restore into any SQLite, PostgreSQL, or MySQL CatchUp instance with a dry-run preview and choice of **Replace** or **Merge by ID**.

## Verification & Tests

```bash
pnpm test       # Backend integration, v1/v2->v3 migrations, locks, backup/restore & MCP tests
pnpm lint       # Client oxlint check
pnpm typecheck  # Client TypeScript check
pnpm build      # Production client + PWA service worker build
```

To also run the integration tests against a live PostgreSQL or MySQL/MariaDB server:
```bash
TEST_POSTGRES_URL=postgres://user:pass@localhost:5432/catchup_test pnpm test
TEST_MYSQL_URL=mysql://user:pass@localhost:3306/catchup_test pnpm test
```
