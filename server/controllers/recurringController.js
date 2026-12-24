import { RECURRING_CADENCES, RECURRING_EXECUTION_MODES } from '../config/constants.js'
import * as recurringRuleModel from '../models/recurringRuleModel.js'
import {
  executeRuleOccurrence,
  getTodayDateString,
  processDueRecurringRules,
} from '../services/schedulerService.js'
import { validateTransactionPayload } from './transactionController.js'

function validateRuleFields(body, userId, { partial = false, existing = null } = {}) {
  const txBody = { ...body }
  if (!partial && !txBody.date && txBody.next_run_date) {
    txBody.date = txBody.next_run_date
  }
  const { errors, cleaned } = validateTransactionPayload(txBody, userId, { partial, existing })

  // Remove `date` from cleaned since recurring_rules uses next_run_date
  delete cleaned.date

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'cadence')) {
    const cadence = typeof body?.cadence === 'string' ? body.cadence.trim().toLowerCase() : ''
    if (!RECURRING_CADENCES.includes(cadence)) {
      errors.push('Cadence must be daily, weekly, monthly, or yearly')
    } else {
      cleaned.cadence = cadence
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'next_run_date')) {
    const nextRun = typeof body?.next_run_date === 'string' ? body.next_run_date.trim() : ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextRun)) {
      errors.push('Next run date must be in YYYY-MM-DD format')
    } else {
      const parsed = new Date(`${nextRun}T00:00:00Z`)
      if (Number.isNaN(parsed.getTime())) {
        errors.push('Next run date is invalid')
      } else {
        cleaned.next_run_date = nextRun
        if (!Object.prototype.hasOwnProperty.call(body, 'anchor_day')) {
          cleaned.anchor_day = Number(nextRun.slice(8, 10))
        }
      }
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'anchor_day')) {
    const anchor = Number(body.anchor_day)
    if (!Number.isInteger(anchor) || anchor < 1 || anchor > 31) {
      errors.push('Anchor day must be an integer between 1 and 31')
    } else {
      cleaned.anchor_day = anchor
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'end_date')) {
    const rawEnd = body?.end_date
    if (rawEnd === null || rawEnd === undefined || rawEnd === '') {
      cleaned.end_date = null
    } else if (typeof rawEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawEnd.trim())) {
      cleaned.end_date = rawEnd.trim()
    } else {
      errors.push('End date must be in YYYY-MM-DD format or empty')
    }
  }

  if (!partial || Object.prototype.hasOwnProperty.call(body, 'execution_mode')) {
    const mode =
      typeof body?.execution_mode === 'string'
        ? body.execution_mode.trim().toLowerCase()
        : partial
          ? ''
          : 'queue_inbox'
    if (!RECURRING_EXECUTION_MODES.includes(mode)) {
      errors.push('Execution mode must be "auto_log" or "queue_inbox"')
    } else {
      cleaned.execution_mode = mode
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'is_active')) {
    cleaned.is_active = Boolean(body.is_active)
  }

  return { errors, cleaned }
}

export function listRules(req, res) {
  processDueRecurringRules({ userId: req.user.id })
  const rules = recurringRuleModel.listByUser(req.user.id)
  return res.json({ rules })
}

export function createRule(req, res) {
  const { errors, cleaned } = validateRuleFields(req.body || {}, req.user.id, { partial: false })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const rule = recurringRuleModel.createRule({
    userId: req.user.id,
    walletId: cleaned.wallet_id,
    toWalletId: cleaned.to_wallet_id ?? null,
    type: cleaned.type,
    amount: cleaned.amount,
    transferFee: cleaned.transfer_fee ?? 0,
    category: cleaned.category,
    note: cleaned.note,
    cadence: cleaned.cadence,
    anchorDay: cleaned.anchor_day,
    nextRunDate: cleaned.next_run_date,
    endDate: cleaned.end_date ?? null,
    executionMode: cleaned.execution_mode,
    isActive: cleaned.is_active !== undefined ? cleaned.is_active : true,
  })

  // If next_run_date is already today or earlier, catch up immediately
  if (rule.is_active && rule.next_run_date <= getTodayDateString()) {
    processDueRecurringRules({ userId: req.user.id })
  }

  const latest = recurringRuleModel.findByIdForUser(rule.id, req.user.id)
  return res.status(201).json({ rule: latest })
}

export function updateRule(req, res) {
  const existing = recurringRuleModel.findByIdForUser(req.params.id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Recurring rule not found' })
  }

  const { errors, cleaned } = validateRuleFields(req.body || {}, req.user.id, {
    partial: true,
    existing,
  })
  if (errors.length > 0) {
    return res.status(400).json({ error: errors[0], errors })
  }

  const rule = recurringRuleModel.updateRule(req.params.id, req.user.id, cleaned)
  return res.json({ rule })
}

export function deleteRule(req, res) {
  const deleted = recurringRuleModel.deleteRule(req.params.id, req.user.id)
  if (!deleted) {
    return res.status(404).json({ error: 'Recurring rule not found' })
  }
  return res.json({ deleted: true, id: req.params.id })
}

export function runRuleNow(req, res) {
  const existing = recurringRuleModel.findByIdForUser(req.params.id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Recurring rule not found' })
  }

  const occurrenceDate = getTodayDateString()
  const result = executeRuleOccurrence(existing, occurrenceDate)
  const updatedRule = recurringRuleModel.findByIdForUser(existing.id, req.user.id)

  return res.status(201).json({
    rule: updatedRule,
    transaction: result.transaction,
    inbox_item: result.inboxItem,
  })
}
