import crypto from 'crypto'
import { getDB, nowIso } from '../config/db.js'
import { getSummaryByUser } from './transactionModel.js'

const OVERALL_KEY = '__overall__'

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

function toCategoryKey(category) {
  if (category === null || category === undefined || String(category).trim() === '') {
    return OVERALL_KEY
  }
  return String(category).trim().slice(0, 60).toLowerCase()
}

function hydrateBudget(row) {
  if (!row) return null
  return {
    id: row.id,
    user_id: row.user_id,
    category: row.category ?? null,
    monthly_limit: Number(row.monthly_limit || 0),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export async function listByUser(userId, db = getDB()) {
  const rows = await db('budgets')
    .select('id', 'user_id', 'category', 'category_key', 'monthly_limit', 'created_at', 'updated_at')
    .where({ user_id: userId })
    .orderBy('category_key', 'asc')

  return rows
    .map(hydrateBudget)
    .sort((a, b) => {
      if (a.category === null) return -1
      if (b.category === null) return 1
      return a.category.toLowerCase().localeCompare(b.category.toLowerCase())
    })
}

export async function upsertBudget({ userId, category, monthlyLimit }, db = getDB()) {
  const cleanCat =
    category === null || category === undefined || String(category).trim() === ''
      ? null
      : String(category).trim().slice(0, 60)
  const categoryKey = toCategoryKey(cleanCat)
  const now = nowIso()

  return db.transaction(async (trx) => {
    const existing = await trx('budgets')
      .select('id')
      .where({ user_id: userId, category_key: categoryKey })
      .first()

    if (existing) {
      await trx('budgets').where({ id: existing.id, user_id: userId }).update({
        category: cleanCat,
        monthly_limit: monthlyLimit,
        updated_at: now,
      })
      const updated = await trx('budgets')
        .select('id', 'user_id', 'category', 'monthly_limit', 'created_at', 'updated_at')
        .where({ id: existing.id })
        .first()
      return hydrateBudget(updated)
    }

    const id = crypto.randomUUID()
    await trx('budgets').insert({
      id,
      user_id: userId,
      category: cleanCat,
      category_key: categoryKey,
      monthly_limit: monthlyLimit,
      created_at: now,
      updated_at: now,
    })

    const created = await trx('budgets')
      .select('id', 'user_id', 'category', 'monthly_limit', 'created_at', 'updated_at')
      .where({ id })
      .first()
    return hydrateBudget(created)
  })
}

export async function deleteBudget(id, userId, db = getDB()) {
  const deleted = await db('budgets').where({ id, user_id: userId }).del()
  return deleted > 0
}

export async function getBudgetStatusForMonth(
  userId,
  { month, wallet_id, include_adjustments = true } = {},
  db = getDB(),
) {
  const range = getMonthDateRange(month)
  const [budgets, summary] = await Promise.all([
    listByUser(userId, db),
    getSummaryByUser(
      userId,
      {
        date_from: range.date_from,
        date_to: range.date_to,
        wallet_id,
        include_adjustments,
      },
      db,
    ),
  ])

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
