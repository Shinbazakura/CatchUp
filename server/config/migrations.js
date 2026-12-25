async function createFreshV3Schema(knex) {
  await knex.schema.createTable('users', (t) => {
    t.string('id', 36).primary()
    t.string('username', 64).notNullable()
    t.string('username_lower', 64).notNullable().unique()
    t.string('password_hash', 255).notNullable()
    t.string('created_at', 32).notNullable()
  })

  await knex.schema.createTable('wallets', (t) => {
    t.string('id', 36).primary()
    t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
    t.string('label', 64).notNullable()
    t.decimal('initial_balance', 18, 4).notNullable().defaultTo(0)
    t.string('created_at', 32).notNullable()
    t.index(['user_id'], 'idx_wallets_user_id')
  })

  await knex.schema.createTable('recurring_rules', (t) => {
    t.string('id', 36).primary()
    t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
    t.string('wallet_id', 36).notNullable().references('id').inTable('wallets')
    t.string('to_wallet_id', 36).nullable().references('id').inTable('wallets')
    t.string('type', 24).notNullable()
    t.decimal('amount', 18, 4).notNullable()
    t.decimal('transfer_fee', 18, 4).notNullable().defaultTo(0)
    t.string('category', 64).notNullable()
    t.text('note').nullable()
    t.string('cadence', 24).notNullable()
    t.integer('anchor_day').notNullable().defaultTo(1)
    t.string('next_run_date', 10).notNullable()
    t.string('end_date', 10).nullable()
    t.string('execution_mode', 24).notNullable().defaultTo('queue_inbox')
    t.boolean('is_active').notNullable().defaultTo(true)
    t.string('last_run_at', 32).nullable()
    t.string('created_at', 32).notNullable()
    t.string('updated_at', 32).notNullable()
    t.index(['is_active', 'next_run_date'], 'idx_recurring_active_next_run')
  })

  await knex.schema.createTable('transactions', (t) => {
    t.string('id', 36).primary()
    t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
    t.string('wallet_id', 36).notNullable().references('id').inTable('wallets')
    t.string('to_wallet_id', 36).nullable().references('id').inTable('wallets')
    t.string('type', 24).notNullable()
    t.decimal('amount', 18, 4).notNullable()
    t.decimal('transfer_fee', 18, 4).notNullable().defaultTo(0)
    t.string('category', 64).notNullable()
    t.text('note').nullable()
    t.string('image_url', 255).nullable()
    t.string('date', 10).notNullable()
    t.boolean('is_adjustment').notNullable().defaultTo(false)
    t.string('recurring_rule_id', 36)
      .nullable()
      .references('id')
      .inTable('recurring_rules')
      .onDelete('SET NULL')
    t.string('created_at', 32).notNullable()
    t.string('updated_at', 32).notNullable()
    t.index(['user_id', 'date', 'created_at'], 'idx_transactions_user_date')
    t.index(['wallet_id'], 'idx_transactions_wallet_id')
    t.index(['to_wallet_id'], 'idx_transactions_to_wallet_id')
    t.index(['user_id', 'type', 'date'], 'idx_transactions_user_type_date')
  })

  await knex.schema.createTable('review_inbox', (t) => {
    t.string('id', 36).primary()
    t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
    t.string('source', 24).notNullable().defaultTo('photo')
    t.string('image_url', 255).nullable()
    t.text('llm_result').nullable()
    t.text('draft_payload').nullable()
    t.text('source_metadata').nullable()
    t.string('recurring_rule_id', 36)
      .nullable()
      .references('id')
      .inTable('recurring_rules')
      .onDelete('SET NULL')
    t.string('status', 24).notNullable().defaultTo('pending')
    t.string('confirmed_transaction_id', 36)
      .nullable()
      .references('id')
      .inTable('transactions')
      .onDelete('SET NULL')
    t.string('processing_locked_at', 32).nullable()
    t.string('locked_by', 64).nullable()
    t.string('created_at', 32).notNullable()
    t.index(['user_id', 'status', 'created_at'], 'idx_review_inbox_user_status')
    t.index(['user_id', 'source', 'status'], 'idx_review_inbox_user_source')
  })

  await knex.schema.createTable('budgets', (t) => {
    t.string('id', 36).primary()
    t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
    t.string('category', 64).nullable()
    t.string('category_key', 64).notNullable()
    t.decimal('monthly_limit', 18, 4).notNullable()
    t.string('created_at', 32).notNullable()
    t.string('updated_at', 32).notNullable()
    t.unique(['user_id', 'category_key'], { indexName: 'idx_budgets_user_catkey' })
  })

  await knex.schema.createTable('api_tokens', (t) => {
    t.string('id', 36).primary()
    t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
    t.string('label', 64).notNullable()
    t.string('token_hash', 64).notNullable().unique()
    t.string('token_prefix', 24).notNullable()
    t.string('scope', 24).notNullable().defaultTo('read_only')
    t.string('created_at', 32).notNullable()
    t.string('last_used_at', 32).nullable()
    t.index(['user_id'], 'idx_api_tokens_user_id')
  })

  await knex.schema.createTable('user_settings', (t) => {
    t.string('user_id', 36).primary().references('id').inTable('users').onDelete('CASCADE')
    t.string('last_nudge_sent_at', 32).nullable()
    t.string('updated_at', 32).notNullable()
  })

  await knex.schema.createTable('job_locks', (t) => {
    t.string('lock_key', 64).primary()
    t.string('owner_id', 64).notNullable()
    t.string('locked_until', 32).notNullable()
    t.string('updated_at', 32).notNullable()
  })
}

