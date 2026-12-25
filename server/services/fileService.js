import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { getConfig } from '../config/env.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import * as transactionModel from '../models/transactionModel.js'

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/heic': '.heic',
  'image/heif': '.heif',
}

export const ALLOWED_IMAGE_EXTS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
])

const MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10 MB

export function toImageUrl(filename) {
  return `uploads/${path.basename(filename)}`
}

export function extractFilename(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return null
  const normalized = imageUrl.replace(/\\/g, '/')
  const name = path.basename(normalized)
  if (!name || name === '.' || name === '..' || name.includes('/') || name.includes('\\')) {
    return null
  }
  return name
}

export function getSafeUploadPath(filename) {
  const safeName = extractFilename(filename)
  if (!safeName || safeName !== filename) return null
  const { uploadsDir } = getConfig()
  const resolvedRoot = path.resolve(uploadsDir)
  const fullPath = path.resolve(resolvedRoot, safeName)
  if (!fullPath.startsWith(resolvedRoot + path.sep)) return null
  return fullPath
}

export function saveBase64Image({ base64Data, mimeType, filenameHint = '' }) {
  if (typeof base64Data !== 'string' || !base64Data.trim()) {
    throw new Error('image_base64 is required')
  }

  let cleanBase64 = base64Data.trim()
  let detectedMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : ''

  const dataUrlMatch = cleanBase64.match(/^data:([^;]+);base64,(.+)$/i)
  if (dataUrlMatch) {
    detectedMime = detectedMime || dataUrlMatch[1].toLowerCase()
    cleanBase64 = dataUrlMatch[2]
  }

  if (!MIME_TO_EXT[detectedMime]) {
    throw new Error(
      'Unsupported mime_type. Allowed: image/jpeg, image/png, image/webp, image/gif, image/heic',
    )
  }

  const buffer = Buffer.from(cleanBase64, 'base64')
  if (!buffer || buffer.length === 0) {
    throw new Error('Decoded image is empty')
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Image exceeds the 10 MB size limit')
  }

  const ext = MIME_TO_EXT[detectedMime]
  const safeHint = String(filenameHint || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 24)
  const suffix = safeHint ? `-${safeHint}` : ''
  const filename = `${crypto.randomUUID()}${suffix}${ext}`

  const { uploadsDir } = getConfig()
  fs.mkdirSync(uploadsDir, { recursive: true })
  const fullPath = path.join(uploadsDir, filename)
  fs.writeFileSync(fullPath, buffer)

  return { filename, imageUrl: toImageUrl(filename), bytes: buffer.length }
}

export async function deleteUploadIfUnused(imageUrl) {
  if (!imageUrl) return false
  const [txCount, inboxCount] = await Promise.all([
    transactionModel.countByImageUrl(imageUrl),
    reviewInboxModel.countActiveByImageUrl(imageUrl),
  ])
  if (txCount > 0 || inboxCount > 0) return false

  const filename = extractFilename(imageUrl)
  if (!filename) return false
  const fullPath = getSafeUploadPath(filename)
  if (!fullPath) return false

  try {
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath)
      return true
    }
  } catch (err) {
    console.warn(`Failed to delete upload file ${fullPath}:`, err.message)
  }
  return false
}
