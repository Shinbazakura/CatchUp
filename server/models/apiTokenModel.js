import crypto from 'crypto'
import { TOKEN_SCOPES } from '../config/constants.js'
import { getDB, nowIso } from '../config/db.js'

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex')
}

export async function listByUser(userId, db = getDB()) {
  return db('api_tokens')
    .select('id', 'label', 'token_prefix', 'scope', 'created_at', 'last_used_at')
    .where({ user_id: userId })
    .orderBy('created_at', 'desc')
}

export async function createToken({ userId, label, scope = 'read_only' }, db = getDB()) {
  const id = crypto.randomUUID()
  const rawToken = `cu_${crypto.randomBytes(24).toString('hex')}`
  const tokenHash = hashToken(rawToken)
  const tokenPrefix = rawToken.slice(0, 11)
  const safeScope = TOKEN_SCOPES.includes(scope) ? scope : 'read_only'
  const now = nowIso()

  await db('api_tokens').insert({
    id,
    user_id: userId,
    label,
    token_hash: tokenHash,
    token_prefix: tokenPrefix,
    scope: safeScope,
    created_at: now,
    last_used_at: null,
  })

  const record = await db('api_tokens')
    .select('id', 'label', 'token_prefix', 'scope', 'created_at', 'last_used_at')
    .where({ id })
    .first()

  return { token: record, rawToken }
}

export async function findUserByRawToken(rawToken, db = getDB()) {
  if (!rawToken || typeof rawToken !== 'string') return null
  const tokenHash = hashToken(rawToken.trim())

  const row = await db('api_tokens as t')
    .join('users as u', 'u.id', 't.user_id')
    .select(
      't.id as token_id',
      't.label as token_label',
      't.scope as token_scope',
      'u.id as user_id',
      'u.username as username',
    )
    .where('t.token_hash', tokenHash)
    .first()

  if (!row) return null

  await db('api_tokens').where({ id: row.token_id }).update({ last_used_at: nowIso() })

  return {
    tokenId: row.token_id,
    tokenLabel: row.token_label,
    scope: row.token_scope || 'read_only',
    user: {
      id: row.user_id,
      username: row.username,
    },
  }
}

export async function revokeToken(id, userId, db = getDB()) {
  const deleted = await db('api_tokens').where({ id, user_id: userId }).del()
  return deleted > 0
}
