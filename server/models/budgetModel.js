import crypto from 'crypto'
import { getDB } from '../config/db.js'
import { getSummaryByUser } from './transactionModel.js'

function getCurrentMonthString() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function getMonthDateRange(monthStr) {
  const safe = /^\d{4}-\d{2}$/.test(monthStr || '') ? monthStr : getCurrentMonthString()
  const year = Number(safe.slice(0, 4))
  const mon = Number(safe.slice(5, 7))
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  return {
    month: safe,
    date_from: `${safe}-01`,
    date_to: `${safe}-${String(lastDay).padStart(2, '0')}`,
  }
}

function computeBudgetStatus(spent, limit) {
  const percent = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0
  let status = 'ok'
  if (spent >= limit) {
    status = 'over'
  } else if (percent >= 80) {
    status = 'warning'
  }
  return {
    spent,
    monthly_limit: limit,
    remaining: Math.round((limit - spent) * 100) / 100,
    percent,
    status,
  }
}

export function listByUser(userId) {
  const db = getDB()
  return db
    .prepare(
      `
      SELECT id, user_id, category, monthly_limit, created_at, updated_at
      FROM budgets
      WHERE user_id = ?
      ORDER BY CASE WHEN category IS NULL THEN 0 ELSE 1 END, LOWER(COALESCE(category, '')) ASC
      `,
    )
    .all(userId)
}

export function upsertBudget({ userId, category, monthlyLimit }) {
  const db = getDB()
  const cleanCat =
    category === null || category === undefined || String(category).trim() === ''
      ? null
      : String(category).trim().slice(0, 60)

  const existing = db
    .prepare(
      `
      SELECT id FROM budgets
      WHERE user_id = ? AND LOWER(COALESCE(category, '__OVERALL__')) = LOWER(COALESCE(?, '__OVERALL__'))
      `,
    )
    .get(userId, cleanCat)

  if (existing) {
    db.prepare(
      `
      UPDATE budgets
      SET category = ?, monthly_limit = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
      `,
    ).run(cleanCat, monthlyLimit, existing.id, userId)
    return db
      .prepare('SELECT id, user_id, category, monthly_limit, created_at, updated_at FROM budgets WHERE id = ?')
      .get(existing.id)
  }

  const id = crypto.randomUUID()
  db.prepare(
    'INSERT INTO budgets (id, user_id, category, monthly_limit) VALUES (?, ?, ?, ?)',
  ).run(id, userId, cleanCat, monthlyLimit)

  return db
    .prepare('SELECT id, user_id, category, monthly_limit, created_at, updated_at FROM budgets WHERE id = ?')
    .get(id)
}

export function deleteBudget(id, userId) {
  const db = getDB()
  const res = db.prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?').run(id, userId)
  return res.changes > 0
}

export function getBudgetStatusForMonth(
  userId,
  { month, wallet_id, include_adjustments = true } = {},
) {
  const range = getMonthDateRange(month)
  const budgets = listByUser(userId)
  const summary = getSummaryByUser(userId, {
    date_from: range.date_from,
    date_to: range.date_to,
    wallet_id,
    include_adjustments,
  })

  const expenseByCat = new Map()
  for (const row of summary.by_category) {
    if (row.type === 'expense') {
      const key = row.category.toLowerCase()
      expenseByCat.set(key, (expenseByCat.get(key) || 0) + Number(row.total_amount || 0))
    }
  }

  let overall = null
  const categories = []

  for (const b of budgets) {
    if (b.category === null) {
      overall = {
        id: b.id,
        category: null,
        ...computeBudgetStatus(summary.total_expense, Number(b.monthly_limit)),
      }
    } else {
      const spent = expenseByCat.get(b.category.toLowerCase()) || 0
      categories.push({
        id: b.id,
        category: b.category,
        ...computeBudgetStatus(spent, Number(b.monthly_limit)),
      })
    }
  }

  categories.sort((a, b) => b.percent - a.percent)

  return {
    month: range.month,
    total_expense: summary.total_expense,
    overall,
    categories,
  }
}
