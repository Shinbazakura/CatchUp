import { Trash2, Wallet as WalletIcon, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, getLastUsedWalletId, setLastUsedWalletId } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { getTodayDateString } from '../lib/format'
import type { Transaction, TransactionType } from '../types'
import { AuthImage } from './AuthImage'
import { CategoryField } from './CategoryField'

interface TransactionModalProps {
  open: boolean
  transaction?: Transaction | null
  onClose: () => void
  onSaved?: () => void
}

export function TransactionModal({
  open,
  transaction = null,
  onClose,
  onSaved,
}: TransactionModalProps) {
  const { config } = useAuth()
  const { wallets, categories, refreshWallets, refreshCategories, bumpDataVersion } = useAppData()
  const { addToast } = useToast()

  const isEdit = Boolean(transaction)

  const [type, setType] = useState<TransactionType>('expense')
  const [amount, setAmount] = useState('')
  const [walletId, setWalletId] = useState('')
  const [category, setCategory] = useState('Food')
  const [date, setDate] = useState(getTodayDateString())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    if (!open) return
    setError(null)
    setConfirmDelete(false)

    if (transaction) {
      setType(transaction.type)
      setAmount(String(transaction.amount))
      setWalletId(transaction.wallet_id)
      setCategory(transaction.category)
      setDate(transaction.date)
      setNote(transaction.note || '')
    } else {
      setType('expense')
      setAmount('')
      const lastWallet = getLastUsedWalletId()
      const defaultWallet =
        wallets.find((w) => w.id === lastWallet)?.id || wallets[0]?.id || ''
      setWalletId(defaultWallet)
      setCategory('Food')
      setDate(getTodayDateString())
      setNote('')
    }
  }, [open, transaction, wallets])

  if (!open) return null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    const numericAmount = Number(amount)
    if (!amount.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError('Please enter a valid amount greater than 0.')
      return
    }
    if (!walletId) {
      setError('Please select a wallet.')
      return
    }

    setSubmitting(true)
    try {
      const payload = {
        wallet_id: walletId,
        type,
        amount: numericAmount,
        category: category.trim() || 'Other',
        date: date || getTodayDateString(),
        note: note.trim() || null,
      }

      if (transaction) {
        await api.updateTransaction(transaction.id, payload)
        addToast('Transaction updated', { variant: 'success' })
      } else {
        await api.createTransaction(payload)
        setLastUsedWalletId(walletId)
        addToast('Transaction logged', { variant: 'success' })
      }

      await Promise.all([refreshWallets(), refreshCategories()])
      bumpDataVersion()
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async () => {
    if (!transaction) return
    setSubmitting(true)
    try {
      await api.deleteTransaction(transaction.id)
      addToast('Transaction deleted', { variant: 'info' })
      await refreshWallets()
      bumpDataVersion()
      onSaved?.()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete transaction')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? 'Edit transaction' : 'Add transaction'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/50 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4">
          <h2 className="text-lg font-semibold text-stone-900">
            {isEdit ? 'Transaction Details' : 'Log Transaction'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5">
          {wallets.length === 0 && !isEdit ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
              <WalletIcon className="mx-auto mb-2 h-8 w-8 text-amber-600" />
              <p className="text-sm font-medium text-amber-950">
                Create your first wallet before logging a transaction.
              </p>
              <Link
                to="/wallets"
                onClick={onClose}
                className="mt-3 inline-flex items-center rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
              >
                Go to Wallets
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {transaction?.image_url && (
                <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-50">
                  <AuthImage
                    imageUrl={transaction.image_url}
                    alt="Receipt attachment"
                    zoomable
                    className="max-h-56 w-full object-contain"
                  />
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                >
                  {error}
                </div>
              )}

              {/* Type toggle */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-stone-100 p-1">
                <button
                  type="button"
                  onClick={() => setType('expense')}
                  className={`rounded-lg py-2 text-sm font-semibold transition ${
                    type === 'expense'
                      ? 'bg-white text-rose-600 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => setType('income')}
                  className={`rounded-lg py-2 text-sm font-semibold transition ${
                    type === 'income'
                      ? 'bg-white text-emerald-600 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Income
                </button>
              </div>

              {/* Amount */}
              <div>
                <label htmlFor="tx-amount" className="mb-1.5 block text-sm font-medium text-stone-700">
                  Amount ({config.currency})
                </label>
                <input
                  id="tx-amount"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={config.currency === 'IDR' ? '50000' : '12.50'}
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              {/* Wallet & Date */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="tx-wallet" className="mb-1.5 block text-sm font-medium text-stone-700">
                    Wallet
                  </label>
                  <select
                    id="tx-wallet"
                    required
                    value={walletId}
                    onChange={(e) => setWalletId(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                  >
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="tx-date" className="mb-1.5 block text-sm font-medium text-stone-700">
                    Date
                  </label>
                  <input
                    id="tx-date"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                  />
                </div>
              </div>

              {/* Category */}
              <CategoryField
                id="tx-category"
                value={category}
                onChange={setCategory}
                categories={categories}
              />

              {/* Note */}
              <div>
                <label htmlFor="tx-note" className="mb-1.5 block text-sm font-medium text-stone-700">
                  Note <span className="font-normal text-stone-400">(optional)</span>
                </label>
                <textarea
                  id="tx-note"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Merchant name, items, or reminder"
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4">
                {isEdit ? (
                  confirmDelete ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleDelete}
                        className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                      >
                        Confirm delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </button>
                  )
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {submitting ? 'Saving…' : isEdit ? 'Save Changes' : 'Save Entry'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
