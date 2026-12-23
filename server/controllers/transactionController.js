import { PRESET_CATEGORIES, TRANSACTION_TYPES } from '../config/constants.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { deleteUploadIfUnused } from '../services/fileService.js'

function getTodayDateString() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function validateTransactionPayload(body, userId, { partial = false } = {}) {
  const errors = []
  const cleaned = {}

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'wallet_id')) {
    const walletId = typeof body?.wallet_id === 'string' ? body.wallet_id.trim() : ''
    if (!walletId) {
      errors.push('Wallet is required')
    } else {
      const wallet = walletModel.findByIdForUser(walletId, userId)
      if (!wallet) {
        errors.push('Selected wallet was not found')
      } else {
        cleaned.wallet_id = wallet.id
      }
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'type')) {
    const type = typeof body?.type === 'string' ? body.type.trim().toLowerCase() : ''
    if (!TRANSACTION_TYPES.includes(type)) {
      errors.push('Type must be either "expense" or "income"')
    } else {
      cleaned.type = type
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'amount')) {
    const rawAmount = body?.amount
    const amount =
      typeof rawAmount === 'number'
        ? rawAmount
        : typeof rawAmount === 'string' && rawAmount.trim() !== ''
          ? Number(rawAmount)
          : NaN
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.push('Amount must be a number greater than 0')
    } else {
      cleaned.amount = Math.round(amount * 100) / 100
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'category')) {
    const rawCat = typeof body?.category === 'string' ? body.category.trim() : ''
    if (rawCat.length > 60) {
      errors.push('Category must be 60 characters or fewer')
    } else if (!partial) {
      cleaned.category = rawCat || 'Other'
    } else if (rawCat) {
      cleaned.category = rawCat
    } else {
      errors.push('Category cannot be empty')
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'note')) {
    if (body?.note === null || body?.note === undefined || body?.note === '') {
      cleaned.note = null
    } else if (typeof body.note === 'string') {
      const trimmed = body.note.trim()
      if (trimmed.length > 500) {
        errors.push('Note must be 500 characters or fewer')
      } else {
        cleaned.note = trimmed || null
      }
    } else {
      errors.push('Note must be a string')
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'date')) {
    const rawDate = typeof body?.date === 'string' ? body.date.trim() : ''
    if (!rawDate && !partial) {
      cleaned.date = getTodayDateString()
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      errors.push('Date must be in YYYY-MM-DD format')
    } else {
      const parsed = new Date(`${rawDate}T00:00:00Z`)
      if (Number.isNaN(parsed.getTime())) {
        errors.push('Date is invalid')
      } else {
        cleaned.date = rawDate
      }
    }
  }

  return { errors, cleaned }
}

export function listTransactions(req, res) {
  const { wallet_id, category, type, date_from, date_to, search, limit, offset } = req.query
  const result = transactionModel.listByUser(req.user.id, {
    wallet_id: typeof wallet_id === 'string' ? wallet_id : undefined,
    category: typeof category === 'string' ? category : undefined,
    type: typeof type === 'string' ? type : undefined,
    date_from: typeof date_from === 'string' ? date_from : undefined,
    date_to: typeof date_to === 'string' ? date_to : undefined,
    search: typeof search === 'string' ? search : undefined,
    limit,
    offset,
  })
  return res.json(result)
}

export function listCategories(req, res) {
  const used = transactionModel.listCategoriesForUser(req.user.id)
  const merged = [...PRESET_CATEGORIES]
  for (const cat of used) {
    if (!merged.some((c) => c.toLowerCase() === cat.toLowerCase())) {
      merged.push(cat)
    }
  }
  return res.json({ categories: merged, presets: PRESET_CATEGORIES, used })
}

export function getTransaction(req, res) {
  const tx = transactionModel.findByIdForUser(req.params.id, req.user.id)
  if (!tx) {
    return res.status(404).json({ error: 'Transaction not found' })
  }
  return res.json({ transaction: tx })
}

export function createTransaction(req, res) {
  const wallets = walletModel.listByUser(req.user.id)
  if (wallets.length === 0) {
    return res.status(400).json({ error: 'Create at least one wallet before logging a transaction' })
  }

  const { errors, cleaned } = validateTransactionPayload(req.body || {}, req.user.id, {
    partial: false,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const transaction = transactionModel.createTransaction({
    userId: req.user.id,
    walletId: cleaned.wallet_id,
    type: cleaned.type,
    amount: cleaned.amount,
    category: cleaned.category,
    note: cleaned.note,
    date: cleaned.date,
  })
  return res.status(201).json({ transaction })
}

export function updateTransaction(req, res) {
  const existing = transactionModel.findByIdForUser(req.params.id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Transaction not found' })
  }

  const { errors, cleaned } = validateTransactionPayload(req.body || {}, req.user.id, {
    partial: true,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const transaction = transactionModel.updateTransaction(req.params.id, req.user.id, cleaned)
  return res.json({ transaction })
}

export function deleteTransaction(req, res) {
  const deleted = transactionModel.deleteTransaction(req.params.id, req.user.id)
  if (!deleted) {
    return res.status(404).json({ error: 'Transaction not found' })
  }
  if (deleted.image_url) {
    deleteUploadIfUnused(deleted.image_url)
  }
  return res.json({ deleted: true, id: deleted.id })
}
