import Database from 'better-sqlite3'
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createKnexInstance, nowIso } from '../config/db.js'
import { parseSqlitePath } from '../config/env.js'
import { runMigrations } from '../config/migrations.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const TABLES_IN_FK_ORDER = [
  'users',
  'user_settings',
  'wallets',
  'recurring_rules',
  'transactions',
  'review_inbox',
  'budgets',
  'api_tokens',
]

function sqliteTableExists(db, name) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name)
  return Boolean(row)
}

function readSourceSqlite(sourcePath) {
  const resolved = path.resolve(parseSqlitePath(sourcePath, sourcePath))
  if (!fs.existsSync(resolved)) {
    throw new Error(`Source SQLite database not found: ${resolved}`)
  }

  const db = new Database(resolved, { readonly: true })
  const now = nowIso()

  try {
    const users = sqliteTableExists(db, 'users')
      ? db
          .prepare('SELECT * FROM users')
          .all()
          .map((u) => ({
            id: u.id,
            username: u.username,
            username_lower: (u.username_lower || u.username).toLowerCase(),
            password_hash: u.password_hash,
            created_at: u.created_at || now,
          }))
      : []

    const user_settings = sqliteTableExists(db, 'user_settings')
      ? db
          .prepare('SELECT * FROM user_settings')
          .all()
          .map((s) => ({
            user_id: s.user_id,
            last_nudge_sent_at: s.last_nudge_sent_at ?? null,
            updated_at: s.updated_at || now,
          }))
      : []

    const wallets = sqliteTableExists(db, 'wallets')
      ? db
          .prepare('SELECT * FROM wallets')
          .all()
          .map((w) => ({
            id: w.id,
            user_id: w.user_id,
            label: w.label,
            initial_balance: Number(w.initial_balance || 0),
            created_at: w.created_at || now,
          }))
      : []

    const recurring_rules = sqliteTableExists(db, 'recurring_rules')
      ? db
          .prepare('SELECT * FROM recurring_rules')
          .all()
          .map((r) => ({
            id: r.id,
            user_id: r.user_id,
            wallet_id: r.wallet_id,
            to_wallet_id: r.to_wallet_id ?? null,
            type: r.type,
            amount: Number(r.amount || 0),
            transfer_fee: Number(r.transfer_fee || 0),
            category: r.category,
            note: r.note ?? null,
            cadence: r.cadence,
            anchor_day: Number(r.anchor_day || 1),
            next_run_date: r.next_run_date,
            end_date: r.end_date ?? null,
            execution_mode: r.execution_mode || 'queue_inbox',
            is_active: Boolean(r.is_active),
            last_run_at: r.last_run_at ?? null,
            created_at: r.created_at || now,
            updated_at: r.updated_at || now,
          }))
      : []

    const transactions = sqliteTableExists(db, 'transactions')
      ? db
          .prepare('SELECT * FROM transactions')
          .all()
          .map((t) => ({
            id: t.id,
            user_id: t.user_id,
            wallet_id: t.wallet_id,
            to_wallet_id: t.to_wallet_id ?? null,
            type: t.type,
            amount: Number(t.amount || 0),
            transfer_fee: Number(t.transfer_fee || 0),
            category: t.category,
            note: t.note ?? null,
            image_url: t.image_url ?? null,
            date: t.date,
            is_adjustment: Boolean(t.is_adjustment),
            recurring_rule_id: t.recurring_rule_id ?? null,
            created_at: t.created_at || now,
            updated_at: t.updated_at || now,
          }))
      : []

    let review_inbox = []
    if (sqliteTableExists(db, 'review_inbox')) {
      review_inbox = db
        .prepare('SELECT * FROM review_inbox')
        .all()
        .map((i) => ({
          id: i.id,
          user_id: i.user_id,
          source: i.source || 'photo',
          image_url: i.image_url ?? null,
          llm_result: i.llm_result ?? null,
          draft_payload: i.draft_payload ?? null,
          source_metadata: i.source_metadata ?? null,
          recurring_rule_id: i.recurring_rule_id ?? null,
          status: i.status || 'pending',
          confirmed_transaction_id: i.confirmed_transaction_id ?? null,
          processing_locked_at: null,
          locked_by: null,
          created_at: i.created_at || now,
        }))
    } else if (sqliteTableExists(db, 'photo_backlog')) {
      review_inbox = db
        .prepare('SELECT * FROM photo_backlog')
        .all()
        .map((i) => ({
          id: i.id,
          user_id: i.user_id,
          source: 'photo',
          image_url: i.image_url ?? null,
          llm_result: i.llm_result ?? null,
          draft_payload: null,
          source_metadata: null,
          recurring_rule_id: null,
          status: i.status || 'pending',
          confirmed_transaction_id: i.confirmed_transaction_id ?? null,
          processing_locked_at: null,
          locked_by: null,
          created_at: i.created_at || now,
        }))
    }

    const budgets = sqliteTableExists(db, 'budgets')
      ? db
          .prepare('SELECT * FROM budgets')
          .all()
          .map((b) => ({
            id: b.id,
            user_id: b.user_id,
            category: b.category ?? null,
            category_key:
              b.category_key || (b.category ? String(b.category).trim().toLowerCase() : '__overall__'),
            monthly_limit: Number(b.monthly_limit || 0),
            created_at: b.created_at || now,
            updated_at: b.updated_at || now,
          }))
      : []

    const api_tokens = sqliteTableExists(db, 'api_tokens')
      ? db
          .prepare('SELECT * FROM api_tokens')
          .all()
          .map((t) => ({
            id: t.id,
            user_id: t.user_id,
            label: t.label,
            token_hash: t.token_hash,
            token_prefix: t.token_prefix,
            scope: t.scope || 'read_only',
            created_at: t.created_at || now,
            last_used_at: t.last_used_at ?? null,
          }))
      : []

    return {
      users,
      user_settings,
      wallets,
      recurring_rules,
      transactions,
      review_inbox,
      budgets,
      api_tokens,
    }
  } finally {
    db.close()
  }
}

