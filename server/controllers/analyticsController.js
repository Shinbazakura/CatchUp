import * as budgetModel from '../models/budgetModel.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { processDueRecurringRules } from '../services/schedulerService.js'

function getCurrentMonth() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function getMonthBounds(monthStr) {
  const month = /^\d{4}-\d{2}$/.test(monthStr || '') ? monthStr : getCurrentMonth()
  const year = Number(month.slice(0, 4))
  const mon = Number(month.slice(5, 7))
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate()
  return {
    month,
    date_from: `${month}-01`,
    date_to: `${month}-${String(lastDay).padStart(2, '0')}`,
  }
}

export async function getOverview(req, res) {
  await processDueRecurringRules({ userId: req.user.id })
  const { month, date_from, date_to } = getMonthBounds(
    typeof req.query?.month === 'string' ? req.query.month : undefined,
  )
  const walletId =
    typeof req.query?.wallet_id === 'string' && req.query.wallet_id
      ? req.query.wallet_id
      : undefined
  const includeAdjustments =
    req.query?.include_adjustments === 'false' || req.query?.include_adjustments === '0'
      ? false
      : true

  const [summary, budgetStatus, wallets] = await Promise.all([
    transactionModel.getSummaryByUser(req.user.id, {
      date_from,
      date_to,
      wallet_id: walletId,
      include_adjustments: includeAdjustments,
    }),
    budgetModel.getBudgetStatusForMonth(req.user.id, {
      month,
      wallet_id: walletId,
      include_adjustments: includeAdjustments,
    }),
    walletModel.listByUser(req.user.id),
  ])

  const budgetMap = new Map(budgetStatus.categories.map((b) => [b.category.toLowerCase(), b]))

  const expenseCategories = summary.by_category
    .filter((row) => row.type === 'expense')
    .map((row) => {
      const budget = budgetMap.get(row.category.toLowerCase()) || null
      const share =
        summary.total_expense > 0
          ? Math.round((row.total_amount / summary.total_expense) * 1000) / 10
          : 0
      return {
        category: row.category,
        total_amount: row.total_amount,
        transaction_count: row.transaction_count,
        share_percent: share,
        budget,
      }
    })

  const savingsRate =
    summary.total_income > 0
      ? Math.round(((summary.total_income - summary.total_expense) / summary.total_income) * 1000) /
        10
      : null

  return res.json({
    month,
    date_from,
    date_to,
    include_adjustments: includeAdjustments,
    kpis: {
      total_income: summary.total_income,
      total_expense: summary.total_expense,
      net: summary.net,
      savings_rate: savingsRate,
      transfer_volume: summary.transfer_volume,
      total_transfer_fees: summary.total_transfer_fees,
      transaction_count: summary.transaction_count,
    },
    top_expense_categories: expenseCategories,
    budgets: budgetStatus,
    wallets,
  })
}

export async function getTrend(req, res) {
  await processDueRecurringRules({ userId: req.user.id })
  const months = Number(req.query?.months) || 6
  const walletId =
    typeof req.query?.wallet_id === 'string' && req.query.wallet_id
      ? req.query.wallet_id
      : undefined
  const endMonth = typeof req.query?.end_month === 'string' ? req.query.end_month : undefined
  const includeAdjustments =
    req.query?.include_adjustments === 'false' || req.query?.include_adjustments === '0'
      ? false
      : true

  const series = await transactionModel.getMonthlyTrendByUser(req.user.id, {
    months,
    wallet_id: walletId,
    include_adjustments: includeAdjustments,
    endMonth,
  })

  return res.json({ months: series.length, series })
}
