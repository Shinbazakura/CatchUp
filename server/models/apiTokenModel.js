import crypto from 'crypto'
import { TOKEN_SCOPES } from '../config/constants.js'
import { getDB } from '../config/db.js'

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex')
}

export function listByUser(userId) {
  const db = getDB()
  return db
    .prepare(
      `
      SELECT id, label, token_prefix, scope, created_at, last_used_at
      FROM api_tokens
      WHERE user_id = ?
      ORDER BY created_at DESC
      `,
    )
    .all(userId)
}

export function createToken({ userId, label, scope = 'read_only' }) {
  const db = getDB()
  const id = crypto.randomUUID()
  const rawToken = `cu_${crypto.randomBytes(24).toString('hex')}`
  const tokenHash = hashToken(rawToken)
  const tokenPrefix = rawToken.slice(0, 11)
  const safeScope = TOKEN_SCOPES.includes(scope) ? scope : 'read_only'

  db.prepare(
    `
    INSERT INTO api_tokens (id, user_id, label, token_hash, token_prefix, scope)
    VALUES (?, ?, ?, ?, ?, ?)
    `,
  ).run(id, userId, label, tokenHash, tokenPrefix, safeScope)

  const record = db
    .prepare(
      'SELECT id, label, token_prefix, scope, created_at, last_used_at FROM api_tokens WHERE id = ?',
    )
    .get(id)

  return { token: record, rawToken }
}

export function findUserByRawToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null
  const db = getDB()
  const tokenHash = hashToken(rawToken.trim())

  const row = db
    .prepare(
      `
      SELECT
        t.id AS token_id,
        t.label AS token_label,
        t.scope AS token_scope,
        u.id AS user_id,
        u.username AS username
      FROM api_tokens t
      JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?
      `,
    )
    .get(tokenHash)

  if (!row) return null

  db.prepare("UPDATE api_tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.token_id)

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

export function revokeToken(id, userId) {
  const db = getDB()
  const res = db
    .prepare('DELETE FROM api_tokens WHERE id = ? AND user_id = ?')
    .run(id, userId)
  return res.changes > 0
}
