import crypto from 'crypto'
import { getDB } from '../config/db.js'

function hydrateRow(row) {
  if (!row) return null
  let parsed = null
  if (row.llm_result) {
    try {
      parsed = JSON.parse(row.llm_result)
    } catch {
      parsed = null
    }
  }
  return {
    ...row,
    llm_result: parsed,
  }
}

export function createBacklogItem({ userId, imageUrl, llmResult }) {
  const db = getDB()
  const id = crypto.randomUUID()
  const serialized = llmResult ? JSON.stringify(llmResult) : null
  db.prepare(
    `
    INSERT INTO photo_backlog (id, user_id, image_url, llm_result, status)
    VALUES (?, ?, ?, ?, 'pending')
    `,
  ).run(id, userId, imageUrl, serialized)

  return findById(id)
}

export function findById(id) {
  const db = getDB()
  const row = db
    .prepare(
      `
      SELECT id, user_id, image_url, llm_result, status, confirmed_transaction_id, created_at
      FROM photo_backlog
      WHERE id = ?
      `,
    )
    .get(id)
  return hydrateRow(row)
}

export function findByIdForUser(id, userId) {
  const db = getDB()
  const row = db
    .prepare(
      `
      SELECT id, user_id, image_url, llm_result, status, confirmed_transaction_id, created_at
      FROM photo_backlog
      WHERE id = ? AND user_id = ?
      `,
    )
    .get(id, userId)
  return hydrateRow(row)
}

export function listByUser(userId, { status = 'pending' } = {}) {
  const db = getDB()
  let rows
  if (status === 'all') {
    rows = db
      .prepare(
        `
        SELECT id, user_id, image_url, llm_result, status, confirmed_transaction_id, created_at
        FROM photo_backlog
        WHERE user_id = ?
        ORDER BY created_at DESC
        `,
      )
      .all(userId)
  } else {
    rows = db
      .prepare(
        `
        SELECT id, user_id, image_url, llm_result, status, confirmed_transaction_id, created_at
        FROM photo_backlog
        WHERE user_id = ? AND status = ?
        ORDER BY created_at DESC
        `,
      )
      .all(userId, status)
  }
  return rows.map(hydrateRow)
}

export function countPendingByUser(userId) {
  const db = getDB()
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM photo_backlog WHERE user_id = ? AND status = 'pending'")
    .get(userId)
  return row.cnt
}

export function updateLlmResult(id, llmResult) {
  const db = getDB()
  const serialized = llmResult ? JSON.stringify(llmResult) : null
  db.prepare('UPDATE photo_backlog SET llm_result = ? WHERE id = ?').run(serialized, id)
  return findById(id)
}

export function markConfirmed(id, userId, transactionId) {
  const db = getDB()
  const res = db
    .prepare(
      `
      UPDATE photo_backlog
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
      UPDATE photo_backlog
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
    .prepare('SELECT id, image_url FROM photo_backlog WHERE user_id = ? AND image_url = ? LIMIT 1')
    .get(userId, imageUrl)
}

export function countActiveByImageUrl(imageUrl) {
  const db = getDB()
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM photo_backlog WHERE image_url = ? AND status = 'pending'")
    .get(imageUrl)
  return row.cnt
}

export function recoverStuckProcessing() {
  const db = getDB()
  const rows = db
    .prepare("SELECT id, llm_result FROM photo_backlog WHERE status = 'pending'")
    .all()

  let recovered = 0
  const updateStmt = db.prepare('UPDATE photo_backlog SET llm_result = ? WHERE id = ?')

  for (const row of rows) {
    if (!row.llm_result) continue
    try {
      const parsed = JSON.parse(row.llm_result)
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
    } catch {
      // Ignore unparseable JSON
    }
  }
  return recovered
}
