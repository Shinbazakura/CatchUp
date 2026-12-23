import crypto from 'crypto'
import { getDB } from '../config/db.js'

export function findByUsername(username) {
  const db = getDB()
  return db
    .prepare('SELECT id, username, password_hash, created_at FROM users WHERE LOWER(username) = LOWER(?)')
    .get(username)
}

export function findById(id) {
  const db = getDB()
  return db.prepare('SELECT id, username, created_at FROM users WHERE id = ?').get(id)
}

export function createUser({ username, passwordHash }) {
  const db = getDB()
  const id = crypto.randomUUID()
  db.prepare('INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)').run(
    id,
    username,
    passwordHash,
  )
  return findById(id)
}
