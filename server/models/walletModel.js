import crypto from 'crypto'
import { getDB, nowIso } from '../config/db.js'

async function hydrateWallets(wallets, userId, db) {
  if (wallets.length === 0) return []

  const [sourceStats, destStats, recurringRows] = await Promise.all([
    db('transactions')
      .select('wallet_id', 'type')
      .count({ cnt: '*' })
      .sum({ total_amount: 'amount' })
      .sum({ total_fee: 'transfer_fee' })
      .where({ user_id: userId })
      .groupBy('wallet_id', 'type'),
    db('transactions')
      .select('to_wallet_id')
      .count({ cnt: '*' })
      .sum({ total_amount: 'amount' })
      .where({ user_id: userId, type: 'transfer' })
      .whereNotNull('to_wallet_id')
      .groupBy('to_wallet_id'),
    db('recurring_rules').select('wallet_id', 'to_wallet_id').where({ user_id: userId }),
  ])

  const balanceDelta = new Map()
  const txCount = new Map()
  const recCount = new Map()

  for (const row of sourceStats) {
    const id = row.wallet_id
    const cnt = Number(row.cnt || 0)
    const amt = Number(row.total_amount || 0)
    const fee = Number(row.total_fee || 0)

    txCount.set(id, (txCount.get(id) || 0) + cnt)
    if (row.type === 'income') {
      balanceDelta.set(id, (balanceDelta.get(id) || 0) + amt)
    } else if (row.type === 'expense') {
      balanceDelta.set(id, (balanceDelta.get(id) || 0) - amt)
    } else if (row.type === 'transfer') {
      balanceDelta.set(id, (balanceDelta.get(id) || 0) - (amt + fee))
    }
  }

  for (const row of destStats) {
    const id = row.to_wallet_id
    const cnt = Number(row.cnt || 0)
    const amt = Number(row.total_amount || 0)
    txCount.set(id, (txCount.get(id) || 0) + cnt)
    balanceDelta.set(id, (balanceDelta.get(id) || 0) + amt)
  }

  for (const r of recurringRows) {
    recCount.set(r.wallet_id, (recCount.get(r.wallet_id) || 0) + 1)
    if (r.to_wallet_id && r.to_wallet_id !== r.wallet_id) {
      recCount.set(r.to_wallet_id, (recCount.get(r.to_wallet_id) || 0) + 1)
    }
  }

  return wallets.map((w) => {
    const initial = Number(w.initial_balance || 0)
    const delta = balanceDelta.get(w.id) || 0
    return {
      id: w.id,
      user_id: w.user_id,
      label: w.label,
      initial_balance: initial,
      created_at: w.created_at,
      transaction_count: txCount.get(w.id) || 0,
      recurring_count: recCount.get(w.id) || 0,
      balance: Math.round((initial + delta) * 10000) / 10000,
    }
  })
}

export async function listByUser(userId, db = getDB()) {
  const rows = await db('wallets')
    .select('id', 'user_id', 'label', 'initial_balance', 'created_at')
    .where({ user_id: userId })
    .orderBy([
      { column: 'created_at', order: 'asc' },
      { column: 'label', order: 'asc' },
    ])
  return hydrateWallets(rows, userId, db)
}

export async function findByIdForUser(id, userId, db = getDB()) {
  const row = await db('wallets')
    .select('id', 'user_id', 'label', 'initial_balance', 'created_at')
    .where({ id, user_id: userId })
    .first()
  if (!row) return null
  const [hydrated] = await hydrateWallets([row], userId, db)
  return hydrated
}

export async function findByLabelForUser(label, userId, excludeId = null, db = getDB()) {
  const query = db('wallets')
    .select('id', 'label')
    .where({ user_id: userId })
    .whereRaw('LOWER(label) = ?', [label.trim().toLowerCase()])

  if (excludeId) {
    query.whereNot({ id: excludeId })
  }
  return (await query.first()) || null
}

export async function createWallet({ userId, label, initialBalance = 0 }, db = getDB()) {
  const id = crypto.randomUUID()
  await db('wallets').insert({
    id,
    user_id: userId,
    label,
    initial_balance: initialBalance,
    created_at: nowIso(),
  })
  return findByIdForUser(id, userId, db)
}

export async function updateWallet(id, userId, { label, initial_balance }, db = getDB()) {
  const updates = {}
  if (label !== undefined) updates.label = label
  if (initial_balance !== undefined) updates.initial_balance = initial_balance

  if (Object.keys(updates).length === 0) {
    return findByIdForUser(id, userId, db)
  }

  const changed = await db('wallets').where({ id, user_id: userId }).update(updates)
  if (changed === 0) return null
  return findByIdForUser(id, userId, db)
}

export async function renameWallet(id, userId, label, db = getDB()) {
  return updateWallet(id, userId, { label }, db)
}

export async function deleteWallet(id, userId, db = getDB()) {
  const deleted = await db('wallets').where({ id, user_id: userId }).del()
  return deleted > 0
}
