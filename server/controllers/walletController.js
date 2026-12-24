import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { getTodayDateString, processDueRecurringRules } from '../services/schedulerService.js'

function parseBalance(raw, { defaultValue = 0 } = {}) {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: defaultValue }
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(num)) return { ok: false, error: 'Balance must be a valid number' }
  return { ok: true, value: Math.round(num * 100) / 100 }
}

export function listWallets(req, res) {
  processDueRecurringRules({ userId: req.user.id })
  const wallets = walletModel.listByUser(req.user.id)
  return res.json({ wallets })
}

export function createWallet(req, res) {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : ''
  if (!label) {
    return res.status(400).json({ error: 'Wallet label is required' })
  }
  if (label.length > 60) {
    return res.status(400).json({ error: 'Wallet label must be 60 characters or fewer' })
  }

  const parsedInit = parseBalance(req.body?.initial_balance, { defaultValue: 0 })
  if (!parsedInit.ok) {
    return res.status(400).json({ error: 'Opening balance must be a valid number' })
  }

  const duplicate = walletModel.findByLabelForUser(label, req.user.id)
  if (duplicate) {
    return res.status(409).json({ error: `A wallet named "${duplicate.label}" already exists` })
  }

  const wallet = walletModel.createWallet({
    userId: req.user.id,
    label,
    initialBalance: parsedInit.value,
  })
  return res.status(201).json({ wallet })
}

export function updateWallet(req, res) {
  const { id } = req.params
  const existing = walletModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Wallet not found' })
  }

  const updates = {}

  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'label')) {
    const label = typeof req.body?.label === 'string' ? req.body.label.trim() : ''
    if (!label) {
      return res.status(400).json({ error: 'Wallet label is required' })
    }
    if (label.length > 60) {
      return res.status(400).json({ error: 'Wallet label must be 60 characters or fewer' })
    }
    const duplicate = walletModel.findByLabelForUser(label, req.user.id, id)
    if (duplicate) {
      return res.status(409).json({ error: `A wallet named "${duplicate.label}" already exists` })
    }
    updates.label = label
  }

  if (Object.prototype.hasOwnProperty.call(req.body || {}, 'initial_balance')) {
    const parsedInit = parseBalance(req.body?.initial_balance, { defaultValue: 0 })
    if (!parsedInit.ok) {
      return res.status(400).json({ error: 'Opening balance must be a valid number' })
    }
    updates.initial_balance = parsedInit.value
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'Provide label or initial_balance to update' })
  }

  const wallet = walletModel.updateWallet(id, req.user.id, updates)
  return res.json({ wallet })
}

export const renameWallet = updateWallet

export function reconcileWallet(req, res) {
  const { id } = req.params
  processDueRecurringRules({ userId: req.user.id })
  const existing = walletModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Wallet not found' })
  }

  const rawActual = req.body?.actual_balance
  if (rawActual === undefined || rawActual === null || rawActual === '') {
    return res.status(400).json({ error: 'Actual balance is required' })
  }
  const actualBalance = Number(rawActual)
  if (!Number.isFinite(actualBalance)) {
    return res.status(400).json({ error: 'Actual balance must be a valid number' })
  }

  const rawDate = typeof req.body?.date === 'string' ? req.body.date.trim() : ''
  const date = rawDate || getTodayDateString()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Date must be in YYYY-MM-DD format' })
  }

  const note =
    typeof req.body?.note === 'string' && req.body.note.trim()
      ? req.body.note.trim().slice(0, 500)
      : 'Balance reconciliation'

  const diff = Math.round((actualBalance - Number(existing.balance)) * 100) / 100
  if (diff === 0) {
    return res.json({
      wallet: existing,
      adjustment_transaction: null,
      difference: 0,
    })
  }

  const adjustmentTransaction = transactionModel.createTransaction({
    userId: req.user.id,
    walletId: existing.id,
    type: diff > 0 ? 'income' : 'expense',
    amount: Math.abs(diff),
    category: 'Adjustment',
    note,
    date,
    isAdjustment: true,
  })

  const updatedWallet = walletModel.findByIdForUser(existing.id, req.user.id)
  return res.status(201).json({
    wallet: updatedWallet,
    adjustment_transaction: adjustmentTransaction,
    difference: diff,
  })
}

export function deleteWallet(req, res) {
  const { id } = req.params
  const existing = walletModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Wallet not found' })
  }

  if (existing.transaction_count > 0) {
    const noun = existing.transaction_count === 1 ? 'transaction' : 'transactions'
    return res.status(409).json({
      error: `Cannot delete "${existing.label}" because it still has ${existing.transaction_count} ${noun}. Move or delete those transactions first.`,
      transaction_count: existing.transaction_count,
    })
  }

  if (existing.recurring_count > 0) {
    const noun = existing.recurring_count === 1 ? 'recurring rule' : 'recurring rules'
    return res.status(409).json({
      error: `Cannot delete "${existing.label}" because it is used by ${existing.recurring_count} ${noun}. Edit or delete those rules first.`,
      recurring_count: existing.recurring_count,
    })
  }

  walletModel.deleteWallet(id, req.user.id)
  return res.json({ deleted: true, id })
}