export async function migrateData({ from, to, toClient, dryRun = false, force = false } = {}) {
  if (!from) throw new Error('Source SQLite path/URL (--from or SOURCE_DB_PATH) is required')
  if (!to) throw new Error('Target database URL (--to or DATABASE_URL) is required')

  const sourceData = readSourceSqlite(from)
  const sourceCounts = Object.fromEntries(
    TABLES_IN_FK_ORDER.map((t) => [t, sourceData[t].length]),
  )

  if (dryRun) {
    return { dryRun: true, sourceCounts, targetCounts: null }
  }

  const { knex: target, dbCfg } = createKnexInstance({
    client: toClient || '',
    databaseUrl: to,
  })

  try {
    await runMigrations(target)

    // Ensure target is empty unless --force is passed
    const existingUsersRow = await target('users').count({ cnt: '*' }).first()
    const existingUsers = Number(existingUsersRow?.cnt || 0)
    if (existingUsers > 0 && !force) {
      throw new Error(
        `Target ${dbCfg.dbClient} database already contains ${existingUsers} user(s). Pass --force to clear and overwrite target tables.`,
      )
    }

    await target.transaction(async (trx) => {
      if (force) {
        for (const table of [...TABLES_IN_FK_ORDER].reverse()) {
          await trx(table).del()
        }
      }

      for (const table of TABLES_IN_FK_ORDER) {
        const rows = sourceData[table]
        if (rows.length === 0) continue
        // Batch inserts in chunks of 200 to stay safely within bind parameter limits on all 3 DBs
        for (let i = 0; i < rows.length; i += 200) {
          await trx(table).insert(rows.slice(i, i + 200))
        }
      }
    })

    // Row-count verification
    const targetCounts = {}
    for (const table of TABLES_IN_FK_ORDER) {
      const row = await target(table).count({ cnt: '*' }).first()
      targetCounts[table] = Number(row?.cnt || 0)
      if (targetCounts[table] !== sourceCounts[table]) {
        throw new Error(
          `Row count mismatch for "${table}": source=${sourceCounts[table]} target=${targetCounts[table]}`,
        )
      }
    }

    return { dryRun: false, targetClient: dbCfg.dbClient, sourceCounts, targetCounts }
  } finally {
    await target.destroy()
  }
}

function parseCliArgs(argv) {
  const args = { dryRun: false, force: false }
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--from' && argv[i + 1]) {
      args.from = argv[++i]
    } else if (token.startsWith('--from=')) {
      args.from = token.slice('--from='.length)
    } else if (token === '--to' && argv[i + 1]) {
      args.to = argv[++i]
    } else if (token.startsWith('--to=')) {
      args.to = token.slice('--to='.length)
    } else if (token === '--dry-run') {
      args.dryRun = true
    } else if (token === '--force') {
      args.force = true
    }
  }
  return args
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)

if (isDirectRun) {
  dotenv.config({ path: path.resolve(__dirname, '..', '.env') })
  dotenv.config({ path: path.resolve(__dirname, '..', '..', '.env') })

  const cli = parseCliArgs(process.argv.slice(2))
  const from = cli.from || process.env.SOURCE_DB_PATH || path.resolve(__dirname, '..', 'data', 'catchup.db')
  const to = cli.to || process.env.DATABASE_URL

  migrateData({ from, to, dryRun: cli.dryRun, force: cli.force })
    .then((result) => {
      if (result.dryRun) {
        console.log('[CatchUp Migrate] Dry run complete. Source row counts:')
        console.table(result.sourceCounts)
      } else {
        console.log(`[CatchUp Migrate] Successfully migrated to ${result.targetClient}. Verified row counts:`)
        console.table(result.targetCounts)
      }
      process.exit(0)
    })
    .catch((err) => {
      console.error('[CatchUp Migrate] Error:', err.message)
      process.exit(1)
    })
}