async function upgradeLegacySqliteSchema(knex) {
  // Handle upgrades from either v1 or v2 SQLite databases cleanly in-place
  const hasInitialBalance = await knex.schema.hasColumn('wallets', 'initial_balance')
  if (!hasInitialBalance) {
    await knex.schema.alterTable('wallets', (t) => {
      t.decimal('initial_balance', 18, 4).notNullable().defaultTo(0)
    })
  }

  const hasRecurring = await knex.schema.hasTable('recurring_rules')
  if (!hasRecurring) {
    await knex.schema.createTable('recurring_rules', (t) => {
      t.string('id', 36).primary()
      t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.string('wallet_id', 36).notNullable().references('id').inTable('wallets')
      t.string('to_wallet_id', 36).nullable().references('id').inTable('wallets')
      t.string('type', 24).notNullable()
      t.decimal('amount', 18, 4).notNullable()
      t.decimal('transfer_fee', 18, 4).notNullable().defaultTo(0)
      t.string('category', 64).notNullable()
      t.text('note').nullable()
      t.string('cadence', 24).notNullable()
      t.integer('anchor_day').notNullable().defaultTo(1)
      t.string('next_run_date', 10).notNullable()
      t.string('end_date', 10).nullable()
      t.string('execution_mode', 24).notNullable().defaultTo('queue_inbox')
      t.boolean('is_active').notNullable().defaultTo(true)
      t.string('last_run_at', 32).nullable()
      t.string('created_at', 32).notNullable()
      t.string('updated_at', 32).notNullable()
      t.index(['is_active', 'next_run_date'], 'idx_recurring_active_next_run')
    })
  }

  const hasToWallet = await knex.schema.hasColumn('transactions', 'to_wallet_id')
  if (!hasToWallet) {
    // v1 SQLite database: rebuild transactions to relax CHECK constraint and add v2 columns
    await knex.raw('PRAGMA foreign_keys = OFF')
    try {
      await knex.raw(`
        CREATE TABLE transactions_v3 (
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
      `)
      await knex.raw(`
        INSERT INTO transactions_v3 (
          id, user_id, wallet_id, to_wallet_id, type, amount, transfer_fee,
          category, note, image_url, date, is_adjustment, recurring_rule_id,
          created_at, updated_at
        )
        SELECT
          id, user_id, wallet_id, NULL, type, amount, 0,
          category, note, image_url, date, 0, NULL,
          created_at, updated_at
        FROM transactions;
      `)
      await knex.raw('DROP TABLE transactions;')
      await knex.raw('ALTER TABLE transactions_v3 RENAME TO transactions;')
      await knex.raw(
        'CREATE INDEX IF NOT EXISTS idx_transactions_user_date ON transactions(user_id, date DESC, created_at DESC);',
      )
      await knex.raw(
        'CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id ON transactions(wallet_id);',
      )
      await knex.raw(
        'CREATE INDEX IF NOT EXISTS idx_transactions_to_wallet_id ON transactions(to_wallet_id);',
      )
      await knex.raw(
        'CREATE INDEX IF NOT EXISTS idx_transactions_user_type_date ON transactions(user_id, type, date DESC);',
      )
    } finally {
      await knex.raw('PRAGMA foreign_keys = ON')
    }
  }

  const hasReviewInbox = await knex.schema.hasTable('review_inbox')
  if (!hasReviewInbox) {
    await knex.schema.createTable('review_inbox', (t) => {
      t.string('id', 36).primary()
      t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.string('source', 24).notNullable().defaultTo('photo')
      t.string('image_url', 255).nullable()
      t.text('llm_result').nullable()
      t.text('draft_payload').nullable()
      t.text('source_metadata').nullable()
      t.string('recurring_rule_id', 36)
        .nullable()
        .references('id')
        .inTable('recurring_rules')
        .onDelete('SET NULL')
      t.string('status', 24).notNullable().defaultTo('pending')
      t.string('confirmed_transaction_id', 36)
        .nullable()
        .references('id')
        .inTable('transactions')
        .onDelete('SET NULL')
      t.string('processing_locked_at', 32).nullable()
      t.string('locked_by', 64).nullable()
      t.string('created_at', 32).notNullable()
      t.index(['user_id', 'status', 'created_at'], 'idx_review_inbox_user_status')
      t.index(['user_id', 'source', 'status'], 'idx_review_inbox_user_source')
    })

    const hasPhotoBacklog = await knex.schema.hasTable('photo_backlog')
    if (hasPhotoBacklog) {
      await knex.raw(`
        INSERT OR IGNORE INTO review_inbox (
          id, user_id, source, image_url, llm_result, draft_payload,
          source_metadata, recurring_rule_id, status, confirmed_transaction_id,
          processing_locked_at, locked_by, created_at
        )
        SELECT
          id, user_id, 'photo', image_url, llm_result, NULL,
          NULL, NULL, status, confirmed_transaction_id,
          NULL, NULL, created_at
        FROM photo_backlog;
      `)
      await knex.schema.dropTable('photo_backlog')
    }
  } else {
    const hasLockedAt = await knex.schema.hasColumn('review_inbox', 'processing_locked_at')
    if (!hasLockedAt) {
      await knex.schema.alterTable('review_inbox', (t) => {
        t.string('processing_locked_at', 32).nullable()
        t.string('locked_by', 64).nullable()
      })
    }
  }

  const hasBudgets = await knex.schema.hasTable('budgets')
  if (!hasBudgets) {
    await knex.schema.createTable('budgets', (t) => {
      t.string('id', 36).primary()
      t.string('user_id', 36).notNullable().references('id').inTable('users').onDelete('CASCADE')
      t.string('category', 64).nullable()
      t.string('category_key', 64).notNullable()
      t.decimal('monthly_limit', 18, 4).notNullable()
      t.string('created_at', 32).notNullable()
      t.string('updated_at', 32).notNullable()
      t.unique(['user_id', 'category_key'], { indexName: 'idx_budgets_user_catkey' })
    })
  } else {
    const hasCategoryKey = await knex.schema.hasColumn('budgets', 'category_key')
    if (!hasCategoryKey) {
      await knex.schema.alterTable('budgets', (t) => {
        t.string('category_key', 64).nullable()
      })
      await knex.raw(
        "UPDATE budgets SET category_key = LOWER(COALESCE(category, '__overall__')) WHERE category_key IS NULL",
      )
      await knex.raw(
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_user_catkey ON budgets(user_id, category_key);',
      )
    }
  }

  const hasTokenScope = await knex.schema.hasColumn('api_tokens', 'scope')
  if (!hasTokenScope) {
    await knex.schema.alterTable('api_tokens', (t) => {
      t.string('scope', 24).notNullable().defaultTo('read_only')
    })
  }

  const hasUserSettings = await knex.schema.hasTable('user_settings')
  if (!hasUserSettings) {
    await knex.schema.createTable('user_settings', (t) => {
      t.string('user_id', 36).primary().references('id').inTable('users').onDelete('CASCADE')
      t.string('last_nudge_sent_at', 32).nullable()
      t.string('updated_at', 32).notNullable()
    })
  }

  const hasUsernameLower = await knex.schema.hasColumn('users', 'username_lower')
  if (!hasUsernameLower) {
    await knex.schema.alterTable('users', (t) => {
      t.string('username_lower', 64).nullable()
    })
    await knex.raw('UPDATE users SET username_lower = LOWER(username) WHERE username_lower IS NULL')
    await knex.raw(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users(username_lower);',
    )
  }

  const hasJobLocks = await knex.schema.hasTable('job_locks')
  if (!hasJobLocks) {
    await knex.schema.createTable('job_locks', (t) => {
      t.string('lock_key', 64).primary()
      t.string('owner_id', 64).notNullable()
      t.string('locked_until', 32).notNullable()
      t.string('updated_at', 32).notNullable()
    })
  }
}

const MIGRATIONS = {
  '202612250001_v3_initial_schema': {
    async up(knex) {
      const hasUsers = await knex.schema.hasTable('users')
      if (!hasUsers) {
        await createFreshV3Schema(knex)
      } else {
        await upgradeLegacySqliteSchema(knex)
      }
    },
    async down() {
      // Non-destructive down migration intentionally omitted to protect user financial data
    },
  },
}

export const migrationSource = {
  async getMigrations() {
    return Object.keys(MIGRATIONS).sort()
  },
  getMigrationName(migration) {
    return migration
  },
  async getMigration(migration) {
    return MIGRATIONS[migration]
  },
}

export async function runMigrations(knex) {
  await knex.migrate.latest({ migrationSource })
}
