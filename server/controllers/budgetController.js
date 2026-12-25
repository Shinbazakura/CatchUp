import * as budgetModel from '../models/budgetModel.js'
import { processDueRecurringRules } from '../services/schedulerService.js'

export async function listBudgets(req, res) {
  await processDueRecurringRules({ userId: req.user.id })
  const month = typeof req.query?.month === 'string' ? req.query.month : undefined
  const walletId =
    typeof req.query?.wallet_id === 'string' && req.query.wallet_id
      ? req.query.wallet_id
      : undefined
  const includeAdjustments =
    req.query?.include_adjustments === 'false' || req.query?.include_adjustments === '0'
      ? false
      : true

  const status = await budgetModel.getBudgetStatusForMonth(req.user.id, {
    month,
    wallet_id: walletId,
    include_adjustments: includeAdjustments,
  })
  return res.json(status)
}

export async function upsertBudget(req, res) {
  const rawCategory = req.body?.category
  const category =
    rawCategory === null || rawCategory === undefined || String(rawCategory).trim() === ''
      ? null
      : String(rawCategory).trim()

  if (category && category.length > 60) {
    return res.status(400).json({ error: 'Category must be 60 characters or fewer' })
  }

  const rawLimit = req.body?.monthly_limit
  const monthlyLimit =
    typeof rawLimit === 'number'
      ? rawLimit
      : typeof rawLimit === 'string' && rawLimit.trim() !== ''
        ? Number(rawLimit)
        : NaN

  if (!Number.isFinite(monthlyLimit) || monthlyLimit <= 0) {
    return res.status(400).json({ error: 'Monthly limit must be a number greater than 0' })
  }

  const budget = await budgetModel.upsertBudget({
    userId: req.user.id,
    category,
    monthlyLimit: Math.round(monthlyLimit * 100) / 100,
  })

  return res.json({ budget })
}

export async function deleteBudget(req, res) {
  const deleted = await budgetModel.deleteBudget(req.params.id, req.user.id)
  if (!deleted) {
    return res.status(404).json({ error: 'Budget not found' })
  }
  return res.json({ deleted: true, id: req.params.id })
}
