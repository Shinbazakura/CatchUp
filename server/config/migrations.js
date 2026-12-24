function tableExists(db, tableName) {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName)
  return Boolean(row)
}

function columnExists(db, tableName, columnName) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all()
  return cols.some((c) => c.name === columnName)
}

const MIGRATIONS = [
  {
    version: 1,
    name: 'v2_wallets_and_transfers',
    up(db) {
      if (!columnExists(db, 'wallets', 'initial_balance')) {
        db.exec('ALTER TABLE wallets ADD COLUMN initial_balance REAL NOT NULL DEFAULT 0;')
      }

      // Ensure recurring_rules exists before transactions references it
      db.exec(`
        CREATE TABLE IF NOT EXISTS recurring_rules (
          id             TEXT PRIMARY KEY,
          user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          wallet_id      TEXT NOT NULL REFERENCES wallets(id),
          to_wallet_id   TEXT REFERENCES wallets(id),
          type           TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
          amount         REAL NOT NULL CHECK (amount > 0),
          transfer_fee   REAL NOT NULL DEFAULT 0 CHECK (transfer_fee >= 0),
          category       TEXT NOT NULL,
          note           TEXT,
          cadence        TEXT NOT NULL CHECK (cadence IN ('daily', 'weekly', 'monthly', 'yearly')),
          anchor_day     INTEGER NOT NULL DEFAULT 1,
          next_run_date  TEXT NOT NULL,
          end_date       TEXT,
          execution_mode TEXT NOT NULL DEFAULT 'queue_inbox' CHECK (execution_mode IN ('auto_log', 'queue_inbox')),
          is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
          last_run_at    TEXT,
          created_at     TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_recurring_active_next_run
          ON recurring_rules(is_active, next_run_date);
      `)

      if (!columnExists(db, 'transactions', 'to_wallet_id')) {
        db.exec(`
          CREATE TABLE transactions_v2 (
            id                TEXT PRIMARY KEY,
            user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            wallet_id         TEXT NOT NULL REFERENCES wallets(id),
            to_wallet_id      TEXT REFERENCES wallets(id),
            type              TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer')),
            amount            REAL NOT NULL CHECK (amount > 0),
            transfer_fee      REAL NOT NULL DEFAULT 0 CHECK (transfer_fee >= 0),
            category          TEXT NOT NULL,
            note              TEXT,
            image_url         TEXT,
            date              TEXT NOT NULL,
            is_adjustment     INTEGER NOT NULL DEFAULT 0 CHECK (is_adjustment IN (0, 1)),
            recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
            created_at        TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
          );

          INSERT INTO transactions_v2 (
            id, user_id, wallet_id, to_wallet_id, type, amount, transfer_fee,
            category, note, image_url, date, is_adjustment, recurring_rule_id,
            created_at, updated_at
          )
          SELECT
            id, user_id, wallet_id, NULL, type, amount, 0,
            category, note, image_url, date, 0, NULL,
            created_at, updated_at
          FROM transactions;

          DROP TABLE transactions;
          ALTER TABLE transactions_v2 RENAME TO transactions;
        `)
      }

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_transactions_user_date
          ON transactions(user_id, date DESC, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id
          ON transactions(wallet_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_to_wallet_id
          ON transactions(to_wallet_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_user_type_date
          ON transactions(user_id, type, date DESC);
      `)
    },
  },
  {
    version: 2,
    name: 'v2_review_inbox',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS review_inbox (
          id                       TEXT PRIMARY KEY,
          user_id                  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          source                   TEXT NOT NULL DEFAULT 'photo' CHECK (source IN ('photo', 'mcp_agent', 'recurring')),
          image_url                TEXT,
          llm_result               TEXT,
          draft_payload            TEXT,
          source_metadata          TEXT,
          recurring_rule_id        TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
          status                   TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'discarded')),
          confirmed_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
          created_at               TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `)

      if (tableExists(db, 'photo_backlog')) {
        db.exec(`
          INSERT OR IGNORE INTO review_inbox (
            id, user_id, source, image_url, llm_result, draft_payload,
            source_metadata, recurring_rule_id, status, confirmed_transaction_id, created_at
          )
          SELECT
            id, user_id, 'photo', image_url, llm_result, NULL,
            NULL, NULL, status, confirmed_transaction_id, created_at
          FROM photo_backlog;

          DROP TABLE photo_backlog;
        `)
      }

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_review_inbox_user_status
          ON review_inbox(user_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_review_inbox_user_source
          ON review_inbox(user_id, source, status);
      `)
    },
  },
  {
    version: 3,
    name: 'v2_budgets_and_recurring',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS budgets (
          id            TEXT PRIMARY KEY,
          user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          category      TEXT,
          monthly_limit REAL NOT NULL CHECK (monthly_limit > 0),
          created_at    TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_user_category
          ON budgets(user_id, LOWER(COALESCE(category, '__OVERALL__')));
      `)
    },
  },
  {
    version: 4,
    name: 'v2_token_scopes_and_settings',
    up(db) {
      if (!columnExists(db, 'api_tokens', 'scope')) {
        db.exec(
          "ALTER TABLE api_tokens ADD COLUMN scope TEXT NOT NULL DEFAULT 'read_only' CHECK (scope IN ('read_only', 'read_and_draft'));",
        )
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS user_settings (
          user_id            TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          last_nudge_sent_at TEXT,
          updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
        );
      `)
    },
  },
]

export function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all()
  const applied = new Set(appliedRows.map((r) => r.version))

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue

    db.pragma('foreign_keys = OFF')
    try {
      const tx = db.transaction(() => {
        migration.up(db)
        db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(
          migration.version,
          migration.name,
        )
      })
      tx()
    } finally {
      db.pragma('foreign_keys = ON')
    }

    const fkErrors = db.pragma('foreign_key_check')
    if (fkErrors.length > 0) {
      throw new Error(
        `Foreign key check failed after migration ${migration.version} (${migration.name}): ${JSON.stringify(fkErrors)}`,
      )
    }
  }
}
