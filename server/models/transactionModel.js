import crypto from 'crypto'
import { TRANSACTION_TYPES } from '../config/constants.js'
import { getDB, nowIso } from '../config/db.js'

function hydrateTx(row) {
  if (!row) return null
  return {
    id: row.id,
    user_id: row.user_id,
    wallet_id: row.wallet_id,
    wallet_label: row.wallet_label,
    to_wallet_id: row.to_wallet_id || null,
    to_wallet_label: row.to_wallet_label || null,
    type: row.type,
    amount: Number(row.amount || 0),
    transfer_fee: Number(row.transfer_fee || 0),
    category: row.category,
    note: row.note ?? null,
    image_url: row.image_url ?? null,
    date: row.date,
    is_adjustment: Boolean(row.is_adjustment),
    recurring_rule_id: row.recurring_rule_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function baseTxQuery(db) {
  return db('transactions as t')
    .join('wallets as w', 'w.id', 't.wallet_id')
    .leftJoin('wallets as w2', 'w2.id', 't.to_wallet_id')
    .select(
      't.id',
      't.user_id',
      't.wallet_id',
      'w.label as wallet_label',
      't.to_wallet_id',
      'w2.label as to_wallet_label',
      't.type',
      't.amount',
      't.transfer_fee',
      't.category',
      't.note',
      't.image_url',
      't.date',
      't.is_adjustment',
      't.recurring_rule_id',
      't.created_at',
      't.updated_at',
    )
}

function applyTxFilters(query, userId, filters = {}) {
  query.where('t.user_id', userId)

  if (filters.wallet_id) {
    query.where(function () {
      this.where('t.wallet_id', filters.wallet_id).orWhere('t.to_wallet_id', filters.wallet_id)
    })
  }

  if (filters.category) {
    query.whereRaw('LOWER(t.category) = ?', [filters.category.trim().toLowerCase()])
  }

  if (filters.type && TRANSACTION_TYPES.includes(filters.type)) {
    query.where('t.type', filters.type)
  }

  if (filters.date_from) {
    query.where('t.date', '>=', filters.date_from)
  }

  if (filters.date_to) {
    query.where('t.date', '<=', filters.date_to)
  }

  if (filters.include_adjustments === false) {
    query.where('t.is_adjustment', false)
  }

  if (filters.search && filters.search.trim()) {
    const term = `%${filters.search.trim().toLowerCase()}%`
    query.whereRaw("(LOWER(COALESCE(t.note, '')) LIKE ? OR LOWER(t.category) LIKE ?)", [term, term])
  }

  return query
}

export async function listByUser(userId, filters = {}, db = getDB()) {
  const limit = Math.min(Math.max(Number(filters.limit) || 25, 1), 100)
  const offset = Math.max(Number(filters.offset) || 0, 0)

  const countRow = await applyTxFilters(db('transactions as t'), userId, filters)
    .count({ total: '*' })
    .first()

  const rows = await applyTxFilters(baseTxQuery(db), userId, filters)
    .orderBy([
      { column: 't.date', order: 'desc' },
      { column: 't.created_at', order: 'desc' },
    ])
    .limit(limit)
    .offset(offset)

  return {
    items: rows.map(hydrateTx),
    total: Number(countRow?.total || 0),
    limit,
    offset,
  }
}

export async function listAllForExport(userId, filters = {}, db = getDB()) {
  const rows = await applyTxFilters(baseTxQuery(db), userId, filters).orderBy([
    { column: 't.date', order: 'desc' },
    { column: 't.created_at', order: 'desc' },
  ])
  return rows.map(hydrateTx)
}

export async function findByIdForUser(id, userId, db = getDB()) {
  const row = await baseTxQuery(db).where({ 't.id': id, 't.user_id': userId }).first()
  return hydrateTx(row)
}

export async function createTransaction(
  {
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
  },
  db = getDB(),
) {
  const id = crypto.randomUUID()
  const now = nowIso()

  await db('transactions').insert({
    id,
    user_id: userId,
    wallet_id: walletId,
    to_wallet_id: type === 'transfer' ? toWalletId : null,
    type,
    amount,
    transfer_fee: type === 'transfer' ? Number(transferFee || 0) : 0,
    category,
    note,
    image_url: imageUrl,
    date,
    is_adjustment: Boolean(isAdjustment),
    recurring_rule_id: recurringRuleId,
    created_at: now,
    updated_at: now,
  })

  return findByIdForUser(id, userId, db)
}

export async function updateTransaction(id, userId, updates, db = getDB()) {
  const allowed = [
    'wallet_id',
    'to_wallet_id',
    'type',
    'amount',
    'transfer_fee',
    'category',
    'note',
    'date',
  ]
  const patch = {}
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      patch[key] = updates[key]
    }
  }

  if (Object.keys(patch).length === 0) {
    return findByIdForUser(id, userId, db)
  }

  patch.updated_at = nowIso()

  const changed = await db('transactions').where({ id, user_id: userId }).update(patch)
  if (changed === 0) return null
  return findByIdForUser(id, userId, db)
}

export async function deleteTransaction(id, userId, db = getDB()) {
  const existing = await findByIdForUser(id, userId, db)
  if (!existing) return null
  await db('transactions').where({ id, user_id: userId }).del()
  return existing
}

export async function listCategoriesForUser(userId, db = getDB()) {
  const rows = await db('transactions')
    .distinct('category')
    .where({ user_id: userId })
    .whereNot({ type: 'transfer' })
    .orderBy('category', 'asc')
  return rows.map((row) => row.category)
}

