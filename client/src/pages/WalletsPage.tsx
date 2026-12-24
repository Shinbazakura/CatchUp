import {
  AlertTriangle,
  Check,
  Pencil,
  Plus,
  Scale,
  Trash2,
  Wallet as WalletIcon,
  X,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatCurrency, getTodayDateString } from '../lib/format'
import type { Wallet } from '../types'

export function WalletsPage() {
  const { config } = useAuth()
  const { wallets, refreshWallets, bumpDataVersion } = useAppData()
  const { addToast } = useToast()

  const [newLabel, setNewLabel] = useState('')
  const [newInitial, setNewInitial] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [editInitial, setEditInitial] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [walletErrors, setWalletErrors] = useState<Record<string, string>>({})

  const [reconcileTarget, setReconcileTarget] = useState<Wallet | null>(null)
  const [actualBalance, setActualBalance] = useState('')
  const [reconcileNote, setReconcileNote] = useState('Balance reconciliation')
  const [reconciling, setReconciling] = useState(false)
  const [reconcileError, setReconcileError] = useState<string | null>(null)

  const clearWalletError = (id: string) => {
    setWalletErrors((prev) => {
      if (!prev[id]) return prev
      const next = { ...prev }
      delete next[id]
      return next
    })
  }

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setCreateError(null)
    const trimmed = newLabel.trim()
    if (!trimmed) {
      setCreateError('Please enter a wallet name.')
      return
    }
    const initialNum = newInitial.trim() === '' ? 0 : Number(newInitial)
    if (!Number.isFinite(initialNum)) {
      setCreateError('Opening balance must be a valid number.')
      return
    }

    setCreating(true)
    try {
      await api.createWallet(trimmed, initialNum)
      setNewLabel('')
      setNewInitial('')
      await refreshWallets()
      addToast(`Wallet "${trimmed}" created`, { variant: 'success' })
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create wallet')
    } finally {
      setCreating(false)
    }
  }

  const startEdit = (wallet: Wallet) => {
    clearWalletError(wallet.id)
    setEditingId(wallet.id)
    setEditLabel(wallet.label)
    setEditInitial(String(wallet.initial_balance ?? 0))
  }

  const handleSaveEdit = async (id: string) => {
    const trimmed = editLabel.trim()
    if (!trimmed) {
      setWalletErrors((prev) => ({ ...prev, [id]: 'Wallet name cannot be empty.' }))
      return
    }
    const initNum = editInitial.trim() === '' ? 0 : Number(editInitial)
    if (!Number.isFinite(initNum)) {
      setWalletErrors((prev) => ({ ...prev, [id]: 'Opening balance must be a valid number.' }))
      return
    }

    setSavingId(id)
    clearWalletError(id)
    try {
      await api.updateWallet(id, { label: trimmed, initial_balance: initNum })
      setEditingId(null)
      await refreshWallets()
      bumpDataVersion()
      addToast('Wallet updated', { variant: 'success' })
    } catch (err) {
      setWalletErrors((prev) => ({
        ...prev,
        [id]: err instanceof Error ? err.message : 'Failed to update wallet',
      }))
    } finally {
      setSavingId(null)
    }
  }

  const handleDelete = async (id: string, label: string) => {
    clearWalletError(id)
    setSavingId(id)
    try {
      await api.deleteWallet(id)
      await refreshWallets()
      addToast(`Wallet "${label}" deleted`, { variant: 'info' })
    } catch (err) {
      setWalletErrors((prev) => ({
        ...prev,
        [id]: err instanceof Error ? err.message : 'Could not delete wallet',
      }))
    } finally {
      setSavingId(null)
    }
  }

  const openReconcile = (wallet: Wallet) => {
    setReconcileTarget(wallet)
    setActualBalance(String(wallet.balance))
    setReconcileNote('Balance reconciliation')
    setReconcileError(null)
  }

  const handleReconcile = async (e: FormEvent) => {
    e.preventDefault()
    if (!reconcileTarget) return
    setReconcileError(null)
    const parsed = Number(actualBalance)
    if (actualBalance.trim() === '' || !Number.isFinite(parsed)) {
      setReconcileError('Please enter a valid actual balance.')
      return
    }

    setReconciling(true)
    try {
      const res = await api.reconcileWallet(reconcileTarget.id, {
        actual_balance: parsed,
        date: getTodayDateString(),
        note: reconcileNote.trim() || 'Balance reconciliation',
      })
      await refreshWallets()
      bumpDataVersion()
      if (res.difference === 0) {
        addToast(`"${reconcileTarget.label}" already matches your real balance!`, {
          variant: 'success',
        })
      } else {
        addToast(
          `Logged ${formatCurrency(Math.abs(res.difference), config.currency, config.locale)} adjustment for "${reconcileTarget.label}"`,
          { variant: 'success' },
        )
      }
      setReconcileTarget(null)
    } catch (err) {
      setReconcileError(err instanceof Error ? err.message : 'Failed to reconcile balance')
    } finally {
      setReconciling(false)
    }
  }

  const totalNet = wallets.reduce((sum, w) => sum + Number(w.balance || 0), 0)
  const previewDiff =
    reconcileTarget && actualBalance.trim() !== '' && Number.isFinite(Number(actualBalance))
      ? Math.round((Number(actualBalance) - Number(reconcileTarget.balance)) * 100) / 100
      : null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Wallets
          </h1>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            Track cash, banks, and e-wallets with opening balances, transfers, and one-tap balance
            reconciliation.
          </p>
        </div>
        {wallets.length > 0 && (
          <div className="text-right">
            <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
              Total Balance
            </div>
            <div
              className={`text-xl font-bold tabular-nums ${
                totalNet < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-stone-900 dark:text-stone-100'
              }`}
            >
              {formatCurrency(totalNet, config.currency, config.locale)}
            </div>
          </div>
        )}
      </div>

      {/* Add Wallet Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs dark:border-stone-800 dark:bg-stone-900"
      >
        <p className="mb-2.5 text-sm font-semibold text-stone-800 dark:text-stone-200">
          Add a new wallet
        </p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_180px_auto]">
          <input
            id="new-wallet-label"
            type="text"
            maxLength={60}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Wallet name (e.g. Cash, BCA, GoPay)"
            aria-label="Wallet name"
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          />
          <input
            id="new-wallet-initial"
            type="number"
            inputMode="decimal"
            step="any"
            value={newInitial}
            onChange={(e) => setNewInitial(e.target.value)}
            placeholder={`Opening (${config.currency})`}
            aria-label="Opening balance"
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          />
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Creating…' : 'Create Wallet'}
          </button>
        </div>
        {createError && (
          <p role="alert" className="mt-2 text-sm text-rose-600 dark:text-rose-400">
            {createError}
          </p>
        )}
      </form>

      {/* Wallets List */}
      {wallets.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center dark:border-stone-800 dark:bg-stone-900">
          <WalletIcon className="mx-auto mb-3 h-10 w-10 text-stone-300 dark:text-stone-700" />
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            Create your first wallet
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-stone-500 dark:text-stone-400">
            Give your first wallet any name and an optional opening balance so CatchUp matches your
            real-world funds from day one.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {wallets.map((wallet) => {
            const isEditing = editingId === wallet.id
            const errMsg = walletErrors[wallet.id]
            const isBusy = savingId === wallet.id

            return (
              <div
                key={wallet.id}
                className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900"
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">
                        Wallet label
                      </label>
                      <input
                        type="text"
                        maxLength={60}
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        autoFocus
                        className="w-full rounded-lg border border-indigo-400 bg-white px-3 py-1.5 text-sm font-semibold text-stone-900 dark:bg-stone-950 dark:text-stone-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-stone-500 dark:text-stone-400">
                        Opening balance ({config.currency})
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        value={editInitial}
                        onChange={(e) => setEditInitial(e.target.value)}
                        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveEdit(wallet.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300"
                      >
                        <X className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                          {wallet.label}
                        </h3>
                        <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                          {wallet.transaction_count} transaction
                          {wallet.transaction_count === 1 ? '' : 's'}
                          {wallet.initial_balance !== 0 && (
                            <>
                              {' '}
                              · Opening:{' '}
                              {formatCurrency(
                                wallet.initial_balance,
                                config.currency,
                                config.locale,
                              )}
                            </>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(wallet)}
                          aria-label={`Edit ${wallet.label}`}
                          className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(wallet.id, wallet.label)}
                          aria-label={`Delete ${wallet.label}`}
                          className="rounded-lg p-2 text-stone-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:text-stone-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 flex items-end justify-between gap-3 border-t border-stone-100 pt-3 dark:border-stone-800">
                      <div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">
                          Current Balance
                        </div>
                        <div
                          className={`mt-0.5 text-xl font-bold tabular-nums ${
                            wallet.balance < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : wallet.balance > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-stone-900 dark:text-stone-100'
                          }`}
                        >
                          {formatCurrency(wallet.balance, config.currency, config.locale)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openReconcile(wallet)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
                      >
                        <Scale className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                        Reconcile
                      </button>
                    </div>
                  </>
                )}

                {errMsg && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>{errMsg}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Reconcile Balance Modal */}
      {reconcileTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reconcile wallet balance"
          onClick={() => setReconcileTarget(null)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/55 backdrop-blur-[2px] sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-stone-900 sm:rounded-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                  Reconcile {reconcileTarget.label}
                </h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Enter your real balance to log an auditable adjustment for the gap.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReconcileTarget(null)}
                aria-label="Close reconcile modal"
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleReconcile} className="space-y-4">
              {reconcileError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
                  {reconcileError}
                </div>
              )}

              <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
                <div className="text-xs text-stone-500 dark:text-stone-400">
                  Current Computed Balance
                </div>
                <div className="mt-0.5 text-lg font-bold tabular-nums text-stone-900 dark:text-stone-100">
                  {formatCurrency(reconcileTarget.balance, config.currency, config.locale)}
                </div>
              </div>

              <div>
                <label
                  htmlFor="reconcile-actual"
                  className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                >
                  Actual Real-World Balance ({config.currency})
                </label>
                <input
                  id="reconcile-actual"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  required
                  value={actualBalance}
                  onChange={(e) => setActualBalance(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              {previewDiff !== null && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                    previewDiff === 0
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : previewDiff < 0
                        ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                        : 'border-indigo-200 bg-indigo-50 text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-200'
                  }`}
                >
                  {previewDiff === 0
                    ? 'Matches! No adjustment needed.'
                    : previewDiff < 0
                      ? `Will log an Adjustment expense of ${formatCurrency(Math.abs(previewDiff), config.currency, config.locale)} (untracked spending).`
                      : `Will log an Adjustment income of ${formatCurrency(previewDiff, config.currency, config.locale)}.`}
                </div>
              )}

              <div>
                <label
                  htmlFor="reconcile-note"
                  className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                >
                  Note
                </label>
                <input
                  id="reconcile-note"
                  type="text"
                  maxLength={200}
                  value={reconcileNote}
                  onChange={(e) => setReconcileNote(e.target.value)}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReconcileTarget(null)}
                  className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reconciling}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {reconciling ? 'Applying…' : 'Apply Reconciliation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
