import crypto from 'crypto'
import { INBOX_SOURCES } from '../config/constants.js'
import { getDB } from '../config/db.js'

function safeJsonParse(raw) {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function hydrateRow(row) {
  if (!row) return null
  return {
    ...row,
    llm_result: safeJsonParse(row.llm_result),
    draft_payload: safeJsonParse(row.draft_payload),
    source_metadata: safeJsonParse(row.source_metadata),
  }
}

const INBOX_COLUMNS = `
  id, user_id, source, image_url, llm_result, draft_payload,
  source_metadata, recurring_rule_id, status, confirmed_transaction_id, created_at
`

export function createInboxItem({
  userId,
  source = 'photo',
  imageUrl = null,
  llmResult = null,
  draftPayload = null,
  sourceMetadata = null,
  recurringRuleId = null,
}) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare(
    `
    INSERT INTO review_inbox (
      id, user_id, source, image_url, llm_result, draft_payload,
      source_metadata, recurring_rule_id, status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
    `,
  ).run(
    id,
    userId,
    source,
    imageUrl,
    llmResult ? JSON.stringify(llmResult) : null,
    draftPayload ? JSON.stringify(draftPayload) : null,
    sourceMetadata ? JSON.stringify(sourceMetadata) : null,
    recurringRuleId,
  )

  return findById(id)
}

export function createBacklogItem(args) {
  return createInboxItem({ source: 'photo', ...args })
}

export function findById(id) {
  const db = getDB()
  const row = db.prepare(`SELECT ${INBOX_COLUMNS} FROM review_inbox WHERE id = ?`).get(id)
  return hydrateRow(row)
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  const row = db
    .prepare(`SELECT ${INBOX_COLUMNS} FROM review_inbox WHERE id = ? AND user_id = ?`)
    .get(id, userId)
  return hydrateRow(row)
}

export function listByUser(userId, { status = 'pending', source = 'all' } = {}) {
  const db = getDB()
  const conditions = ['user_id = ?']
  const params = [userId]

  if (status && status !== 'all') {
    conditions.push('status = ?')
    params.push(status)
  }

  if (source && source !== 'all' && INBOX_SOURCES.includes(source)) {
    conditions.push('source = ?')
    params.push(source)
  }

  const rows = db
    .prepare(
      `
      SELECT ${INBOX_COLUMNS}
      FROM review_inbox
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
      `,
    )
    .all(...params)

  return rows.map(hydrateRow)
}

export function countPendingByUser(userId) {
  const db = getDB()
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM review_inbox WHERE user_id = ? AND status = 'pending'")
    .get(userId)
  return row.cnt
}

export function getOldestPendingCreatedAt(userId) {
  const db = getDB()
  const row = db
    .prepare(
      "SELECT MIN(created_at) AS oldest FROM review_inbox WHERE user_id = ? AND status = 'pending'",
    )
    .get(userId)
  return row?.oldest || null
}

export function listUsersWithPendingItems() {
  const db = getDB()
  return db
    .prepare(
      `
      SELECT
        user_id,
        COUNT(*) AS pending_count,
        MIN(created_at) AS oldest_created_at
      FROM review_inbox
      WHERE status = 'pending'
      GROUP BY user_id
      `,
    )
    .all()
}

export function updateLlmResult(id, llmResult) {
  const db = getDB()
  const serialized = llmResult ? JSON.stringify(llmResult) : null
  db.prepare('UPDATE review_inbox SET llm_result = ? WHERE id = ?').run(serialized, id)
  return findById(id)
}

export function markConfirmed(id, userId, transactionId) {
  const db = getDB()
  const res = db
    .prepare(
      `
      UPDATE review_inbox
      SET status = 'confirmed', confirmed_transaction_id = ?
      WHERE id = ? AND user_id = ? AND status = 'pending'
      `,
    )
    .run(transactionId, id, userId)
  if (res.changes === 0) return null
  return findByIdForUser(id, userId)
}

export function markDiscarded(id, userId) {
  const db = getDB()
  const res = db
    .prepare(
      `
      UPDATE review_inbox
      SET status = 'discarded'
      WHERE id = ? AND user_id = ? AND status = 'pending'
      `,
    )
    .run(id, userId)
  if (res.changes === 0) return null
  return findByIdForUser(id, userId)
}

export function findByImageUrlForUser(imageUrl, userId) {
  const db = getDB()
  return db
    .prepare('SELECT id, image_url FROM review_inbox WHERE user_id = ? AND image_url = ? LIMIT 1')
    .get(userId, imageUrl)
}

export function countActiveByImageUrl(imageUrl) {
  const db = getDB()
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM review_inbox WHERE image_url = ? AND status = 'pending'")
    .get(imageUrl)
  return row.cnt
}

export function recoverStuckProcessing() {
  const db = getDB()
  const rows = db
    .prepare(
      "SELECT id, llm_result FROM review_inbox WHERE status = 'pending' AND llm_result IS NOT NULL",
    )
    .all()

  let recovered = 0
  const updateStmt = db.prepare('UPDATE review_inbox SET llm_result = ? WHERE id = ?')

  for (const row of rows) {
    const parsed = safeJsonParse(row.llm_result)
    if (parsed && parsed.parse_status === 'processing') {
      const failed = {
        parse_status: 'failed',
        confidence: null,
        extracted: null,
        error: 'Interrupted by server restart — tap Retry',
      }
      updateStmt.run(JSON.stringify(failed), row.id)
      recovered++
    }
  }
  return recovered
}
