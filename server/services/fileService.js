import fs from 'fs'
import path from 'path'
import { getConfig } from '../config/env.js'
import * as photoBacklogModel from '../models/photoBacklogModel.js'
import * as transactionModel from '../models/transactionModel.js'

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

export function deleteUploadIfUnused(imageUrl) {
  if (!imageUrl) return false
  const txCount = transactionModel.countByImageUrl(imageUrl)
  const backlogCount = photoBacklogModel.countActiveByImageUrl(imageUrl)
  if (txCount > 0 || backlogCount > 0) return false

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
