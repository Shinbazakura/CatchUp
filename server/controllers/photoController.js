import fs from 'fs'
import { BACKLOG_STATUSES } from '../config/constants.js'
import { getDB } from '../config/db.js'
import * as photoBacklogModel from '../models/photoBacklogModel.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { enqueueBacklogItem } from '../services/backlogWorker.js'
import { deleteUploadIfUnused, getSafeUploadPath, toImageUrl } from '../services/fileService.js'
import { validateTransactionPayload } from './transactionController.js'

export function uploadPhotos(req, res) {
  const files = req.uploadedPhotos || []
  if (files.length === 0) {
    return res.status(400).json({ error: 'Please select at least one receipt image to upload' })
  }

  const created = []
  for (const file of files) {
    const imageUrl = toImageUrl(file.filename)
    const item = photoBacklogModel.createBacklogItem({
      userId: req.user.id,
      imageUrl,
      llmResult: {
        parse_status: 'processing',
        confidence: null,
        extracted: null,
        error: null,
      },
    })
    enqueueBacklogItem(item.id)
    created.push(photoBacklogModel.findByIdForUser(item.id, req.user.id))
  }

  return res.status(201).json({
    items: created,
    item: created[0],
  })
}

export function listBacklog(req, res) {
  const rawStatus = typeof req.query?.status === 'string' ? req.query.status.trim() : 'pending'
  const status =
    rawStatus === 'all' || BACKLOG_STATUSES.includes(rawStatus) ? rawStatus : 'pending'

  const items = photoBacklogModel.listByUser(req.user.id, { status })
  const pending_count = photoBacklogModel.countPendingByUser(req.user.id)
  return res.json({ items, pending_count })
}

export function confirmBacklogItem(req, res) {
  const { id } = req.params
  const existing = photoBacklogModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Backlog photo not found' })
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: `Backlog photo is already ${existing.status}` })
  }

  const wallets = walletModel.listByUser(req.user.id)
  if (wallets.length === 0) {
    return res.status(400).json({ error: 'Create at least one wallet before confirming a receipt' })
  }

  const { errors, cleaned } = validateTransactionPayload(req.body || {}, req.user.id, {
    partial: false,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const db = getDB()
  const confirmTx = db.transaction(() => {
    const transaction = transactionModel.createTransaction({
      userId: req.user.id,
      walletId: cleaned.wallet_id,
      type: cleaned.type,
      amount: cleaned.amount,
      category: cleaned.category,
      note: cleaned.note,
      imageUrl: existing.image_url,
      date: cleaned.date,
    })

    const backlogItem = photoBacklogModel.markConfirmed(existing.id, req.user.id, transaction.id)
    if (!backlogItem) {
      throw new Error('CONFLICT')
    }
    return { transaction, backlogItem }
  })

  try {
    const { transaction, backlogItem } = confirmTx()
    return res.status(201).json({ transaction, backlog_item: backlogItem })
  } catch (err) {
    if (err.message === 'CONFLICT') {
      return res.status(409).json({ error: 'Backlog photo was already processed' })
    }
    throw err
  }
}

export function discardBacklogItem(req, res) {
  const { id } = req.params
  const existing = photoBacklogModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Backlog photo not found' })
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: `Backlog photo is already ${existing.status}` })
  }

  const discarded = photoBacklogModel.markDiscarded(id, req.user.id)
  deleteUploadIfUnused(existing.image_url)
  return res.json({ backlog_item: discarded })
}

export function retryBacklogItem(req, res) {
  const { id } = req.params
  const existing = photoBacklogModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Backlog photo not found' })
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: `Cannot retry a ${existing.status} backlog photo` })
  }

  enqueueBacklogItem(existing.id)
  const updated = photoBacklogModel.findByIdForUser(existing.id, req.user.id)
  return res.json({ backlog_item: updated })
}

export function serveUploadedImage(req, res) {
  const { filename } = req.params
  const fullPath = getSafeUploadPath(filename)
  if (!fullPath) {
    return res.status(400).json({ error: 'Invalid filename' })
  }

  const imageUrl = toImageUrl(filename)
  const ownedInBacklog = photoBacklogModel.findByImageUrlForUser(imageUrl, req.user.id)
  const ownedInTx = transactionModel.findByImageUrlForUser(imageUrl, req.user.id)

  if (!ownedInBacklog && !ownedInTx) {
    return res.status(404).json({ error: 'Receipt image not found' })
  }

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Receipt image file is missing on disk' })
  }

  res.setHeader('Cache-Control', 'private, max-age=3600')
  return res.sendFile(fullPath)
}
