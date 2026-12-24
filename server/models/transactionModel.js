import crypto from 'crypto'
import { TRANSACTION_TYPES } from '../config/constants.js'
import { getDB } from '../config/db.js'

const TX_SELECT_SQL = `
  SELECT
    t.id,
    t.user_id,
    t.wallet_id,
    w.label AS wallet_label,
    t.to_wallet_id,
    w2.label AS to_wallet_label,
    t.type,
    t.amount,
    t.transfer_fee,
    t.category,
    t.note,
    t.image_url,
    t.date,
    t.is_adjustment,
    t.recurring_rule_id,
    t.created_at,
    t.updated_at
  FROM transactions t
  JOIN wallets w ON w.id = t.wallet_id
  LEFT JOIN wallets w2 ON w2.id = t.to_wallet_id
`

function hydrateTx(row) {
  if (!row) return null
  return {
    ...row,
    transfer_fee: Number(row.transfer_fee || 0),
    is_adjustment: Boolean(row.is_adjustment),
  }
}

function buildWhereClause(userId, filters = {}) {
  const conditions = ['t.user_id = ?']
  const params = [userId]

  if (filters.wallet_id) {
    conditions.push('(t.wallet_id = ? OR t.to_wallet_id = ?)')
    params.push(filters.wallet_id, filters.wallet_id)
  }

  if (filters.category) {
    conditions.push('LOWER(t.category) = LOWER(?)')
    params.push(filters.category.trim())
  }

  if (filters.type && TRANSACTION_TYPES.includes(filters.type)) {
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

  if (filters.include_adjustments === false) {
    conditions.push('t.is_adjustment = 0')
  }

  if (filters.search && filters.search.trim()) {
    const term = `%${filters.search.trim()}%`
    conditions.push(
      "(LOWER(COALESCE(t.note, '')) LIKE LOWER(?) OR LOWER(t.category) LIKE LOWER(?))",
    )
    params.push(term, term)
  }

  return { whereClause: conditions.join(' AND '), params }
}

export function listByUser(userId, filters = {}) {
  const db = getDB()
  const { whereClause, params } = buildWhereClause(userId, filters)

  const limit = Math.min(Math.max(Number(filters.limit) || 25, 1), 100)
  const offset = Math.max(Number(filters.offset) || 0, 0)

  const totalRow = db
    .prepare(`SELECT COUNT(*) AS total FROM transactions t WHERE ${whereClause}`)
    .get(...params)

  const items = db
    .prepare(
      `
      ${TX_SELECT_SQL}
      WHERE ${whereClause}
      ORDER BY t.date DESC, t.created_at DESC
      LIMIT ? OFFSET ?
      `,
    )
    .all(...params, limit, offset)
    .map(hydrateTx)

  return {
    items,
    total: totalRow.total,
    limit,
    offset,
  }
}

export function listAllForExport(userId, filters = {}) {
  const db = getDB()
  const { whereClause, params } = buildWhereClause(userId, filters)

  return db
    .prepare(
      `
      ${TX_SELECT_SQL}
      WHERE ${whereClause}
      ORDER BY t.date DESC, t.created_at DESC
      `,
    )
    .all(...params)
    .map(hydrateTx)
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  const row = db
    .prepare(`${TX_SELECT_SQL} WHERE t.id = ? AND t.user_id = ?`)
    .get(id, userId)
  return hydrateTx(row)
}

export function createTransaction({
  userId,
  walletId,
  toWalletId = null,
  type,
  amount,
  transferFee = 0,
  category,
  note = null,
  imageUrl = null,
  date,
  isAdjustment = false,
  recurringRuleId = null,
}) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare(
    `
    INSERT INTO transactions (
      id, user_id, wallet_id, to_wallet_id, type, amount, transfer_fee,
      category, note, image_url, date, is_adjustment, recurring_rule_id
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(
    id,
    userId,
    walletId,
    type === 'transfer' ? toWalletId : null,
    type,
    amount,
    type === 'transfer' ? Number(transferFee || 0) : 0,
    category,
    note,
    imageUrl,
    date,
    isAdjustment ? 1 : 0,
    recurringRuleId,
  )

  return findByIdForUser(id, userId)
}

export function updateTransaction(id, userId, updates) {
  const db = getDB()
  const sets = []
  const params = []

  const allowed = {
    wallet_id: 'wallet_id',
    to_wallet_id: 'to_wallet_id',
    type: 'type',
    amount: 'amount',
    transfer_fee: 'transfer_fee',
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
    .prepare(
      "SELECT DISTINCT category FROM transactions WHERE user_id = ? AND type != 'transfer' ORDER BY category ASC",
    )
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
  const includeAdjustments = filters.include_adjustments !== false
  const { whereClause, params } = buildWhereClause(userId, {
    wallet_id: filters.wallet_id,
    date_from: filters.date_from,
    date_to: filters.date_to,
    include_adjustments: includeAdjustments,
  })

  // Note: when wallet_id is set, a transfer fee only applies when this wallet is the SOURCE wallet
  const feeExpr = filters.wallet_id
    ? "CASE WHEN t.type = 'transfer' AND t.wallet_id = ? THEN t.transfer_fee ELSE 0 END"
    : "CASE WHEN t.type = 'transfer' THEN t.transfer_fee ELSE 0 END"
  const extraFeeParam = filters.wallet_id ? [filters.wallet_id] : []

  const totals = db
    .prepare(
      `
      SELECT
        COUNT(*) AS transaction_count,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) +
          COALESCE(SUM(${feeExpr}), 0) AS total_expense,
        COALESCE(SUM(${feeExpr}), 0) AS total_transfer_fees,
        COALESCE(SUM(CASE WHEN t.type = 'transfer' THEN t.amount ELSE 0 END), 0) AS transfer_volume
      FROM transactions t
      WHERE ${whereClause}
      `,
    )
    .get(...extraFeeParam, ...extraFeeParam, ...params)

  // Category breakdown (expense + income rows; transfer fees grouped under 'Transfer Fee')
  const regularCategories = db
    .prepare(
      `
      SELECT
        t.category,
        t.type,
        COUNT(*) AS transaction_count,
        COALESCE(SUM(t.amount), 0) AS total_amount
      FROM transactions t
      WHERE ${whereClause} AND t.type IN ('expense', 'income')
      GROUP BY t.category, t.type
      ORDER BY total_amount DESC
      `,
    )
    .all(...params)

  const feeRow = db
    .prepare(
      `
      SELECT
        COUNT(*) AS transaction_count,
        COALESCE(SUM(${feeExpr}), 0) AS total_amount
      FROM transactions t
      WHERE ${whereClause} AND t.type = 'transfer' AND t.transfer_fee > 0
      `,
    )
    .get(...extraFeeParam, ...params)

  const byCategory = [...regularCategories]
  if (feeRow && feeRow.total_amount > 0) {
    const existingFee = byCategory.find(
      (c) => c.type === 'expense' && c.category.toLowerCase() === 'transfer fee',
    )
    if (existingFee) {
      existingFee.total_amount += feeRow.total_amount
      existingFee.transaction_count += feeRow.transaction_count
    } else {
      byCategory.push({
        category: 'Transfer Fee',
        type: 'expense',
        transaction_count: feeRow.transaction_count,
        total_amount: feeRow.total_amount,
      })
    }
    byCategory.sort((a, b) => b.total_amount - a.total_amount)
  }

  // Per-wallet activity breakdown in the filtered window
  const walletConds = ['t.user_id = ?']
  const walletParams = [userId]
  if (filters.date_from) {
    walletConds.push('t.date >= ?')
    walletParams.push(filters.date_from)
  }
  if (filters.date_to) {
    walletConds.push('t.date <= ?')
    walletParams.push(filters.date_to)
  }
  if (!includeAdjustments) {
    walletConds.push('t.is_adjustment = 0')
  }
  const txWindowWhere = walletConds.join(' AND ')

  const walletFilterSql = filters.wallet_id ? 'AND w.id = ?' : ''
  const walletFilterParam = filters.wallet_id ? [filters.wallet_id] : []

  const byWallet = db
    .prepare(
      `
      SELECT
        w.id AS wallet_id,
        w.label AS wallet_label,
        COUNT(t.id) AS transaction_count,
        COALESCE(SUM(CASE WHEN t.type = 'income' AND t.wallet_id = w.id THEN t.amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE
          WHEN t.type = 'expense' AND t.wallet_id = w.id THEN t.amount
          WHEN t.type = 'transfer' AND t.wallet_id = w.id THEN t.transfer_fee
          ELSE 0
        END), 0) AS total_expense,
        COALESCE(SUM(CASE
          WHEN t.type = 'income' AND t.wallet_id = w.id THEN t.amount
          WHEN t.type = 'expense' AND t.wallet_id = w.id THEN -t.amount
          WHEN t.type = 'transfer' AND t.wallet_id = w.id THEN -(t.amount + t.transfer_fee)
          WHEN t.type = 'transfer' AND t.to_wallet_id = w.id THEN t.amount
          ELSE 0
        END), 0) AS net
      FROM wallets w
      LEFT JOIN transactions t
        ON (t.wallet_id = w.id OR t.to_wallet_id = w.id)
        AND ${txWindowWhere}
      WHERE w.user_id = ? ${walletFilterSql}
      GROUP BY w.id
      ORDER BY w.label ASC
      `,
    )
    .all(...walletParams, userId, ...walletFilterParam)

  return {
    transaction_count: totals.transaction_count,
    total_income: totals.total_income,
    total_expense: totals.total_expense,
    total_transfer_fees: totals.total_transfer_fees,
    transfer_volume: totals.transfer_volume,
    net: totals.total_income - totals.total_expense,
    by_category: byCategory,
    by_wallet: byWallet,
  }
}

export function getMonthlyTrendByUser(
  userId,
  { months = 6, wallet_id, include_adjustments = true, endMonth } = {},
) {
  const db = getDB()
  const count = Math.min(Math.max(Number(months) || 6, 1), 24)

  const now = new Date()
  let endYear = now.getFullYear()
  let endMon = now.getMonth() + 1
  if (typeof endMonth === 'string' && /^\d{4}-\d{2}$/.test(endMonth)) {
    endYear = Number(endMonth.slice(0, 4))
    endMon = Number(endMonth.slice(5, 7))
  }

  const monthKeys = []
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(endYear, endMon - 1 - i, 1))
    const y = d.getUTCFullYear()
    const m = String(d.getUTCMonth() + 1).padStart(2, '0')
    monthKeys.push(`${y}-${m}`)
  }

  const dateFrom = `${monthKeys[0]}-01`
  const lastDate = new Date(Date.UTC(endYear, endMon, 0))
  const dateTo = `${endYear}-${String(endMon).padStart(2, '0')}-${String(lastDate.getUTCDate()).padStart(2, '0')}`

  const { whereClause, params } = buildWhereClause(userId, {
    wallet_id,
    date_from: dateFrom,
    date_to: dateTo,
    include_adjustments,
  })

  const feeExpr = wallet_id
    ? "CASE WHEN t.type = 'transfer' AND t.wallet_id = ? THEN t.transfer_fee ELSE 0 END"
    : "CASE WHEN t.type = 'transfer' THEN t.transfer_fee ELSE 0 END"
  const extraFeeParam = wallet_id ? [wallet_id] : []

  const rows = db
    .prepare(
      `
      SELECT
        substr(t.date, 1, 7) AS month,
        COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) +
          COALESCE(SUM(${feeExpr}), 0) AS total_expense,
        COALESCE(SUM(CASE WHEN t.type = 'transfer' THEN t.amount ELSE 0 END), 0) AS transfer_volume
      FROM transactions t
      WHERE ${whereClause}
      GROUP BY substr(t.date, 1, 7)
      `,
    )
    .all(...extraFeeParam, ...params)

  const byMonth = new Map(rows.map((r) => [r.month, r]))

  return monthKeys.map((month) => {
    const row = byMonth.get(month)
    const totalIncome = row ? Number(row.total_income) : 0
    const totalExpense = row ? Number(row.total_expense) : 0
    const transferVolume = row ? Number(row.transfer_volume) : 0
    return {
      month,
      total_income: totalIncome,
      total_expense: totalExpense,
      net: totalIncome - totalExpense,
      transfer_volume: transferVolume,
    }
  })
}