export async function findByImageUrlForUser(imageUrl, userId, db = getDB()) {
  return (
    (await db('transactions')
      .select('id', 'image_url')
      .where({ user_id: userId, image_url: imageUrl })
      .first()) || null
  )
}

export async function countByImageUrl(imageUrl, db = getDB()) {
  const row = await db('transactions')
    .where({ image_url: imageUrl })
    .count({ cnt: '*' })
    .first()
  return Number(row?.cnt || 0)
}

export async function getSummaryByUser(userId, filters = {}, db = getDB()) {
  const includeAdjustments = filters.include_adjustments !== false
  const rows = await applyTxFilters(
    db('transactions as t').select(
      't.id',
      't.wallet_id',
      't.to_wallet_id',
      't.type',
      't.amount',
      't.transfer_fee',
      't.category',
    ),
    userId,
    {
      wallet_id: filters.wallet_id,
      date_from: filters.date_from,
      date_to: filters.date_to,
      include_adjustments: includeAdjustments,
    },
  )

  const walletsQuery = db('wallets')
    .select('id', 'label')
    .where({ user_id: userId })
    .orderBy('label', 'asc')
  if (filters.wallet_id) {
    walletsQuery.where({ id: filters.wallet_id })
  }
  const wallets = await walletsQuery

  let totalIncome = 0
  let totalExpense = 0
  let totalTransferFees = 0
  let transferVolume = 0

  const catMap = new Map()
  const walletMap = new Map(
    wallets.map((w) => [
      w.id,
      {
        wallet_id: w.id,
        wallet_label: w.label,
        transaction_count: 0,
        total_income: 0,
        total_expense: 0,
        net: 0,
      },
    ]),
  )

  const addCat = (category, type, amount) => {
    const key = `${type}::${category.toLowerCase()}`
    const existing = catMap.get(key)
    if (existing) {
      existing.total_amount += amount
      existing.transaction_count += 1
    } else {
      catMap.set(key, {
        category,
        type,
        transaction_count: 1,
        total_amount: amount,
      })
    }
  }

  for (const row of rows) {
    const amount = Number(row.amount || 0)
    const fee = Number(row.transfer_fee || 0)

    if (row.type === 'income') {
      totalIncome += amount
      addCat(row.category, 'income', amount)
      const w = walletMap.get(row.wallet_id)
      if (w) {
        w.transaction_count += 1
        w.total_income += amount
        w.net += amount
      }
    } else if (row.type === 'expense') {
      totalExpense += amount
      addCat(row.category, 'expense', amount)
      const w = walletMap.get(row.wallet_id)
      if (w) {
        w.transaction_count += 1
        w.total_expense += amount
        w.net -= amount
      }
    } else if (row.type === 'transfer') {
      transferVolume += amount
      const feeApplies = !filters.wallet_id || row.wallet_id === filters.wallet_id
      if (fee > 0 && feeApplies) {
        totalExpense += fee
        totalTransferFees += fee
        addCat('Transfer Fee', 'expense', fee)
      }
      const src = walletMap.get(row.wallet_id)
      if (src) {
        src.transaction_count += 1
        src.total_expense += fee
        src.net -= amount + fee
      }
      const dst = row.to_wallet_id ? walletMap.get(row.to_wallet_id) : null
      if (dst) {
        dst.transaction_count += 1
        dst.net += amount
      }
    }
  }

  const byCategory = Array.from(catMap.values()).sort((a, b) => b.total_amount - a.total_amount)
  const byWallet = Array.from(walletMap.values())

  return {
    transaction_count: rows.length,
    total_income: Math.round(totalIncome * 10000) / 10000,
    total_expense: Math.round(totalExpense * 10000) / 10000,
    total_transfer_fees: Math.round(totalTransferFees * 10000) / 10000,
    transfer_volume: Math.round(transferVolume * 10000) / 10000,
    net: Math.round((totalIncome - totalExpense) * 10000) / 10000,
    by_category: byCategory,
    by_wallet: byWallet,
  }
}

export async function getMonthlyTrendByUser(
  userId,
  { months = 6, wallet_id, include_adjustments = true, endMonth } = {},
  db = getDB(),
) {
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

  const rows = await applyTxFilters(
    db('transactions as t').select('t.date', 't.type', 't.amount', 't.transfer_fee', 't.wallet_id'),
    userId,
    {
      wallet_id,
      date_from: dateFrom,
      date_to: dateTo,
      include_adjustments,
    },
  )

  const byMonth = new Map(
    monthKeys.map((month) => [
      month,
      { month, total_income: 0, total_expense: 0, net: 0, transfer_volume: 0 },
    ]),
  )

  for (const row of rows) {
    const bucket = byMonth.get(String(row.date || '').slice(0, 7))
    if (!bucket) continue
    const amount = Number(row.amount || 0)
    const fee = Number(row.transfer_fee || 0)

    if (row.type === 'income') {
      bucket.total_income += amount
    } else if (row.type === 'expense') {
      bucket.total_expense += amount
    } else if (row.type === 'transfer') {
      bucket.transfer_volume += amount
      const feeApplies = !wallet_id || row.wallet_id === wallet_id
      if (fee > 0 && feeApplies) {
        bucket.total_expense += fee
      }
    }
  }

  return monthKeys.map((month) => {
    const b = byMonth.get(month)
    return {
      month,
      total_income: Math.round(b.total_income * 10000) / 10000,
      total_expense: Math.round(b.total_expense * 10000) / 10000,
      net: Math.round((b.total_income - b.total_expense) * 10000) / 10000,
      transfer_volume: Math.round(b.transfer_volume * 10000) / 10000,
    }
  })
}
