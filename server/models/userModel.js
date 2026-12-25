import crypto from 'crypto'
import { getDB, nowIso } from '../config/db.js'

export async function findByUsername(username, db = getDB()) {
  const lower = String(username || '').trim().toLowerCase()
  return (
    (await db('users')
      .select('id', 'username', 'password_hash', 'created_at')
      .where({ username_lower: lower })
      .first()) || null
  )
}

export async function findById(id, db = getDB()) {
  return (
    (await db('users').select('id', 'username', 'created_at').where({ id }).first()) || null
  )
}

export async function createUser({ username, passwordHash }, db = getDB()) {
  const id = crypto.randomUUID()
  const trimmed = username.trim()
  const now = nowIso()

  await db('users').insert({
    id,
    username: trimmed,
    username_lower: trimmed.toLowerCase(),
    password_hash: passwordHash,
    created_at: now,
  })

  return findById(id, db)
}
