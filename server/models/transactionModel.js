import crypto from 'crypto'
import { getDB } from '../config/db.js'

export function listByUser(userId, filters = {}) {
  const db = getDB()
  const conditions = ['t.user_id = ?']
  const params = [userId]

  if (filters.wallet_id) {
    conditions.push('t.wallet_id = ?')
    params.push(filters.wallet_id)
  }

  if (filters.category) {
    conditions.push('LOWER(t.category) = LOWER(?)')
    params.push(filters.category.trim())
  }

  if (filters.type && (filters.type === 'expense' || filters.type === 'income')) {
    conditions.push('t.type = ?')
    params.push(filters.type)
  }

  if (filters.date_from) {
    conditions.push('t.date >= ?')
    params.push(filters.date_from)
  }

  if (filters.date_to) {
    conditions.push('t.date <= ?')
    params.push(filters.date_to)
  }

  if (filters.search && filters.search.trim()) {
    const term = `%${filters.search.trim()}%`
    conditions.push('(LOWER(COALESCE(t.note, \'\')) LIKE LOWER(?) OR LOWER(t.category) LIKE LOWER(?))')
    params.push(term, term)
  }

  const whereClause = conditions.join(' AND ')
  const limit = Math.min(Math.max(Number(filters.limit) || 25, 1), 100)
  const offset = Math.max(Number(filters.offset) || 0, 0)

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM transactions t WHERE ${whereClause}`)
    .get(...params)

  const items = db
    .prepare(
      `
      SELECT
        t.id,
        t.user_id,
        t.wallet_id,
        w.label AS wallet_label,
        t.type,
        t.amount,
        t.category,
        t.note,
        t.image_url,
        t.date,
        t.created_at,
        t.updated_at
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      WHERE ${whereClause}
      ORDER BY t.date DESC, t.created_at DESC
      LIMIT ? OFFSET ?
      `,
    )
    .all(...params, limit, offset)

  return {
    items,
    total: totalRow.total,
    limit,
    offset,
  }
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  return db
    .prepare(
      `
      SELECT
        t.id,
        t.user_id,
        t.wallet_id,
        w.label AS wallet_label,
        t.type,
        t.amount,
        t.category,
        t.note,
        t.image_url,
        t.date,
        t.created_at,
        t.updated_at
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      WHERE t.id = ? AND t.user_id = ?
      `,
    )
    .get(id, userId)
}

export function createTransaction({
  userId,
  walletId,
  type,
  amount,
  category,
  note = null,
  imageUrl = null,
  date,
}) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare(
    `
    INSERT INTO transactions (id, user_id, wallet_id, type, amount, category, note, image_url, date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(id, userId, walletId, type, amount, category, note, imageUrl, date)

  return findByIdForUser(id, userId)
}

export function updateTransaction(id, userId, updates) {
  const db = getDB()
  const sets = []
  const params = []

  const allowed = {
    wallet_id: 'wallet_id',
    type: 'type',
    amount: 'amount',
    category: 'category',
    note: 'note',
    date: 'date',
  }

  for (const [key, col] of Object.entries(allowed)) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      sets.push(`${col} = ?`)
      params.push(updates[key])
    }
  }

  if (sets.length === 0) {
    return findByIdForUser(id, userId)
  }

  sets.push("updated_at = datetime('now')")
  params.push(id, userId)

  const res = db
    .prepare(`UPDATE transactions SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
    .run(...params)

  if (res.changes === 0) return null
  return findByIdForUser(id, userId)
}

export function deleteTransaction(id, userId) {
  const db = getDB()
  const existing = findByIdForUser(id, userId)
  if (!existing) return null
  db.prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?').run(id, userId)
  return existing
}

export function listCategoriesForUser(userId) {
  const db = getDB()
  return db
    .prepare('SELECT DISTINCT category FROM transactions WHERE user_id = ? ORDER BY category ASC')
    .all(userId)
    .map((row) => row.category)
}

export function findByImageUrlForUser(imageUrl, userId) {
  const db = getDB()
  return db
    .prepare('SELECT id, image_url FROM transactions WHERE user_id = ? AND image_url = ? LIMIT 1')
    .get(userId, imageUrl)
}

export function countByImageUrl(imageUrl) {
  const db = getDB()
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM transactions WHERE image_url = ?')
    .get(imageUrl)
  return row.cnt
}

export function getSummaryByUser(userId, filters = {}) {
  const db = getDB()
  const conditions = ['t.user_id = ?']
  const params = [userId]

  if (filters.wallet_id) {
    conditions.push('t.wallet_id = ?')
    params.push(filters.wallet_id)
  }
  if (filters.date_from) {
    conditions.push('t.date >= ?')
    params.push(filters.date_from)
  }
  if (filters.date_to) {
    conditions.push('t.date <= ?')
    params.push(filters.date_to)
  }

  const whereClause = conditions.join(' AND ')

  const totals = db
    .prepare(
      `
      SELECT
        COUNT(*) AS transaction_count,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS total_expense
      FROM transactions t
      WHERE ${whereClause}
      `,
    )
    .get(...params)

  const byCategory = db
    .prepare(
      `
      SELECT
        t.category,
        t.type,
        COUNT(*) AS transaction_count,
        COALESCE(SUM(t.amount), 0) AS total_amount
      FROM transactions t
      WHERE ${whereClause}
      GROUP BY t.category, t.type
      ORDER BY total_amount DESC
      `,
    )
    .all(...params)

  const byWallet = db
    .prepare(
      `
      SELECT
        w.id AS wallet_id,
        w.label AS wallet_label,
        COUNT(t.id) AS transaction_count,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS total_expense,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount WHEN t.type = 'expense' THEN -t.amount ELSE 0 END), 0) AS net
      FROM transactions t
      JOIN wallets w ON w.id = t.wallet_id
      WHERE ${whereClause}
      GROUP BY w.id
      ORDER BY w.label ASC
      `,
    )
    .all(...params)

  return {
    transaction_count: totals.transaction_count,
    total_income: totals.total_income,
    total_expense: totals.total_expense,
    net: totals.total_income - totals.total_expense,
    by_category: byCategory,
    by_wallet: byWallet,
  }
}
