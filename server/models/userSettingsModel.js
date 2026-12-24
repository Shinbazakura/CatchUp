import { getDB } from '../config/db.js'

export function getSettings(userId) {
  const db = getDB()
  return (
    db
      .prepare('SELECT user_id, last_nudge_sent_at, updated_at FROM user_settings WHERE user_id = ?')
      .get(userId) || { user_id: userId, last_nudge_sent_at: null, updated_at: null }
  )
}

export function updateLastNudgeSentAt(userId, isoTimestamp = new Date().toISOString()) {
  const db = getDB()
  db.prepare(
    `
    INSERT INTO user_settings (user_id, last_nudge_sent_at, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      last_nudge_sent_at = excluded.last_nudge_sent_at,
      updated_at = datetime('now')
    `,
  ).run(userId, isoTimestamp)
}
