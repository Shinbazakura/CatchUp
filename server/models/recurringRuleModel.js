import crypto from 'crypto'
import { getDB, nowIso } from '../config/db.js'

function hydrateRule(row) {
  if (!row) return null
  return {
    id: row.id,
    user_id: row.user_id,
    wallet_id: row.wallet_id,
    wallet_label: row.wallet_label,
    to_wallet_id: row.to_wallet_id ?? null,
    to_wallet_label: row.to_wallet_label ?? null,
    type: row.type,
    amount: Number(row.amount || 0),
    transfer_fee: Number(row.transfer_fee || 0),
    category: row.category,
    note: row.note ?? null,
    cadence: row.cadence,
    anchor_day: Number(row.anchor_day || 1),
    next_run_date: row.next_run_date,
    end_date: row.end_date ?? null,
    execution_mode: row.execution_mode,
    is_active: Boolean(row.is_active),
    last_run_at: row.last_run_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function baseRuleQuery(db) {
  return db('recurring_rules as r')
    .join('wallets as w', 'w.id', 'r.wallet_id')
    .leftJoin('wallets as w2', 'w2.id', 'r.to_wallet_id')
    .select(
      'r.id',
      'r.user_id',
      'r.wallet_id',
      'w.label as wallet_label',
      'r.to_wallet_id',
      'w2.label as to_wallet_label',
      'r.type',
      'r.amount',
      'r.transfer_fee',
      'r.category',
      'r.note',
      'r.cadence',
      'r.anchor_day',
      'r.next_run_date',
      'r.end_date',
      'r.execution_mode',
      'r.is_active',
      'r.last_run_at',
      'r.created_at',
      'r.updated_at',
    )
}

export async function listByUser(userId, db = getDB()) {
  const rows = await baseRuleQuery(db)
    .where('r.user_id', userId)
    .orderBy([
      { column: 'r.is_active', order: 'desc' },
      { column: 'r.next_run_date', order: 'asc' },
      { column: 'r.created_at', order: 'desc' },
    ])
  return rows.map(hydrateRule)
}

export async function findByIdForUser(id, userId, db = getDB()) {
  const row = await baseRuleQuery(db).where({ 'r.id': id, 'r.user_id': userId }).first()
  return hydrateRule(row)
}

export async function createRule(
  {
    userId,
    walletId,
    toWalletId = null,
    type,
    amount,
    transferFee = 0,
    category,
    note = null,
    cadence,
    anchorDay,
    nextRunDate,
    endDate = null,
    executionMode = 'queue_inbox',
    isActive = true,
  },
  db = getDB(),
) {
  const id = crypto.randomUUID()
  const now = nowIso()

  await db('recurring_rules').insert({
    id,
    user_id: userId,
    wallet_id: walletId,
    to_wallet_id: type === 'transfer' ? toWalletId : null,
    type,
    amount,
    transfer_fee: type === 'transfer' ? Number(transferFee || 0) : 0,
    category,
    note,
    cadence,
    anchor_day: anchorDay,
    next_run_date: nextRunDate,
    end_date: endDate,
    execution_mode: executionMode,
    is_active: Boolean(isActive),
    last_run_at: null,
    created_at: now,
    updated_at: now,
  })

  return findByIdForUser(id, userId, db)
}

export async function updateRule(id, userId, updates, db = getDB()) {
  const allowed = [
    'wallet_id',
    'to_wallet_id',
    'type',
    'amount',
    'transfer_fee',
    'category',
    'note',
    'cadence',
    'anchor_day',
    'next_run_date',
    'end_date',
    'execution_mode',
    'is_active',
  ]
  const patch = {}
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      patch[key] = key === 'is_active' ? Boolean(updates[key]) : updates[key]
    }
  }

  if (Object.keys(patch).length === 0) return findByIdForUser(id, userId, db)

  patch.updated_at = nowIso()
  const changed = await db('recurring_rules').where({ id, user_id: userId }).update(patch)
  if (changed === 0) return null
  return findByIdForUser(id, userId, db)
}

export async function deleteRule(id, userId, db = getDB()) {
  const deleted = await db('recurring_rules').where({ id, user_id: userId }).del()
  return deleted > 0
}

export async function findDueRules(todayDateStr, userId = null, db = getDB()) {
  const query = baseRuleQuery(db)
    .where('r.is_active', true)
    .where('r.next_run_date', '<=', todayDateStr)

  if (userId) {
    query.where('r.user_id', userId)
  }

  const rows = await query.orderBy('r.next_run_date', 'asc')
  return rows.map(hydrateRule)
}

export async function markRuleAdvanced(id, { nextRunDate, isActive }, db = getDB()) {
  const now = nowIso()
  await db('recurring_rules').where({ id }).update({
    next_run_date: nextRunDate,
    is_active: Boolean(isActive),
    last_run_at: now,
    updated_at: now,
  })
}
