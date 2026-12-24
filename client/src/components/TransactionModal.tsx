import { ArrowRightLeft, Trash2, Wallet as WalletIcon, X } from 'lucide-react'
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
  const [transferFee, setTransferFee] = useState('')
  const [walletId, setWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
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
      setTransferFee(transaction.transfer_fee ? String(transaction.transfer_fee) : '')
      setWalletId(transaction.wallet_id)
      setToWalletId(transaction.to_wallet_id || '')
      setCategory(transaction.category)
      setDate(transaction.date)
      setNote(transaction.note || '')
    } else {
      setType('expense')
      setAmount('')
      setTransferFee('')
      const lastWallet = getLastUsedWalletId()
      const defaultWallet = wallets.find((w) => w.id === lastWallet)?.id || wallets[0]?.id || ''
      const secondWallet = wallets.find((w) => w.id !== defaultWallet)?.id || ''
      setWalletId(defaultWallet)
      setToWalletId(secondWallet)
      setCategory('Food')
      setDate(getTodayDateString())
      setNote('')
    }
  }, [open, transaction, wallets])

  if (!open) return null

  const isTransfer = type === 'transfer'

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

    let numericFee = 0
    if (isTransfer) {
      if (!toWalletId) {
        setError('Please select a destination wallet.')
        return
      }
      if (toWalletId === walletId) {
        setError('Source and destination wallets must be different.')
        return
      }
      if (transferFee.trim() !== '') {
        numericFee = Number(transferFee)
        if (!Number.isFinite(numericFee) || numericFee < 0) {
          setError('Transfer fee must be 0 or greater.')
          return
        }
      }
    }

    setSubmitting(true)
    try {
      const payload = {
        wallet_id: walletId,
        to_wallet_id: isTransfer ? toWalletId : null,
        type,
        amount: numericAmount,
        transfer_fee: isTransfer ? numericFee : 0,
        category: isTransfer ? 'Transfer' : category.trim() || 'Other',
        date: date || getTodayDateString(),
        note: note.trim() || null,
      }

      if (transaction) {
        await api.updateTransaction(transaction.id, payload)
        addToast('Transaction updated', { variant: 'success' })
      } else {
        await api.createTransaction(payload)
        setLastUsedWalletId(walletId)
        addToast(isTransfer ? 'Transfer logged' : 'Transaction logged', { variant: 'success' })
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white shadow-2xl dark:bg-stone-900 sm:rounded-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              {isEdit ? 'Transaction Details' : 'Log Entry'}
            </h2>
            {transaction?.is_adjustment && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                Reconciliation
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5">
          {wallets.length === 0 && !isEdit ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center dark:border-amber-900 dark:bg-amber-950/40">
              <WalletIcon className="mx-auto mb-2 h-8 w-8 text-amber-600" />
              <p className="text-sm font-medium text-amber-950 dark:text-amber-100">
                Create your first wallet before logging a transaction.
              </p>
              <Link
                to="/wallets"
                onClick={onClose}
                className="mt-3 inline-flex items-center rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 dark:bg-indigo-600"
              >
                Go to Wallets
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {transaction?.image_url && (
                <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-50 dark:border-stone-800 dark:bg-stone-950">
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
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              {/* 3-way Type toggle */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-stone-100 p-1 dark:bg-stone-800">
                <button
                  type="button"
                  onClick={() => setType('expense')}
                  className={`rounded-lg py-2 text-sm font-semibold transition ${
                    type === 'expense'
                      ? 'bg-white text-rose-600 shadow-xs dark:bg-stone-900 dark:text-rose-400'
                      : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
                  }`}
                >
                  Expense
                </button>
                <button
                  type="button"
                  onClick={() => setType('income')}
                  className={`rounded-lg py-2 text-sm font-semibold transition ${
                    type === 'income'
                      ? 'bg-white text-emerald-600 shadow-xs dark:bg-stone-900 dark:text-emerald-400'
                      : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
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
                  className={`inline-flex items-center justify-center gap-1 rounded-lg py-2 text-sm font-semibold transition ${
                    type === 'transfer'
                      ? 'bg-white text-indigo-600 shadow-xs dark:bg-stone-900 dark:text-indigo-400'
                      : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
                  }`}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  Transfer
                </button>
              </div>

              {isTransfer && wallets.length < 2 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  You need at least two wallets to log a transfer.{' '}
                  <Link to="/wallets" onClick={onClose} className="font-semibold underline">
                    Create another wallet
                  </Link>
                  .
                </div>
              )}

              {/* Amount (+ Transfer Fee when Transfer) */}
              <div className={isTransfer ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : ''}>
                <div>
                  <label
                    htmlFor="tx-amount"
                    className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                  >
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
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>

                {isTransfer && (
                  <div>
                    <label
                      htmlFor="tx-fee"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      Transfer Fee <span className="font-normal text-stone-400">(optional)</span>
                    </label>
                    <input
                      id="tx-fee"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      value={transferFee}
                      onChange={(e) => setTransferFee(e.target.value)}
                      placeholder="0"
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>
                )}
              </div>

              {/* Wallet(s) & Date */}
              {isTransfer ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="tx-wallet"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      From Wallet
                    </label>
                    <select
                      id="tx-wallet"
                      required
                      value={walletId}
                      onChange={(e) => setWalletId(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    >
                      {wallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="tx-to-wallet"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      To Wallet
                    </label>
                    <select
                      id="tx-to-wallet"
                      required
                      value={toWalletId}
                      onChange={(e) => setToWalletId(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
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
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="tx-wallet"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      Wallet
                    </label>
                    <select
                      id="tx-wallet"
                      required
                      value={walletId}
                      onChange={(e) => setWalletId(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    >
                      {wallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="tx-date"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      Date
                    </label>
                    <input
                      id="tx-date"
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>
                </div>
              )}

              {isTransfer && (
                <div>
                  <label
                    htmlFor="tx-date-transfer"
                    className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                  >
                    Date
                  </label>
                  <input
                    id="tx-date-transfer"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>
              )}

              {!isTransfer && (
                <CategoryField
                  id="tx-category"
                  value={category}
                  onChange={setCategory}
                  categories={categories}
                />
              )}

              <div>
                <label
                  htmlFor="tx-note"
                  className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                >
                  Note <span className="font-normal text-stone-400">(optional)</span>
                </label>
                <textarea
                  id="tx-note"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={
                    isTransfer ? 'e.g. ATM withdrawal, GoPay top-up' : 'Merchant name or summary'
                  }
                  className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-stone-100 pt-4 dark:border-stone-800">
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
                        className="rounded-xl border border-stone-300 px-3 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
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
                    className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || (isTransfer && wallets.length < 2)}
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
