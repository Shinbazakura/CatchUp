import crypto from 'crypto'
import fs from 'fs'
import multer from 'multer'
import path from 'path'
import { getConfig } from '../config/env.js'

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
])

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    const { uploadsDir } = getConfig()
    fs.mkdirSync(uploadsDir, { recursive: true })
    cb(null, uploadsDir)
  },
  filename: (_req, file, cb) => {
    const originalExt = path.extname(file.originalname || '').toLowerCase()
    const safeExt =
      originalExt && /^\.[a-z0-9]{2,5}$/.test(originalExt)
        ? originalExt
        : MIME_TO_EXT[file.mimetype] || '.jpg'
    const baseName = path
      .basename(file.originalname || '', originalExt)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 24)
    const suffix = baseName ? `-${baseName}` : ''
    cb(null, `${crypto.randomUUID()}${suffix}${safeExt}`)
  },
})

const uploader = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
    files: 10,
  },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
      cb(null, true)
    } else {
      cb(new Error('Only image files (JPEG, PNG, WebP, GIF, HEIC) are allowed'))
    }
  },
})

export function uploadReceiptPhotos(req, res, next) {
  const middleware = uploader.fields([
    { name: 'photos', maxCount: 10 },
    { name: 'photo', maxCount: 1 },
  ])

  middleware(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Receipt image exceeds the 10 MB size limit' })
        }
        if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
          return res.status(400).json({ error: 'You can upload up to 10 receipt photos at once' })
        }
        return res.status(400).json({ error: err.message })
      }
      return res.status(400).json({ error: err.message || 'Invalid file upload' })
    }

    const files = [...(req.files?.photos || []), ...(req.files?.photo || [])]
    req.uploadedPhotos = files
    return next()
  })
}
