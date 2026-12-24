import {
  ArrowRight,
  ArrowRightLeft,
  CalendarClock,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
  Wallet as WalletIcon,
  X,
  Zap,
} from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { CategoryField } from '../components/CategoryField'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatCurrency, formatDate, getTodayDateString } from '../lib/format'
import type {
  RecurringCadence,
  RecurringExecutionMode,
  RecurringRule,
  TransactionType,
} from '../types'

export function RecurringPage() {
  const { config } = useAuth()
  const { wallets, categories, refreshWallets, refreshBacklog, bumpDataVersion } = useAppData()
  const { addToast } = useToast()

  const [rules, setRules] = useState<RecurringRule[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null)

  const [type, setType] = useState<TransactionType>('expense')
  const [amount, setAmount] = useState('')
  const [transferFee, setTransferFee] = useState('')
  const [walletId, setWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
  const [category, setCategory] = useState('Bills')
  const [note, setNote] = useState('')
  const [cadence, setCadence] = useState<RecurringCadence>('monthly')
  const [nextRunDate, setNextRunDate] = useState(getTodayDateString())
  const [endDate, setEndDate] = useState('')
  const [executionMode, setExecutionMode] = useState<RecurringExecutionMode>('queue_inbox')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const loadRules = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.listRecurringRules()
      setRules(res.rules)
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to load recurring rules', {
        variant: 'error',
      })
    } finally {
      setLoading(false)
    }
  }, [addToast])

  useEffect(() => {
    void loadRules()
  }, [loadRules])

  const openCreateModal = () => {
    setEditingRule(null)
    setFormError(null)
    setType('expense')
    setAmount('')
    setTransferFee('')
    const first = wallets[0]?.id || ''
    const second = wallets.find((w) => w.id !== first)?.id || ''
    setWalletId(first)
    setToWalletId(second)
    setCategory('Bills')
    setNote('')
    setCadence('monthly')
    setNextRunDate(getTodayDateString())
    setEndDate('')
    setExecutionMode('queue_inbox')
    setModalOpen(true)
  }

  const openEditModal = (rule: RecurringRule) => {
    setEditingRule(rule)
    setFormError(null)
    setType(rule.type)
    setAmount(String(rule.amount))
    setTransferFee(rule.transfer_fee ? String(rule.transfer_fee) : '')
    setWalletId(rule.wallet_id)
    setToWalletId(rule.to_wallet_id || wallets.find((w) => w.id !== rule.wallet_id)?.id || '')
    setCategory(rule.category)
    setNote(rule.note || '')
    setCadence(rule.cadence)
    setNextRunDate(rule.next_run_date)
    setEndDate(rule.end_date || '')
    setExecutionMode(rule.execution_mode)
    setModalOpen(true)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)

    const amountNum = Number(amount)
    if (!amount.trim() || !Number.isFinite(amountNum) || amountNum <= 0) {
      setFormError('Amount must be greater than 0.')
      return
    }
    if (!walletId) {
      setFormError('Please select a wallet.')
      return
    }
    const isTransfer = type === 'transfer'
    if (isTransfer && (!toWalletId || toWalletId === walletId)) {
      setFormError('Select a different destination wallet.')
      return
    }
    const feeNum = isTransfer && transferFee.trim() !== '' ? Number(transferFee) : 0
    if (isTransfer && (!Number.isFinite(feeNum) || feeNum < 0)) {
      setFormError('Transfer fee must be 0 or greater.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        wallet_id: walletId,
        to_wallet_id: isTransfer ? toWalletId : null,
        type,
        amount: amountNum,
        transfer_fee: feeNum,
        category: isTransfer ? 'Transfer' : category.trim() || 'Other',
        note: note.trim() || null,
        cadence,
        next_run_date: nextRunDate,
        end_date: endDate.trim() || null,
        execution_mode: executionMode,
      }

      if (editingRule) {
        await api.updateRecurringRule(editingRule.id, payload)
        addToast('Recurring rule updated', { variant: 'success' })
      } else {
        await api.createRecurringRule(payload)
        addToast('Recurring rule created', { variant: 'success' })
      }

      setModalOpen(false)
      await Promise.all([loadRules(), refreshWallets(), refreshBacklog()])
      bumpDataVersion()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save recurring rule')
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleActive = async (rule: RecurringRule) => {
    setBusyId(rule.id)
    try {
      await api.updateRecurringRule(rule.id, { is_active: !rule.is_active })
      await loadRules()
      addToast(rule.is_active ? 'Rule paused' : 'Rule resumed', { variant: 'info' })
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to update rule', { variant: 'error' })
    } finally {
      setBusyId(null)
    }
  }

  const handleRunNow = async (rule: RecurringRule) => {
    setBusyId(rule.id)
    try {
      const res = await api.runRecurringRuleNow(rule.id)
      await Promise.all([loadRules(), refreshWallets(), refreshBacklog()])
      bumpDataVersion()
      addToast(
        res.transaction
          ? 'Logged recurring entry to history'
          : 'Queued recurring entry in Review Inbox',
        { variant: 'success' },
      )
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to run rule', { variant: 'error' })
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (rule: RecurringRule) => {
    setBusyId(rule.id)
    try {
      await api.deleteRecurringRule(rule.id)
      await loadRules()
      addToast('Recurring rule deleted', { variant: 'info' })
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to delete rule', { variant: 'error' })
    } finally {
      setBusyId(null)
    }
  }

  const isTransfer = type === 'transfer'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Recurring Rules
          </h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Automate salary, rent, subscriptions, or variable bills — either auto-logged or queued
            into your Review Inbox for 1-tap confirmation.
          </p>
        </div>

        {wallets.length > 0 && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            New Rule
          </button>
        )}
      </div>

      {wallets.length === 0 ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6 text-center dark:border-indigo-900 dark:bg-indigo-950/30">
          <WalletIcon className="mx-auto mb-2 h-8 w-8 text-indigo-600 dark:text-indigo-400" />
          <p className="text-sm font-medium text-stone-800 dark:text-stone-200">
            Create at least one wallet before scheduling recurring transactions.
          </p>
          <Link
            to="/wallets"
            className="mt-3 inline-flex rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Go to Wallets
          </Link>
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-white py-16 text-stone-500 dark:border-stone-800 dark:bg-stone-900">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading recurring rules…
        </div>
      ) : rules.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center dark:border-stone-800 dark:bg-stone-900">
          <Repeat className="mx-auto mb-3 h-10 w-10 text-stone-300 dark:text-stone-700" />
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            No recurring rules yet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-stone-500 dark:text-stone-400">
            Schedule monthly rent, internet bills, salary, or auto-transfers so CatchUp never misses
            them.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Create First Rule
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {rules.map((rule) => {
            const busy = busyId === rule.id
            const ruleIsTransfer = rule.type === 'transfer'
            return (
              <div
                key={rule.id}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-5 shadow-2xs dark:bg-stone-900 ${
                  rule.is_active
                    ? 'border-stone-200 dark:border-stone-800'
                    : 'border-stone-200/70 opacity-75 dark:border-stone-800/70'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-base font-semibold text-stone-900 dark:text-stone-100">
                          {rule.note || rule.category}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            rule.is_active
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400'
                          }`}
                        >
                          {rule.is_active ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                        <span className="rounded-md bg-stone-100 px-2 py-0.5 font-medium capitalize text-stone-700 dark:bg-stone-800 dark:text-stone-300">
                          {rule.cadence}
                        </span>
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {rule.execution_mode === 'auto_log' ? 'Auto-log' : 'Queue in Inbox'}
                        </span>
                        <span>·</span>
                        {ruleIsTransfer ? (
                          <span className="inline-flex items-center gap-1">
                            {rule.wallet_label}
                            <ArrowRight className="h-3 w-3" />
                            {rule.to_wallet_label}
                          </span>
                        ) : (
                          <span>
                            {rule.category} · {rule.wallet_label}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className={`shrink-0 text-right text-base font-bold tabular-nums ${
                        ruleIsTransfer
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : rule.type === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {ruleIsTransfer ? '' : rule.type === 'income' ? '+' : '−'}
                      {formatCurrency(rule.amount, config.currency, config.locale)}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400">
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>
                      Next due: <strong className="text-stone-800 dark:text-stone-200">{formatDate(rule.next_run_date, config.locale)}</strong>
                      {rule.end_date ? ` · Ends ${formatDate(rule.end_date, config.locale)}` : ''}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRunNow(rule)}
                      className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-stone-700 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      Run now
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleActive(rule)}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
                    >
                      {rule.is_active ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          Resume
                        </>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(rule)}
                      aria-label="Edit recurring rule"
                      className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(rule)}
                      aria-label="Delete recurring rule"
                      className="rounded-lg p-1.5 text-stone-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Create / Edit Rule Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingRule ? 'Edit recurring rule' : 'Create recurring rule'}
          onClick={() => setModalOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/55 backdrop-blur-[2px] sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white shadow-2xl dark:bg-stone-900 sm:rounded-2xl"
          >
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4 dark:border-stone-800 dark:bg-stone-900">
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                {editingRule ? 'Edit Recurring Rule' : 'New Recurring Rule'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {formError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-stone-100 p-1 dark:bg-stone-800">
                <button
                  type="button"
                  onClick={() => setType('expense')}
                  className={`rounded-lg py-2 text-sm font-semibold ${
                    type === 'expense'
                      ? 'bg-white text-rose-600 shadow-xs dark:bg-stone-900 dark:text-rose-400'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => setType('income')}
                  className={`rounded-lg py-2 text-sm font-semibold ${
                    type === 'income'
                      ? 'bg-white text-emerald-600 shadow-xs dark:bg-stone-900 dark:text-emerald-400'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  Income
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setType('transfer')
                    if (!toWalletId || toWalletId === walletId) {
                      const other = wallets.find((w) => w.id !== walletId)
                      if (other) setToWalletId(other.id)
                    }
                  }}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-sm font-semibold ${
                    type === 'transfer'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-stone-900 dark:text-indigo-400'
                      : 'text-stone-600 dark:text-stone-400'
                  }`}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Transfer
                </button>
              </div>

              <div className={isTransfer ? 'grid grid-cols-2 gap-3' : ''}>
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                    Amount ({config.currency})
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base font-semibold text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                {isTransfer && (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                      Transfer Fee
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={transferFee}
                      onChange={(e) => setTransferFee(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base font-semibold text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                    {isTransfer ? 'From Wallet' : 'Wallet'}
                  </label>
                  <select
                    required
                    value={walletId}
                    onChange={(e) => setWalletId(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  >
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                {isTransfer ? (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                      To Wallet
                    </label>
                    <select
                      required
                      value={toWalletId}
                      onChange={(e) => setToWalletId(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    >
                      <option value="">Select destination…</option>
                      {wallets
                        .filter((w) => w.id !== walletId)
                        .map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label}
                          </option>
                        ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                      Cadence
                    </label>
                    <select
                      value={cadence}
                      onChange={(e) => setCadence(e.target.value as RecurringCadence)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>
                )}
              </div>

              {isTransfer && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                    Cadence
                  </label>
                  <select
                    value={cadence}
                    onChange={(e) => setCadence(e.target.value as RecurringCadence)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  >
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
              )}

              {!isTransfer && (
                <CategoryField
                  id="rec-category"
                  value={category}
                  onChange={setCategory}
                  categories={categories}
                />
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                    Next Run Date
                  </label>
                  <input
                    type="date"
                    required
                    value={nextRunDate}
                    onChange={(e) => setNextRunDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                    End Date <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300">
                  When Due
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setExecutionMode('queue_inbox')}
                    className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                      executionMode === 'queue_inbox'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300'
                    }`}
                  >
                    <div className="font-semibold">Queue in Inbox</div>
                    <div className="mt-0.5 opacity-75">Review & edit amount before posting</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExecutionMode('auto_log')}
                    className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                      executionMode === 'auto_log'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200'
                        : 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300'
                    }`}
                  >
                    <div className="font-semibold">Auto-log</div>
                    <div className="mt-0.5 opacity-75">Post automatically to history</div>
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700 dark:text-stone-300">
                  Note / Label
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Monthly Internet, Salary, Apartment Rent"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-stone-100 pt-4 dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {submitting ? 'Saving…' : editingRule ? 'Save Changes' : 'Create Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
