import crypto from 'crypto'
import { INBOX_SOURCES } from '../config/constants.js'
import { getDB, nowIso } from '../config/db.js'

function safeJsonParse(raw) {
  if (!raw) return null
  if (typeof raw === 'object') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function hydrateRow(row) {
  if (!row) return null
  return {
    id: row.id,
    user_id: row.user_id,
    source: row.source,
    image_url: row.image_url ?? null,
    llm_result: safeJsonParse(row.llm_result),
    draft_payload: safeJsonParse(row.draft_payload),
    source_metadata: safeJsonParse(row.source_metadata),
    recurring_rule_id: row.recurring_rule_id ?? null,
    status: row.status,
    confirmed_transaction_id: row.confirmed_transaction_id ?? null,
    processing_locked_at: row.processing_locked_at ?? null,
    locked_by: row.locked_by ?? null,
    created_at: row.created_at,
  }
}

const INBOX_COLUMNS = [
  'id',
  'user_id',
  'source',
  'image_url',
  'llm_result',
  'draft_payload',
  'source_metadata',
  'recurring_rule_id',
  'status',
  'confirmed_transaction_id',
  'processing_locked_at',
  'locked_by',
  'created_at',
]

export async function createInboxItem(
  {
    userId,
    source = 'photo',
    imageUrl = null,
    llmResult = null,
    draftPayload = null,
    sourceMetadata = null,
    recurringRuleId = null,
  },
  db = getDB(),
) {
  const id = crypto.randomUUID()
  await db('review_inbox').insert({
    id,
    user_id: userId,
    source,
    image_url: imageUrl,
    llm_result: llmResult ? JSON.stringify(llmResult) : null,
    draft_payload: draftPayload ? JSON.stringify(draftPayload) : null,
    source_metadata: sourceMetadata ? JSON.stringify(sourceMetadata) : null,
    recurring_rule_id: recurringRuleId,
    status: 'pending',
    processing_locked_at: null,
    locked_by: null,
    created_at: nowIso(),
  })

  return findById(id, db)
}

export async function createBacklogItem(args, db = getDB()) {
  return createInboxItem({ source: 'photo', ...args }, db)
}

export async function findById(id, db = getDB()) {
  const row = await db('review_inbox').select(INBOX_COLUMNS).where({ id }).first()
  return hydrateRow(row)
}

export async function findByIdForUser(id, userId, db = getDB()) {
  const row = await db('review_inbox').select(INBOX_COLUMNS).where({ id, user_id: userId }).first()
  return hydrateRow(row)
}

export async function listByUser(userId, { status = 'pending', source = 'all' } = {}, db = getDB()) {
  const query = db('review_inbox').select(INBOX_COLUMNS).where({ user_id: userId })

  if (status && status !== 'all') {
    query.where({ status })
  }

  if (source && source !== 'all' && INBOX_SOURCES.includes(source)) {
    query.where({ source })
  }

  const rows = await query.orderBy('created_at', 'desc')
  return rows.map(hydrateRow)
}

export async function countPendingByUser(userId, db = getDB()) {
  const row = await db('review_inbox')
    .where({ user_id: userId, status: 'pending' })
    .count({ cnt: '*' })
    .first()
  return Number(row?.cnt || 0)
}

export async function getOldestPendingCreatedAt(userId, db = getDB()) {
  const row = await db('review_inbox')
    .where({ user_id: userId, status: 'pending' })
    .min({ oldest: 'created_at' })
    .first()
  return row?.oldest || null
}

export async function listUsersWithPendingItems(db = getDB()) {
  const rows = await db('review_inbox')
    .select('user_id')
    .count({ pending_count: '*' })
    .min({ oldest_created_at: 'created_at' })
    .where({ status: 'pending' })
    .groupBy('user_id')

  return rows.map((r) => ({
    user_id: r.user_id,
    pending_count: Number(r.pending_count || 0),
    oldest_created_at: r.oldest_created_at,
  }))
}

export async function updateLlmResult(id, llmResult, { clearLease = false } = {}, db = getDB()) {
  const patch = {
    llm_result: llmResult ? JSON.stringify(llmResult) : null,
  }
  if (clearLease) {
    patch.processing_locked_at = null
    patch.locked_by = null
  }
  await db('review_inbox').where({ id }).update(patch)
  return findById(id, db)
}

export async function claimForProcessing(id, instanceId, staleCutoffIso, db = getDB()) {
  const now = nowIso()
  const updated = await db('review_inbox')
    .where({ id, status: 'pending' })
    .whereNotNull('image_url')
    .where(function () {
      this.whereNull('processing_locked_at').orWhere('processing_locked_at', '<=', staleCutoffIso)
    })
    .update({
      processing_locked_at: now,
      locked_by: instanceId,
    })

  return updated === 1
}

export async function markConfirmed(id, userId, transactionId, db = getDB()) {
  const changed = await db('review_inbox')
    .where({ id, user_id: userId, status: 'pending' })
    .update({
      status: 'confirmed',
      confirmed_transaction_id: transactionId,
      processing_locked_at: null,
      locked_by: null,
    })
  if (changed === 0) return null
  return findByIdForUser(id, userId, db)
}

export async function markDiscarded(id, userId, db = getDB()) {
  const changed = await db('review_inbox')
    .where({ id, user_id: userId, status: 'pending' })
    .update({
      status: 'discarded',
      processing_locked_at: null,
      locked_by: null,
    })
  if (changed === 0) return null
  return findByIdForUser(id, userId, db)
}

export async function findByImageUrlForUser(imageUrl, userId, db = getDB()) {
  return (
    (await db('review_inbox')
      .select('id', 'image_url')
      .where({ user_id: userId, image_url: imageUrl })
      .first()) || null
  )
}

export async function countActiveByImageUrl(imageUrl, db = getDB()) {
  const row = await db('review_inbox')
    .where({ image_url: imageUrl, status: 'pending' })
    .count({ cnt: '*' })
    .first()
  return Number(row?.cnt || 0)
}

export async function recoverStuckProcessing(staleCutoffIso = null, db = getDB()) {
  const query = db('review_inbox')
    .select('id', 'llm_result', 'processing_locked_at')
    .where({ status: 'pending' })
    .whereNotNull('llm_result')

  const rows = await query
  let recovered = 0

  for (const row of rows) {
    const parsed = safeJsonParse(row.llm_result)
    if (!parsed || parsed.parse_status !== 'processing') continue

    // If a staleCutoffIso is provided, only recover items whose lease expired (or have no lease)
    if (staleCutoffIso && row.processing_locked_at && row.processing_locked_at > staleCutoffIso) {
      continue
    }

    const failed = {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: staleCutoffIso
        ? 'Receipt parsing lease expired — tap Retry'
        : 'Interrupted by server restart — tap Retry',
    }

    await db('review_inbox')
      .where({ id: row.id })
      .update({
        llm_result: JSON.stringify(failed),
        processing_locked_at: null,
        locked_by: null,
      })
    recovered++
  }

  return recovered
}
