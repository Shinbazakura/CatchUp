import crypto from 'crypto'
import { getDB } from '../config/db.js'

export function listByUser(userId) {
  const db = getDB()
  return db
    .prepare(
      `
      SELECT
        w.id,
        w.user_id,
        w.label,
        w.created_at,
        COUNT(t.id) AS transaction_count,
        COALESCE(
          SUM(
            CASE
              WHEN t.type = 'income' THEN t.amount
              WHEN t.type = 'expense' THEN -t.amount
              ELSE 0
            END
          ),
          0
        ) AS balance
      FROM wallets w
      LEFT JOIN transactions t ON t.wallet_id = w.id
      WHERE w.user_id = ?
      GROUP BY w.id
      ORDER BY w.created_at ASC, w.label ASC
      `,
    )
    .all(userId)
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  return db
    .prepare(
      `
      SELECT
        w.id,
        w.user_id,
        w.label,
        w.created_at,
        COUNT(t.id) AS transaction_count,
        COALESCE(
          SUM(
            CASE
              WHEN t.type = 'income' THEN t.amount
              WHEN t.type = 'expense' THEN -t.amount
              ELSE 0
            END
          ),
          0
        ) AS balance
      FROM wallets w
      LEFT JOIN transactions t ON t.wallet_id = w.id
      WHERE w.id = ? AND w.user_id = ?
      GROUP BY w.id
      `,
    )
    .get(id, userId)
}

export function findByLabelForUser(label, userId, excludeId = null) {
  const db = getDB()
  if (excludeId) {
    return db
      .prepare(
        'SELECT id, label FROM wallets WHERE user_id = ? AND LOWER(label) = LOWER(?) AND id != ?',
      )
      .get(userId, label, excludeId)
  }
  return db
    .prepare('SELECT id, label FROM wallets WHERE user_id = ? AND LOWER(label) = LOWER(?)')
    .get(userId, label)
}

export function createWallet({ userId, label }) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare('INSERT INTO wallets (id, user_id, label) VALUES (?, ?, ?)').run(id, userId, label)
  return findByIdForUser(id, userId)
}

export function renameWallet(id, userId, label) {
  const db = getDB()
  const res = db
    .prepare('UPDATE wallets SET label = ? WHERE id = ? AND user_id = ?')
    .run(label, id, userId)
  if (res.changes === 0) return null
  return findByIdForUser(id, userId)
}

export function deleteWallet(id, userId) {
  const db = getDB()
  const res = db.prepare('DELETE FROM wallets WHERE id = ? AND user_id = ?').run(id, userId)
  return res.changes > 0
}
