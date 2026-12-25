import fs from 'fs'
import { INBOX_SOURCES, INBOX_STATUSES } from '../config/constants.js'
import { getDB } from '../config/db.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { enqueueBacklogItem } from '../services/backlogWorker.js'
import { deleteUploadIfUnused, getSafeUploadPath, toImageUrl } from '../services/fileService.js'
import { processDueRecurringRules } from '../services/schedulerService.js'
import { validateTransactionPayload } from './transactionController.js'

export async function uploadPhotos(req, res) {
  const files = req.uploadedPhotos || []
  if (files.length === 0) {
    return res.status(400).json({ error: 'Please select at least one receipt image to upload' })
  }

  const created = []
  for (const file of files) {
    const imageUrl = toImageUrl(file.filename)
    const item = await reviewInboxModel.createInboxItem({
      userId: req.user.id,
      source: 'photo',
      imageUrl,
      llmResult: {
        parse_status: 'processing',
        confidence: null,
        extracted: null,
        error: null,
      },
    })
    await enqueueBacklogItem(item.id)
    created.push(await reviewInboxModel.findByIdForUser(item.id, req.user.id))
  }

  return res.status(201).json({
    items: created,
    item: created[0],
  })
}

export async function listInbox(req, res) {
  await processDueRecurringRules({ userId: req.user.id })
  const rawStatus = typeof req.query?.status === 'string' ? req.query.status.trim() : 'pending'
  const status =
    rawStatus === 'all' || INBOX_STATUSES.includes(rawStatus) ? rawStatus : 'pending'

  const rawSource = typeof req.query?.source === 'string' ? req.query.source.trim() : 'all'
  const source = rawSource === 'all' || INBOX_SOURCES.includes(rawSource) ? rawSource : 'all'

  const [items, pending_count, oldest_pending_created_at] = await Promise.all([
    reviewInboxModel.listByUser(req.user.id, { status, source }),
    reviewInboxModel.countPendingByUser(req.user.id),
    reviewInboxModel.getOldestPendingCreatedAt(req.user.id),
  ])
  return res.json({ items, pending_count, oldest_pending_created_at })
}

export const listBacklog = listInbox

export async function confirmInboxItem(req, res) {
  const { id } = req.params
  const existing = await reviewInboxModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Review inbox item not found' })
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: `Inbox item is already ${existing.status}` })
  }

  const wallets = await walletModel.listByUser(req.user.id)
  if (wallets.length === 0) {
    return res.status(400).json({ error: 'Create at least one wallet before confirming an entry' })
  }

  const { errors, cleaned } = await validateTransactionPayload(req.body || {}, req.user.id, {
    partial: false,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const db = getDB()
  try {
    const { transaction, inboxItem } = await db.transaction(async (trx) => {
      const createdTx = await transactionModel.createTransaction(
        {
          userId: req.user.id,
          walletId: cleaned.wallet_id,
          toWalletId: cleaned.to_wallet_id ?? null,
          type: cleaned.type,
          amount: cleaned.amount,
          transferFee: cleaned.transfer_fee ?? 0,
          category: cleaned.category,
          note: cleaned.note,
          imageUrl: existing.image_url,
          date: cleaned.date,
          recurringRuleId: existing.recurring_rule_id || null,
        },
        trx,
      )

      const updatedInbox = await reviewInboxModel.markConfirmed(
        existing.id,
        req.user.id,
        createdTx.id,
        trx,
      )
      if (!updatedInbox) {
        throw new Error('CONFLICT')
      }
      return { transaction: createdTx, inboxItem: updatedInbox }
    })

    return res.status(201).json({
      transaction,
      inbox_item: inboxItem,
      backlog_item: inboxItem,
    })
  } catch (err) {
    if (err.message === 'CONFLICT') {
      return res.status(409).json({ error: 'Inbox item was already processed' })
    }
    throw err
  }
}

export const confirmBacklogItem = confirmInboxItem

export async function discardInboxItem(req, res) {
  const { id } = req.params
  const existing = await reviewInboxModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Review inbox item not found' })
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: `Inbox item is already ${existing.status}` })
  }

  const discarded = await reviewInboxModel.markDiscarded(id, req.user.id)
  if (existing.image_url) {
    await deleteUploadIfUnused(existing.image_url)
  }
  return res.json({ inbox_item: discarded, backlog_item: discarded })
}

export const discardBacklogItem = discardInboxItem

export async function retryInboxItem(req, res) {
  const { id } = req.params
  const existing = await reviewInboxModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Review inbox item not found' })
  }
  if (existing.status !== 'pending') {
    return res.status(409).json({ error: `Cannot retry a ${existing.status} inbox item` })
  }
  if (!existing.image_url) {
    return res.status(400).json({ error: 'Only photo-backed inbox items can be retried with LLM' })
  }

  await enqueueBacklogItem(existing.id)
  const updated = await reviewInboxModel.findByIdForUser(existing.id, req.user.id)
  return res.json({ inbox_item: updated, backlog_item: updated })
}

export const retryBacklogItem = retryInboxItem

export async function serveUploadedImage(req, res) {
  const { filename } = req.params
  const fullPath = getSafeUploadPath(filename)
  if (!fullPath) {
    return res.status(400).json({ error: 'Invalid filename' })
  }

  const imageUrl = toImageUrl(filename)
  const [ownedInInbox, ownedInTx] = await Promise.all([
    reviewInboxModel.findByImageUrlForUser(imageUrl, req.user.id),
    transactionModel.findByImageUrlForUser(imageUrl, req.user.id),
  ])

  if (!ownedInInbox && !ownedInTx) {
    return res.status(404).json({ error: 'Receipt image not found' })
  }

  if (!fs.existsSync(fullPath)) {
    return res.status(404).json({ error: 'Receipt image file is missing on disk' })
  }

  res.setHeader('Cache-Control', 'private, max-age=3600')
  return res.sendFile(fullPath)
}
