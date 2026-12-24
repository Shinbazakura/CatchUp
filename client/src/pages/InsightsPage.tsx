import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  PiggyBank,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import {
  formatCompactCurrency,
  formatCurrency,
  formatMonth,
  formatShortMonth,
  getCurrentMonthString,
  shiftMonth,
} from '../lib/format'
import type { AnalyticsOverview, BudgetEntry, TrendPoint } from '../types'

function BudgetBar({ entry, currency, locale }: { entry: BudgetEntry; currency: string; locale: string }) {
  const pct = Math.min(entry.percent, 100)
  const barColor =
    entry.status === 'over'
      ? 'bg-rose-500'
      : entry.status === 'warning'
        ? 'bg-amber-500'
        : 'bg-emerald-500'

  const textColor =
    entry.status === 'over'
      ? 'text-rose-600 dark:text-rose-400'
      : entry.status === 'warning'
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-emerald-600 dark:text-emerald-400'

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-stone-600 dark:text-stone-400">
          {formatCurrency(entry.spent, currency, locale)} of{' '}
          {formatCurrency(entry.monthly_limit, currency, locale)}
        </span>
        <span className={`font-semibold tabular-nums ${textColor}`}>
          {entry.percent.toFixed(0)}%
          {entry.status === 'over' ? ' (Over)' : entry.status === 'warning' ? ' (Near limit)' : ''}
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

export function InsightsPage() {
  const { config } = useAuth()
  const { resolvedTheme } = useTheme()
  const { wallets, categories, dataVersion } = useAppData()
  const { addToast } = useToast()

  const [tab, setTab] = useState<'analytics' | 'budgets'>('analytics')
  const [month, setMonth] = useState(getCurrentMonthString())
  const [walletId, setWalletId] = useState('')
  const [includeAdjustments, setIncludeAdjustments] = useState(true)

  const [overview, setOverview] = useState<AnalyticsOverview | null>(null)
  const [trend, setTrend] = useState<TrendPoint[]>([])
  const [loading, setLoading] = useState(true)

  // Budget form state
  const [budgetCategory, setBudgetCategory] = useState<string>('__OVERALL__')
  const [customCategory, setCustomCategory] = useState('')
  const [budgetLimit, setBudgetLimit] = useState('')
  const [savingBudget, setSavingBudget] = useState(false)

  const loadInsights = useCallback(async () => {
    setLoading(true)
    try {
      const [ov, tr] = await Promise.all([
        api.getAnalyticsOverview({
          month,
          wallet_id: walletId || undefined,
          include_adjustments: includeAdjustments,
        }),
        api.getAnalyticsTrend({
          months: 6,
          end_month: month,
          wallet_id: walletId || undefined,
          include_adjustments: includeAdjustments,
        }),
      ])
      setOverview(ov)
      setTrend(tr.series)
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to load insights', {
        variant: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [month, walletId, includeAdjustments, addToast])

  useEffect(() => {
    void loadInsights()
  }, [loadInsights, dataVersion])

  const handleSaveBudget = async (e: FormEvent) => {
    e.preventDefault()
    const limitNum = Number(budgetLimit)
    if (!budgetLimit.trim() || !Number.isFinite(limitNum) || limitNum <= 0) {
      addToast('Enter a monthly limit greater than 0', { variant: 'error' })
      return
    }
    const targetCat =
      budgetCategory === '__OVERALL__'
        ? null
        : budgetCategory === '__CUSTOM__'
          ? customCategory.trim()
          : budgetCategory

    if (budgetCategory === '__CUSTOM__' && !targetCat) {
      addToast('Enter a custom category name', { variant: 'error' })
      return
    }

    setSavingBudget(true)
    try {
      await api.upsertBudget(targetCat, limitNum)
      setBudgetLimit('')
      setCustomCategory('')
      await loadInsights()
      addToast(
        targetCat ? `Saved monthly budget for ${targetCat}` : 'Saved overall monthly cap',
        { variant: 'success' },
      )
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to save budget', { variant: 'error' })
    } finally {
      setSavingBudget(false)
    }
  }

  const handleDeleteBudget = async (id: string, label: string) => {
    try {
      await api.deleteBudget(id)
      await loadInsights()
      addToast(`Removed budget for ${label}`, { variant: 'info' })
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to delete budget', { variant: 'error' })
    }
  }

  const chartData = trend.map((pt) => ({
    label: formatShortMonth(pt.month, config.locale),
    Income: pt.total_income,
    Expense: pt.total_expense,
  }))

  const isDark = resolvedTheme === 'dark'
  const axisColor = isDark ? '#a8a29e' : '#78716c'
  const gridColor = isDark ? '#292524' : '#e7e5e4'

  return (
    <div className="space-y-6">
      {/* Header + Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Insights
          </h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Monthly cashflow, category trends, and spending limits (transfers excluded from spend).
          </p>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center gap-1 rounded-xl bg-stone-200/70 p-1 dark:bg-stone-800">
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
              tab === 'analytics'
                ? 'bg-white text-stone-900 shadow-2xs dark:bg-stone-900 dark:text-stone-100'
                : 'text-stone-600 dark:text-stone-400'
            }`}
          >
            Analytics
          </button>
          <button
            type="button"
            onClick={() => setTab('budgets')}
            className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${
              tab === 'budgets'
                ? 'bg-white text-stone-900 shadow-2xs dark:bg-stone-900 dark:text-stone-100'
                : 'text-stone-600 dark:text-stone-400'
            }`}
          >
            Budgets
          </button>
        </div>
      </div>

      {/* Month Picker + Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, -1))}
            aria-label="Previous month"
            className="rounded-xl border border-stone-200 p-2 text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-36 text-center text-sm font-semibold text-stone-900 dark:text-stone-100">
            {formatMonth(month, config.locale)}
          </span>
          <button
            type="button"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            aria-label="Next month"
            className="rounded-xl border border-stone-200 p-2 text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={walletId}
            onChange={(e) => setWalletId(e.target.value)}
            aria-label="Scope analytics by wallet"
            className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          >
            <option value="">All wallets</option>
            {wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-stone-600 dark:text-stone-300">
            <input
              type="checkbox"
              checked={includeAdjustments}
              onChange={(e) => setIncludeAdjustments(e.target.checked)}
              className="h-4 w-4 rounded border-stone-300 accent-indigo-600"
            />
            Include adjustments
          </label>
        </div>
      </div>

      {loading || !overview ? (
        <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-white py-20 text-stone-500 dark:border-stone-800 dark:bg-stone-900">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading insights…
        </div>
      ) : tab === 'analytics' ? (
        <div className="space-y-6">
          {/* KPI Cards */}
          <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-stone-400">
                <TrendingUp className="h-4 w-4 text-emerald-500" />
                Income
              </div>
              <div className="mt-1.5 text-lg font-bold tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-xl">
                {formatCurrency(overview.kpis.total_income, config.currency, config.locale)}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-stone-400">
                <TrendingDown className="h-4 w-4 text-rose-500" />
                Expense
              </div>
              <div className="mt-1.5 text-lg font-bold tabular-nums text-rose-600 dark:text-rose-400 sm:text-xl">
                {formatCurrency(overview.kpis.total_expense, config.currency, config.locale)}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                Net Cashflow
              </div>
              <div
                className={`mt-1.5 text-lg font-bold tabular-nums sm:text-xl ${
                  overview.kpis.net < 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-stone-900 dark:text-stone-100'
                }`}
              >
                {overview.kpis.net > 0 ? '+' : ''}
                {formatCurrency(overview.kpis.net, config.currency, config.locale)}
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <div className="flex items-center gap-1.5 text-xs font-medium text-stone-500 dark:text-stone-400">
                <PiggyBank className="h-4 w-4 text-indigo-500" />
                Savings Rate
              </div>
              <div className="mt-1.5 text-lg font-bold tabular-nums text-stone-900 dark:text-stone-100 sm:text-xl">
                {overview.kpis.savings_rate !== null ? `${overview.kpis.savings_rate}%` : '—'}
              </div>
            </div>
          </div>

          {overview.kpis.transfer_volume > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-600 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400">
              <ArrowRightLeft className="h-4 w-4 text-indigo-500" />
              <span>
                Internal transfers this month:{' '}
                <strong className="text-stone-900 dark:text-stone-100">
                  {formatCurrency(overview.kpis.transfer_volume, config.currency, config.locale)}
                </strong>{' '}
                (excluded from income & expense;{' '}
                {formatCurrency(overview.kpis.total_transfer_fees, config.currency, config.locale)}{' '}
                in transfer fees included in expenses).
              </span>
            </div>
          )}

          {/* Overall Monthly Budget Banner if configured */}
          {overview.budgets.overall && (
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  Overall Monthly Spending Cap
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('budgets')}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                >
                  Edit budgets →
                </button>
              </div>
              <BudgetBar
                entry={overview.budgets.overall}
                currency={config.currency}
                locale={config.locale}
              />
            </div>
          )}

          {/* 6-Month Cashflow Bar Chart */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
            <h2 className="mb-4 text-base font-semibold text-stone-900 dark:text-stone-100">
              6-Month Income vs Expense
            </h2>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fill: axisColor, fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => formatCompactCurrency(Number(v), config.currency, config.locale)}
                    width={64}
                  />
                  <Tooltip
                    formatter={(value) =>
                      formatCurrency(Number(value), config.currency, config.locale)
                    }
                    contentStyle={{
                      backgroundColor: isDark ? '#1c1917' : '#ffffff',
                      borderColor: isDark ? '#44403c' : '#e7e5e4',
                      borderRadius: '12px',
                      color: isDark ? '#f5f5f4' : '#1c1917',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Income" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={36} />
                  <Bar dataKey="Expense" fill="#f43f5e" radius={[6, 6, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Bottom 2-column grid: Top Expense Categories + Wallet Balances */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Top Expense Categories */}
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <h2 className="mb-4 text-base font-semibold text-stone-900 dark:text-stone-100">
                Top Expense Categories
              </h2>
              {overview.top_expense_categories.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
                  No expenses logged in {formatMonth(month, config.locale)}.
                </p>
              ) : (
                <div className="space-y-4">
                  {overview.top_expense_categories.map((cat) => (
                    <div key={cat.category} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-stone-900 dark:text-stone-100">
                            {cat.category}
                          </span>
                          <span className="text-xs text-stone-400">
                            {cat.share_percent}% · {cat.transaction_count} tx
                          </span>
                        </div>
                        <span className="font-bold tabular-nums text-stone-900 dark:text-stone-100">
                          {formatCurrency(cat.total_amount, config.currency, config.locale)}
                        </span>
                      </div>
                      {cat.budget ? (
                        <BudgetBar
                          entry={cat.budget}
                          currency={config.currency}
                          locale={config.locale}
                        />
                      ) : (
                        <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100 dark:bg-stone-800">
                          <div
                            className="h-full rounded-full bg-indigo-500"
                            style={{ width: `${Math.min(cat.share_percent, 100)}%` }}
                          />
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Wallet Balances */}
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <h2 className="mb-4 text-base font-semibold text-stone-900 dark:text-stone-100">
                Current Wallet Distribution
              </h2>
              {overview.wallets.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
                  No wallets configured yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {overview.wallets.map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between rounded-xl bg-stone-50 px-3.5 py-3 dark:bg-stone-950"
                    >
                      <div>
                        <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                          {w.label}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">
                          {w.transaction_count} tx
                        </div>
                      </div>
                      <div
                        className={`text-sm font-bold tabular-nums ${
                          w.balance < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-stone-900 dark:text-stone-100'
                        }`}
                      >
                        {formatCurrency(w.balance, config.currency, config.locale)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Budgets Tab */
        <div className="space-y-6">
          <form
            onSubmit={handleSaveBudget}
            className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900"
          >
            <h2 className="mb-3 text-base font-semibold text-stone-900 dark:text-stone-100">
              Set Monthly Budget Limit
            </h2>
            <p className="mb-4 text-xs text-stone-500 dark:text-stone-400">
              Budgets automatically recur every month. Updating an existing category overwrites its
              monthly limit.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <select
                value={budgetCategory}
                onChange={(e) => setBudgetCategory(e.target.value)}
                aria-label="Budget category"
                className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
              >
                <option value="__OVERALL__">Overall Monthly Spending Cap</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__CUSTOM__">+ Custom category…</option>
              </select>

              {budgetCategory === '__CUSTOM__' && (
                <input
                  type="text"
                  maxLength={60}
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="Custom category name"
                  className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              )}

              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                required
                value={budgetLimit}
                onChange={(e) => setBudgetLimit(e.target.value)}
                placeholder={`Monthly limit (${config.currency})`}
                className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
              />

              <button
                type="submit"
                disabled={savingBudget}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {savingBudget ? 'Saving…' : 'Save Limit'}
              </button>
            </div>
          </form>

          {/* Overall Cap Card */}
          {overview.budgets.overall && (
            <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                    Overall Monthly Cap
                  </h3>
                  {overview.budgets.overall.status !== 'ok' && (
                    <AlertTriangle
                      className={`h-4 w-4 ${
                        overview.budgets.overall.status === 'over'
                          ? 'text-rose-500'
                          : 'text-amber-500'
                      }`}
                    />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleDeleteBudget(overview.budgets.overall!.id, 'Overall Monthly Cap')
                  }
                  aria-label="Delete overall monthly cap"
                  className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <BudgetBar
                entry={overview.budgets.overall}
                currency={config.currency}
                locale={config.locale}
              />
            </div>
          )}

          {/* Category Budgets */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
            <h3 className="mb-4 text-base font-semibold text-stone-900 dark:text-stone-100">
              Category Budgets ({formatMonth(month, config.locale)})
            </h3>
            {overview.budgets.categories.length === 0 ? (
              <p className="py-8 text-center text-sm text-stone-500 dark:text-stone-400">
                No category budgets set yet. Add one above to track monthly spending limits.
              </p>
            ) : (
              <div className="space-y-4">
                {overview.budgets.categories.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-stone-100 bg-stone-50/70 p-4 dark:border-stone-800 dark:bg-stone-950/60"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                        {entry.category}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBudget(entry.id, entry.category || 'Budget')}
                        aria-label={`Delete ${entry.category} budget`}
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <BudgetBar entry={entry} currency={config.currency} locale={config.locale} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
