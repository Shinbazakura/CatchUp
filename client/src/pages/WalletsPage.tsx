import { AlertTriangle, Check, Pencil, Plus, Trash2, Wallet as WalletIcon, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatCurrency } from '../lib/format'

export function WalletsPage() {
  const { config } = useAuth()
  const { wallets, refreshWallets, bumpDataVersion } = useAppData()
  const { addToast } = useToast()

  const [newLabel, setNewLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabel, setEditLabel] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [walletErrors, setWalletErrors] = useState<Record<string, string>>({})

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

    setCreating(true)
    try {
      await api.createWallet(trimmed)
      setNewLabel('')
      await refreshWallets()
      addToast(`Wallet "${trimmed}" created`, { variant: 'success' })
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create wallet')
    } finally {
      setCreating(false)
    }
  }

  const startEdit = (id: string, label: string) => {
    clearWalletError(id)
    setEditingId(id)
    setEditLabel(label)
  }

  const handleRename = async (id: string) => {
    const trimmed = editLabel.trim()
    if (!trimmed) {
      setWalletErrors((prev) => ({ ...prev, [id]: 'Wallet name cannot be empty.' }))
      return
    }
    setSavingId(id)
    clearWalletError(id)
    try {
      await api.renameWallet(id, trimmed)
      setEditingId(null)
      await refreshWallets()
      bumpDataVersion()
      addToast('Wallet renamed', { variant: 'success' })
    } catch (err) {
      setWalletErrors((prev) => ({
        ...prev,
        [id]: err instanceof Error ? err.message : 'Failed to rename wallet',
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

  const totalNet = wallets.reduce((sum, w) => sum + Number(w.balance || 0), 0)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Wallets</h1>
          <p className="mt-1 text-sm text-stone-500">
            Free-label accounts for cash, bank accounts, and e-wallets. Balances reflect logged
            income minus expenses.
          </p>
        </div>
        {wallets.length > 0 && (
          <div className="text-right">
            <div className="text-xs font-medium text-stone-500">Total Net</div>
            <div
              className={`text-xl font-bold tabular-nums ${
                totalNet < 0 ? 'text-rose-600' : 'text-stone-900'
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
        className="rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs"
      >
        <label htmlFor="new-wallet-label" className="mb-2 block text-sm font-semibold text-stone-800">
          Add a new wallet
        </label>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <input
            id="new-wallet-label"
            type="text"
            maxLength={60}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="e.g. Cash Wallet, BCA, GoPay, OVO"
            className="flex-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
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
          <p role="alert" className="mt-2 text-sm text-rose-600">
            {createError}
          </p>
        )}
      </form>

      {/* Wallets List */}
      {wallets.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center">
          <WalletIcon className="mx-auto mb-3 h-10 w-10 text-stone-300" />
          <h2 className="text-base font-semibold text-stone-900">Create your first wallet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-stone-500">
            Give your first wallet any name you like — such as "Cash", "Main Bank", or "E-Wallet".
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
                className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-3">
                  {isEditing ? (
                    <div className="flex flex-1 items-center gap-2">
                      <input
                        type="text"
                        maxLength={60}
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleRename(wallet.id)
                          }
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        aria-label="Edit wallet label"
                        autoFocus
                        className="flex-1 rounded-lg border border-indigo-400 px-3 py-1.5 text-sm font-semibold text-stone-900 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRename(wallet.id)}
                        aria-label="Save wallet name"
                        className="rounded-lg bg-indigo-600 p-2 text-white hover:bg-indigo-700"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        aria-label="Cancel rename"
                        className="rounded-lg border border-stone-200 p-2 text-stone-600 hover:bg-stone-50"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <h3 className="text-base font-semibold text-stone-900">{wallet.label}</h3>
                        <p className="mt-0.5 text-xs text-stone-500">
                          {wallet.transaction_count} transaction
                          {wallet.transaction_count === 1 ? '' : 's'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => startEdit(wallet.id, wallet.label)}
                          aria-label={`Rename ${wallet.label}`}
                          className="rounded-lg p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(wallet.id, wallet.label)}
                          aria-label={`Delete ${wallet.label}`}
                          className="rounded-lg p-2 text-stone-500 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="mt-4 border-t border-stone-100 pt-3">
                  <div className="text-xs text-stone-500">Net Total</div>
                  <div
                    className={`mt-0.5 text-xl font-bold tabular-nums ${
                      wallet.balance < 0
                        ? 'text-rose-600'
                        : wallet.balance > 0
                          ? 'text-emerald-600'
                          : 'text-stone-900'
                    }`}
                  >
                    {formatCurrency(wallet.balance, config.currency, config.locale)}
                  </div>
                </div>

                {errMsg && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-950"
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
    </div>
  )
}
