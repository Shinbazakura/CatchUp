import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { getConfig } from './env.js'

let dbInstance = null

export function getDB() {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDB() first.')
  }
  return dbInstance
}

export function closeDB() {
  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
  }
}

export function initDB(customDbPath) {
  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
  }

  const dbPath = customDbPath || getConfig().dbPath
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }

  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      username      TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at    TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallets (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label      TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id         TEXT PRIMARY KEY,
      user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      wallet_id  TEXT NOT NULL REFERENCES wallets(id),
      type       TEXT NOT NULL CHECK (type IN ('expense', 'income')),
      amount     REAL NOT NULL CHECK (amount > 0),
      category   TEXT NOT NULL,
      note       TEXT,
      image_url  TEXT,
      date       TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS photo_backlog (
      id                       TEXT PRIMARY KEY,
      user_id                  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      image_url                TEXT NOT NULL,
      llm_result               TEXT,
      status                   TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'discarded')),
      confirmed_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
      created_at               TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS api_tokens (
      id           TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label        TEXT NOT NULL,
      token_hash   TEXT UNIQUE NOT NULL,
      token_prefix TEXT NOT NULL,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_wallets_user_id
      ON wallets(user_id);

    CREATE INDEX IF NOT EXISTS idx_transactions_user_date
      ON transactions(user_id, date DESC, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_transactions_wallet_id
      ON transactions(wallet_id);

    CREATE INDEX IF NOT EXISTS idx_photo_backlog_user_status
      ON photo_backlog(user_id, status, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id
      ON api_tokens(user_id);
  `)

  dbInstance = db
  return db
}
