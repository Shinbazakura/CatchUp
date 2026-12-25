import { getDB, nowIso } from '../config/db.js'

export async function getSettings(userId, db = getDB()) {
  return (
    (await db('user_settings')
      .select('user_id', 'last_nudge_sent_at', 'updated_at')
      .where({ user_id: userId })
      .first()) || { user_id: userId, last_nudge_sent_at: null, updated_at: null }
  )
}

export async function updateLastNudgeSentAt(userId, isoTimestamp = nowIso(), db = getDB()) {
  const now = nowIso()
  await db.transaction(async (trx) => {
    const existing = await trx('user_settings').select('user_id').where({ user_id: userId }).first()
    if (existing) {
      await trx('user_settings').where({ user_id: userId }).update({
        last_nudge_sent_at: isoTimestamp,
        updated_at: now,
      })
    } else {
      await trx('user_settings').insert({
        user_id: userId,
        last_nudge_sent_at: isoTimestamp,
        updated_at: now,
      })
    }
  })
}
