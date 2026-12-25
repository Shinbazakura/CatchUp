import { getDB, nowIso } from '../config/db.js'

function isUniqueConstraintError(err) {
  const code = String(err?.code || '')
  const msg = String(err?.message || '').toLowerCase()
  return (
    code === '23505' ||
    code === 'ER_DUP_ENTRY' ||
    code === 'SQLITE_CONSTRAINT' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
    msg.includes('unique constraint') ||
    msg.includes('duplicate entry') ||
    msg.includes('duplicate key')
  )
}

export async function acquireLease(lockKey, ownerId, ttlMs = 60000, db = getDB()) {
  const now = nowIso()
  const lockedUntil = new Date(Date.now() + ttlMs).toISOString()

  try {
    return await db.transaction(async (trx) => {
      // Try claiming an expired or already-owned lock first
      const updated = await trx('job_locks')
        .where({ lock_key: lockKey })
        .where(function () {
          this.where('locked_until', '<=', now).orWhere('owner_id', ownerId)
        })
        .update({
          owner_id: ownerId,
          locked_until: lockedUntil,
          updated_at: now,
        })

      if (updated === 1) return true

      // Check if an active lock belongs to another instance
      const existing = await trx('job_locks').select('lock_key').where({ lock_key: lockKey }).first()
      if (existing) return false

      await trx('job_locks').insert({
        lock_key: lockKey,
        owner_id: ownerId,
        locked_until: lockedUntil,
        updated_at: now,
      })
      return true
    })
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return false
    }
    throw err
  }
}

export async function releaseLease(lockKey, ownerId, db = getDB()) {
  try {
    await db('job_locks').where({ lock_key: lockKey, owner_id: ownerId }).del()
  } catch {
    // Best-effort release; TTL expiry protects against failed release
  }
}
