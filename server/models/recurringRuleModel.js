import crypto from 'crypto'
import { getDB } from '../config/db.js'

const RULE_SELECT_SQL = `
  SELECT
    r.id,
    r.user_id,
    r.wallet_id,
    w.label AS wallet_label,
    r.to_wallet_id,
    w2.label AS to_wallet_label,
    r.type,
    r.amount,
    r.transfer_fee,
    r.category,
    r.note,
    r.cadence,
    r.anchor_day,
    r.next_run_date,
    r.end_date,
    r.execution_mode,
    r.is_active,
    r.last_run_at,
    r.created_at,
    r.updated_at
  FROM recurring_rules r
  JOIN wallets w ON w.id = r.wallet_id
  LEFT JOIN wallets w2 ON w2.id = r.to_wallet_id
`

function hydrateRule(row) {
  if (!row) return null
  return {
    ...row,
    transfer_fee: Number(row.transfer_fee || 0),
    is_active: Boolean(row.is_active),
  }
}

export function listByUser(userId) {
  const db = getDB()
  return db
    .prepare(
      `
      ${RULE_SELECT_SQL}
      WHERE r.user_id = ?
      ORDER BY r.is_active DESC, r.next_run_date ASC, r.created_at DESC
      `,
    )
    .all(userId)
    .map(hydrateRule)
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  const row = db.prepare(`${RULE_SELECT_SQL} WHERE r.id = ? AND r.user_id = ?`).get(id, userId)
  return hydrateRule(row)
}

export function createRule({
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
}) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare(
    `
    INSERT INTO recurring_rules (
      id, user_id, wallet_id, to_wallet_id, type, amount, transfer_fee,
      category, note, cadence, anchor_day, next_run_date, end_date,
      execution_mode, is_active
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    cadence,
    anchorDay,
    nextRunDate,
    endDate,
    executionMode,
    isActive ? 1 : 0,
  )

  return findByIdForUser(id, userId)
}

export function updateRule(id, userId, updates) {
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
    cadence: 'cadence',
    anchor_day: 'anchor_day',
    next_run_date: 'next_run_date',
    end_date: 'end_date',
    execution_mode: 'execution_mode',
    is_active: 'is_active',
  }

  for (const [key, col] of Object.entries(allowed)) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      sets.push(`${col} = ?`)
      params.push(key === 'is_active' ? (updates[key] ? 1 : 0) : updates[key])
    }
  }

  if (sets.length === 0) return findByIdForUser(id, userId)

  sets.push("updated_at = datetime('now')")
  params.push(id, userId)

  const res = db
    .prepare(`UPDATE recurring_rules SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`)
    .run(...params)
  if (res.changes === 0) return null
  return findByIdForUser(id, userId)
}

export function deleteRule(id, userId) {
  const db = getDB()
  const res = db
    .prepare('DELETE FROM recurring_rules WHERE id = ? AND user_id = ?')
    .run(id, userId)
  return res.changes > 0
}

export function findDueRules(todayDateStr, userId = null) {
  const db = getDB()
  if (userId) {
    return db
      .prepare(
        `
        ${RULE_SELECT_SQL}
        WHERE r.is_active = 1 AND r.user_id = ? AND r.next_run_date <= ?
        ORDER BY r.next_run_date ASC
        `,
      )
      .all(userId, todayDateStr)
      .map(hydrateRule)
  }

  return db
    .prepare(
      `
      ${RULE_SELECT_SQL}
      WHERE r.is_active = 1 AND r.next_run_date <= ?
      ORDER BY r.next_run_date ASC
      `,
    )
    .all(todayDateStr)
    .map(hydrateRule)
}

export function markRuleAdvanced(id, { nextRunDate, isActive }) {
  const db = getDB()
  db.prepare(
    `
    UPDATE recurring_rules
    SET next_run_date = ?, is_active = ?, last_run_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
    `,
  ).run(nextRunDate, isActive ? 1 : 0, id)
}
