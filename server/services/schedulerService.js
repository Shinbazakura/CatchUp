import crypto from 'crypto'
import { getDB } from '../config/db.js'
import * as jobLockModel from '../models/jobLockModel.js'
import * as recurringRuleModel from '../models/recurringRuleModel.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import * as transactionModel from '../models/transactionModel.js'
import { sweepStalePhotoLeases } from './backlogWorker.js'
import { checkAndSendBacklogNudges } from './nudgeService.js'

const INSTANCE_ID = `sched-${crypto.randomUUID().slice(0, 12)}`
const MAX_CATCHUP_PER_RULE = 36
let intervalHandle = null

export function getTodayDateString() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function computeNextRunDate(currentDateStr, cadence, anchorDay) {
  const [y, m, d] = currentDateStr.split('-').map(Number)
  const safeAnchor = Math.min(Math.max(Number(anchorDay) || d, 1), 31)

  if (cadence === 'daily') {
    const next = new Date(Date.UTC(y, m - 1, d + 1))
    return next.toISOString().slice(0, 10)
  }

  if (cadence === 'weekly') {
    const next = new Date(Date.UTC(y, m - 1, d + 7))
    return next.toISOString().slice(0, 10)
  }

  if (cadence === 'monthly') {
    const targetYear = m === 12 ? y + 1 : y
    const targetMonth = m === 12 ? 1 : m + 1
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate()
    const clampedDay = Math.min(safeAnchor, lastDay)
    return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
  }

  if (cadence === 'yearly') {
    const targetYear = y + 1
    const lastDay = new Date(Date.UTC(targetYear, m, 0)).getUTCDate()
    const clampedDay = Math.min(safeAnchor, lastDay)
    return `${targetYear}-${String(m).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
  }

  throw new Error(`Unsupported cadence: ${cadence}`)
}

export async function executeRuleOccurrence(rule, occurrenceDate) {
  const db = getDB()
  return db.transaction(async (trx) => {
    let transaction = null
    let inboxItem = null

    if (rule.execution_mode === 'auto_log') {
      transaction = await transactionModel.createTransaction(
        {
          userId: rule.user_id,
          walletId: rule.wallet_id,
          toWalletId: rule.type === 'transfer' ? rule.to_wallet_id : null,
          type: rule.type,
          amount: rule.amount,
          transferFee: rule.type === 'transfer' ? rule.transfer_fee : 0,
          category: rule.type === 'transfer' ? 'Transfer' : rule.category,
          note: rule.note,
          date: occurrenceDate,
          recurringRuleId: rule.id,
        },
        trx,
      )
    } else {
      inboxItem = await reviewInboxModel.createInboxItem(
        {
          userId: rule.user_id,
          source: 'recurring',
          imageUrl: null,
          llmResult: null,
          draftPayload: {
            wallet_id: rule.wallet_id,
            to_wallet_id: rule.type === 'transfer' ? rule.to_wallet_id : null,
            type: rule.type,
            amount: rule.amount,
            transfer_fee: rule.type === 'transfer' ? rule.transfer_fee : 0,
            category: rule.type === 'transfer' ? 'Transfer' : rule.category,
            note: rule.note,
            date: occurrenceDate,
          },
          sourceMetadata: {
            rule_id: rule.id,
            cadence: rule.cadence,
            wallet_label: rule.wallet_label,
            to_wallet_label: rule.to_wallet_label || null,
          },
          recurringRuleId: rule.id,
        },
        trx,
      )
    }

    const nextRunDate = computeNextRunDate(occurrenceDate, rule.cadence, rule.anchor_day)
    const shouldStayActive = !rule.end_date || nextRunDate <= rule.end_date
    await recurringRuleModel.markRuleAdvanced(
      rule.id,
      {
        nextRunDate,
        isActive: shouldStayActive,
      },
      trx,
    )

    return { transaction, inboxItem, nextRunDate, isActive: shouldStayActive }
  })
}

export async function processDueRecurringRules({
  userId = null,
  today = getTodayDateString(),
} = {}) {
  const lockKey = userId ? `recurring_user_${userId}` : 'recurring_scheduler'
  const acquired = await jobLockModel.acquireLease(lockKey, INSTANCE_ID, 60000)
  if (!acquired) return 0

  let generated = 0
  try {
    const dueRules = await recurringRuleModel.findDueRules(today, userId)
    for (const initialRule of dueRules) {
      let rule = initialRule
      let iterations = 0
      while (rule.is_active && rule.next_run_date <= today && iterations < MAX_CATCHUP_PER_RULE) {
        if (rule.end_date && rule.next_run_date > rule.end_date) {
          await recurringRuleModel.markRuleAdvanced(rule.id, {
            nextRunDate: rule.next_run_date,
            isActive: false,
          })
          break
        }

        const result = await executeRuleOccurrence(rule, rule.next_run_date)
        generated++
        iterations++
        rule = {
          ...rule,
          next_run_date: result.nextRunDate,
          is_active: result.isActive,
        }
      }
    }
  } finally {
    await jobLockModel.releaseLease(lockKey, INSTANCE_ID)
  }

  return generated
}

async function runScheduledTick() {
  try {
    await processDueRecurringRules()
  } catch (err) {
    console.error('[CatchUp] Scheduled recurring check error:', err.message)
  }

  try {
    await sweepStalePhotoLeases()
  } catch (err) {
    console.warn('[CatchUp] Stale photo lease sweep warning:', err.message)
  }

  try {
    await checkAndSendBacklogNudges()
  } catch (err) {
    console.warn('[CatchUp] Scheduled nudge check warning:', err.message)
  }
}

export function startScheduler() {
  if (intervalHandle) return

  void runScheduledTick()

  // Run hourly for due recurring bills, stale photo leases, and webhook nudges
  intervalHandle = setInterval(() => {
    void runScheduledTick()
  }, 60 * 60 * 1000)

  if (typeof intervalHandle.unref === 'function') {
    intervalHandle.unref()
  }
}

export function stopScheduler() {
  if (intervalHandle) {
    clearInterval(intervalHandle)
    intervalHandle = null
  }
}
