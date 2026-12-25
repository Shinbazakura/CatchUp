import { ZipArchive } from 'archiver'
import Database from 'better-sqlite3'
import crypto from 'crypto'
import fs from 'fs'
import multer from 'multer'
import os from 'os'
import path from 'path'
import { getDbClient, getSqliteFilename } from '../config/db.js'
import {
  buildUserBackupPayload,
  executeUserRestore,
  parseBackupBuffer,
  previewUserRestore,
} from '../services/backupService.js'
import { getTodayDateString } from '../services/schedulerService.js'

const backupUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100 MB (allows ZIPs with receipt photos)
    files: 1,
  },
})

export function uploadBackupFile(req, res, next) {
  backupUpload.single('backup')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Backup file exceeds the 100 MB limit' })
      }
      return res.status(400).json({ error: err.message || 'Invalid backup file upload' })
    }
    return next()
  })
}

export async function downloadDbBackup(_req, res) {
  const client = getDbClient()
  if (client !== 'sqlite') {
    return res.status(400).json({
      error: `Raw .db snapshot is only available when DB_CLIENT=sqlite (current engine: ${client}). Use Portable JSON or ZIP export instead.`,
    })
  }

  const sqlitePath = getSqliteFilename()
  if (!sqlitePath || sqlitePath === ':memory:') {
    return res.status(400).json({ error: 'Cannot snapshot an in-memory SQLite database' })
  }

  const tmpFile = path.join(os.tmpdir(), `catchup-backup-${crypto.randomUUID()}.db`)
  const today = getTodayDateString()
  let rawDb = null

  try {
    rawDb = new Database(sqlitePath, { readonly: true })
    await rawDb.backup(tmpFile)
    const buffer = fs.readFileSync(tmpFile)

    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('Content-Disposition', `attachment; filename="catchup-backup-${today}.db"`)
    res.setHeader('Cache-Control', 'no-store')
    return res.send(buffer)
  } finally {
    if (rawDb) {
      try {
        rawDb.close()
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile)
      }
    } catch {
      // ignore
    }
  }
}

export async function exportPortableBackup(req, res) {
  const format = String(req.query?.format || 'json').trim().toLowerCase()
  if (format !== 'json' && format !== 'zip') {
    return res.status(400).json({ error: 'Format must be "json" or "zip"' })
  }

  const { payload, existingImages } = await buildUserBackupPayload(req.user)
  const today = getTodayDateString()

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="catchup-export-${today}.json"`)
    res.setHeader('Cache-Control', 'no-store')
    return res.send(`${JSON.stringify(payload, null, 2)}\n`)
  }

  res.setHeader('Content-Type', 'application/zip')
  res.setHeader('Content-Disposition', `attachment; filename="catchup-export-${today}.zip"`)
  res.setHeader('Cache-Control', 'no-store')

  const archive = new ZipArchive({ zlib: { level: 6 } })
  archive.on('error', (err) => {
    console.error('ZIP archive export error:', err)
    if (!res.headersSent) {
      res.status(500).json({ error: 'Failed to build ZIP backup archive' })
    } else {
      res.end()
    }
  })

  archive.pipe(res)
  archive.append(`${JSON.stringify(payload, null, 2)}\n`, { name: 'backup.json' })
  for (const img of existingImages) {
    archive.file(img.fullPath, { name: `uploads/${img.filename}` })
  }
  await archive.finalize()
}

export async function previewRestore(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select a .json or .zip backup file' })
  }
  try {
    const parsed = parseBackupBuffer(req.file.buffer, req.file.originalname)
    const summary = await previewUserRestore(req.user.id, parsed)
    return res.json(summary)
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Invalid backup file' })
  }
}

export async function applyRestore(req, res) {
  if (!req.file) {
    return res.status(400).json({ error: 'Please select a .json or .zip backup file' })
  }
  const mode = String(req.body?.mode || 'replace').trim().toLowerCase()
  if (mode !== 'replace' && mode !== 'merge') {
    return res.status(400).json({ error: 'Restore mode must be "replace" or "merge"' })
  }

  try {
    const parsed = parseBackupBuffer(req.file.buffer, req.file.originalname)
    const result = await executeUserRestore(req.user.id, parsed, mode)
    return res.json(result)
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'Failed to restore backup' })
  }
}
