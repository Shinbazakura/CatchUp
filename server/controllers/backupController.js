import crypto from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { getDB } from '../config/db.js'
import { getTodayDateString } from '../services/schedulerService.js'

export async function downloadDbBackup(_req, res) {
  const db = getDB()
  const tmpFile = path.join(os.tmpdir(), `catchup-backup-${crypto.randomUUID()}.db`)
  const today = getTodayDateString()

  try {
    await db.backup(tmpFile)
    const buffer = fs.readFileSync(tmpFile)

    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Disposition', `attachment; filename="catchup-backup-${today}.db"`)
    res.setHeader('Cache-Control', 'no-store')
    return res.send(buffer)
  } finally {
    try {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile)
      }
    } catch {
      // Ignore temp cleanup error
    }
  }
}
