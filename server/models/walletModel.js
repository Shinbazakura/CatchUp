import crypto from 'crypto'
import { getDB } from '../config/db.js'

const WALLET_SELECT_SQL = `
  SELECT
    w.id,
    w.user_id,
    w.label,
    w.initial_balance,
    w.created_at,
    (
      SELECT COUNT(*)
      FROM transactions t
      WHERE t.wallet_id = w.id OR t.to_wallet_id = w.id
    ) AS transaction_count,
    (
      SELECT COUNT(*)
      FROM recurring_rules r
      WHERE r.wallet_id = w.id OR r.to_wallet_id = w.id
    ) AS recurring_count,
    w.initial_balance + COALESCE(
      (
        SELECT SUM(
          CASE
            WHEN t.type = 'income' AND t.wallet_id = w.id THEN t.amount
            WHEN t.type = 'expense' AND t.wallet_id = w.id THEN -t.amount
            WHEN t.type = 'transfer' AND t.wallet_id = w.id THEN -(t.amount + t.transfer_fee)
            WHEN t.type = 'transfer' AND t.to_wallet_id = w.id THEN t.amount
            ELSE 0
          END
        )
        FROM transactions t
        WHERE t.wallet_id = w.id OR t.to_wallet_id = w.id
      ),
      0
    ) AS balance
  FROM wallets w
`

export function listByUser(userId) {
  const db = getDB()
  return db
    .prepare(`${WALLET_SELECT_SQL} WHERE w.user_id = ? ORDER BY w.created_at ASC, w.label ASC`)
    .all(userId)
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  return db.prepare(`${WALLET_SELECT_SQL} WHERE w.id = ? AND w.user_id = ?`).get(id, userId)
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

export function createWallet({ userId, label, initialBalance = 0 }) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare('INSERT INTO wallets (id, user_id, label, initial_balance) VALUES (?, ?, ?, ?)').run(
    id,
    userId,
    label,
    initialBalance,
  )
  return findByIdForUser(id, userId)
}

export function updateWallet(id, userId, { label, initial_balance }) {
  const db = getDB()
  const sets = []
  const params = []

  if (label !== undefined) {
    sets.push('label = ?')
    params.push(label)
  }
  if (initial_balance !== undefined) {
    sets.push('initial_balance = ?')
    params.push(initial_balance)
  }
  if (sets.length === 0) return findByIdForUser(id, userId)

  params.push(id, userId)
  const res = db
    .prepare(`UPDATE wallets SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
    .run(...params)
  if (res.changes === 0) return null
  return findByIdForUser(id, userId)
}

export function renameWallet(id, userId, label) {
  return updateWallet(id, userId, { label })
}

export function deleteWallet(id, userId) {
  const db = getDB()
  const res = db.prepare('DELETE FROM wallets WHERE id = ? AND user_id = ?').run(id, userId)
  return res.changes > 0
}
