import { PRESET_CATEGORIES, TRANSACTION_TYPES } from '../config/constants.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { deleteUploadIfUnused } from '../services/fileService.js'
import { getTodayDateString, processDueRecurringRules } from '../services/schedulerService.js'

function csvEscapeCell(val, { protectFormula = false } = {}) {
  if (val === null || val === undefined) return ''
  let str = String(val)
  if (protectFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export async function validateTransactionPayload(
  body,
  userId,
  { partial = false, existing = null } = {},
) {
  const errors = []
  const cleaned = {}

  const effectiveType = Object.prototype.hasOwnProperty.call(body, 'type')
    ? typeof body?.type === 'string'
      ? body.type.trim().toLowerCase()
      : ''
    : existing?.type || ''

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'type')) {
    if (!TRANSACTION_TYPES.includes(effectiveType)) {
      errors.push('Type must be "expense", "income", or "transfer"')
    } else {
      cleaned.type = effectiveType
    }
  }

  let effectiveWalletId = existing?.wallet_id || ''
  if (!partial || Object.prototype.hasOwnProperty.call(body, 'wallet_id')) {
    const walletId = typeof body?.wallet_id === 'string' ? body.wallet_id.trim() : ''
    if (!walletId) {
      errors.push('Wallet is required')
    } else {
      const wallet = await walletModel.findByIdForUser(walletId, userId)
      if (!wallet) {
        errors.push('Selected wallet was not found')
      } else {
        cleaned.wallet_id = wallet.id
        effectiveWalletId = wallet.id
      }
    }
  }

  if (effectiveType === 'transfer') {
    const hasToWallet = Object.prototype.hasOwnProperty.call(body, 'to_wallet_id')
    const rawToWallet = hasToWallet
      ? typeof body?.to_wallet_id === 'string'
        ? body.to_wallet_id.trim()
        : ''
      : existing?.to_wallet_id || ''

    if (!rawToWallet) {
      errors.push('Destination wallet is required for transfers')
    } else if (rawToWallet === effectiveWalletId) {
      errors.push('Source and destination wallets must be different')
    } else {
      const destWallet = await walletModel.findByIdForUser(rawToWallet, userId)
      if (!destWallet) {
        errors.push('Destination wallet was not found')
      } else if (!partial || hasToWallet || cleaned.type === 'transfer') {
        cleaned.to_wallet_id = destWallet.id
      }
    }

    if (!partial || Object.prototype.hasOwnProperty.call(body, 'transfer_fee')) {
      const rawFee = body?.transfer_fee
      if (rawFee === undefined || rawFee === null || rawFee === '') {
        cleaned.transfer_fee = 0
      } else {
        const fee = typeof rawFee === 'number' ? rawFee : Number(rawFee)
        if (!Number.isFinite(fee) || fee < 0) {
          errors.push('Transfer fee must be 0 or greater')
        } else {
          cleaned.transfer_fee = Math.round(fee * 100) / 100
        }
      }
    }
  } else if (TRANSACTION_TYPES.includes(effectiveType)) {
    if (body?.to_wallet_id) {
      errors.push('Destination wallet is only valid for transfers')
    }
    if (body?.transfer_fee !== undefined && body?.transfer_fee !== null && body?.transfer_fee !== '') {
      const feeVal = Number(body.transfer_fee)
      if (!Number.isFinite(feeVal) || feeVal !== 0) {
        errors.push('Transfer fee is only valid for transfers')
      }
    }
    if (!partial || Object.prototype.hasOwnProperty.call(body, 'type')) {
      cleaned.to_wallet_id = null
      cleaned.transfer_fee = 0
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

  if (effectiveType === 'transfer') {
    if (!partial || Object.prototype.hasOwnProperty.call(body, 'type')) {
      cleaned.category = 'Transfer'
    }
  } else if (!partial || Object.prototype.hasOwnProperty.call(body, 'category')) {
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

function parseListFilters(query) {
  const { wallet_id, category, type, date_from, date_to, search, limit, offset, include_adjustments } =
    query
  return {
    wallet_id: typeof wallet_id === 'string' ? wallet_id : undefined,
    category: typeof category === 'string' ? category : undefined,
    type: typeof type === 'string' ? type : undefined,
    date_from: typeof date_from === 'string' ? date_from : undefined,
    date_to: typeof date_to === 'string' ? date_to : undefined,
    search: typeof search === 'string' ? search : undefined,
    include_adjustments:
      include_adjustments === 'false' || include_adjustments === '0' ? false : true,
    limit,
    offset,
  }
}

export async function listTransactions(req, res) {
  await processDueRecurringRules({ userId: req.user.id })
  const result = await transactionModel.listByUser(req.user.id, parseListFilters(req.query))
  return res.json(result)
}

export async function exportTransactionsCsv(req, res) {
  await processDueRecurringRules({ userId: req.user.id })
  const rows = await transactionModel.listAllForExport(req.user.id, parseListFilters(req.query))

  const header = [
    'date',
    'type',
    'wallet',
    'to_wallet',
    'category',
    'amount',
    'transfer_fee',
    'is_adjustment',
    'note',
  ].join(',')

  const lines = rows.map((tx) =>
    [
      csvEscapeCell(tx.date),
      csvEscapeCell(tx.type),
      csvEscapeCell(tx.wallet_label, { protectFormula: true }),
      csvEscapeCell(tx.to_wallet_label || '', { protectFormula: true }),
      csvEscapeCell(tx.category, { protectFormula: true }),
      csvEscapeCell(tx.amount),
      csvEscapeCell(tx.transfer_fee || 0),
      csvEscapeCell(tx.is_adjustment ? 'true' : 'false'),
      csvEscapeCell(tx.note || '', { protectFormula: true }),
    ].join(','),
  )

  const csvContent = `\uFEFF${[header, ...lines].join('\r\n')}\r\n`
  const today = getTodayDateString()

  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="catchup-transactions-${today}.csv"`)
  return res.send(csvContent)
}

export async function listCategories(req, res) {
  const used = await transactionModel.listCategoriesForUser(req.user.id)
  const merged = [...PRESET_CATEGORIES]
  for (const cat of used) {
    if (!merged.some((c) => c.toLowerCase() === cat.toLowerCase())) {
      merged.push(cat)
    }
  }
  return res.json({ categories: merged, presets: PRESET_CATEGORIES, used })
}

export async function getTransaction(req, res) {
  const tx = await transactionModel.findByIdForUser(req.params.id, req.user.id)
  if (!tx) {
    return res.status(404).json({ error: 'Transaction not found' })
  }
  return res.json({ transaction: tx })
}

export async function createTransaction(req, res) {
  const wallets = await walletModel.listByUser(req.user.id)
  if (wallets.length === 0) {
    return res.status(400).json({ error: 'Create at least one wallet before logging a transaction' })
  }

  const { errors, cleaned } = await validateTransactionPayload(req.body || {}, req.user.id, {
    partial: false,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const transaction = await transactionModel.createTransaction({
    userId: req.user.id,
    walletId: cleaned.wallet_id,
    toWalletId: cleaned.to_wallet_id ?? null,
    type: cleaned.type,
    amount: cleaned.amount,
    transferFee: cleaned.transfer_fee ?? 0,
    category: cleaned.category,
    note: cleaned.note,
    date: cleaned.date,
  })
  return res.status(201).json({ transaction })
}

export async function updateTransaction(req, res) {
  const existing = await transactionModel.findByIdForUser(req.params.id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Transaction not found' })
  }

  const { errors, cleaned } = await validateTransactionPayload(req.body || {}, req.user.id, {
    partial: true,
    existing,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const transaction = await transactionModel.updateTransaction(req.params.id, req.user.id, cleaned)
  return res.json({ transaction })
}

export async function deleteTransaction(req, res) {
  const deleted = await transactionModel.deleteTransaction(req.params.id, req.user.id)
  if (!deleted) {
    return res.status(404).json({ error: 'Transaction not found' })
  }
  if (deleted.image_url) {
    await deleteUploadIfUnused(deleted.image_url)
  }
  return res.json({ deleted: true, id: deleted.id })
}
