import { AlertTriangle, Check, Loader2, RefreshCw, Trash2, Wallet as WalletIcon, X } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, getLastUsedWalletId, setLastUsedWalletId } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { getTodayDateString } from '../lib/format'
import type { PhotoBacklogItem, TransactionType } from '../types'
import { AuthImage } from './AuthImage'
import { CategoryField } from './CategoryField'

interface BacklogReviewModalProps {
  item: PhotoBacklogItem | null
  onClose: () => void
}

export function BacklogReviewModal({ item, onClose }: BacklogReviewModalProps) {
  const { config } = useAuth()
  const {
    wallets,
    categories,
    refreshWallets,
    refreshCategories,
    refreshBacklog,
    bumpDataVersion,
    retryBacklogItem,
  } = useAppData()
  const { addToast } = useToast()

  const [type, setType] = useState<TransactionType>('expense')
  const [amount, setAmount] = useState('')
  const [walletId, setWalletId] = useState('')
  const [category, setCategory] = useState('Food')
  const [date, setDate] = useState(getTodayDateString())
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [hydratedSignature, setHydratedSignature] = useState<string>('')

  useEffect(() => {
    if (!item) {
      setHydratedSignature('')
      return
    }
    const sig = `${item.id}:${item.llm_result?.parse_status ?? 'none'}:${item.llm_result?.confidence ?? 'none'}`
    if (sig === hydratedSignature) return
    setHydratedSignature(sig)
    setError(null)

    const lastWallet = getLastUsedWalletId()
    const defaultWallet = wallets.find((w) => w.id === lastWallet)?.id || wallets[0]?.id || ''
    setWalletId((prev) => prev || defaultWallet)

    const extracted = item.llm_result?.extracted
    if (item.llm_result?.parse_status === 'ready' && extracted && item.llm_result.confidence !== 'low') {
      setType(extracted.type || 'expense')
      setAmount(extracted.amount ? String(extracted.amount) : '')
      setCategory(extracted.category || 'Other')
      setDate(extracted.date || getTodayDateString())
      setNote(extracted.note || '')
    } else if (!hydratedSignature.startsWith(`${item.id}:`)) {
      // Fresh open on processing / failed / low confidence -> keep amount blank per FR-3
      setType('expense')
      setAmount('')
      setCategory('Other')
      setDate(getTodayDateString())
      setNote('')
    }
  }, [item, wallets, hydratedSignature])

  if (!item) return null

  const parseStatus = item.llm_result?.parse_status ?? 'ready'
  const confidence = item.llm_result?.confidence
  const parseError = item.llm_result?.error

  const handleConfirm = async (e: FormEvent) => {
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
      await api.confirmBacklogItem(item.id, {
        wallet_id: walletId,
        type,
        amount: numericAmount,
        category: category.trim() || 'Other',
        date: date || getTodayDateString(),
        note: note.trim() || null,
      })
      setLastUsedWalletId(walletId)
      addToast('Receipt confirmed and saved to transactions', { variant: 'success' })
      await Promise.all([refreshWallets(), refreshCategories(), refreshBacklog()])
      bumpDataVersion()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm receipt')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDiscard = async () => {
    setSubmitting(true)
    try {
      await api.discardBacklogItem(item.id)
      addToast('Receipt photo discarded', { variant: 'info' })
      await refreshBacklog()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discard photo')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Review receipt photo"
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[94vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Review Receipt</h2>
            <p className="text-xs text-stone-500">
              Confirm extracted fields, edit anything, or leave in Backlog for later.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-6 p-5 md:grid-cols-2">
          {/* Receipt Image Preview */}
          <div className="flex flex-col gap-3">
            <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-100">
              <AuthImage
                imageUrl={item.image_url}
                alt="Uploaded receipt"
                zoomable
                className="max-h-[420px] w-full object-contain"
              />
            </div>

            {parseStatus === 'processing' && (
              <div className="flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-900">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
                <span>Parsing receipt with LLM… You can wait, fill manually, or close to review later.</span>
              </div>
            )}

            {parseStatus === 'failed' && (
              <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    {parseError || 'Could not extract receipt details.'} Fill in the fields manually
                    or retry.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void retryBacklogItem(item.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            )}

            {parseStatus === 'ready' && confidence === 'low' && (
              <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    Low extraction confidence — fields left blank so you can fill them accurately.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void retryBacklogItem(item.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
              </div>
            )}
          </div>

          {/* Confirmation Form */}
          <div>
            {wallets.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
                <WalletIcon className="mx-auto mb-2 h-8 w-8 text-amber-600" />
                <p className="text-sm font-medium text-amber-950">
                  Create a wallet first to confirm this receipt. Your photo stays safely in Backlog.
                </p>
                <Link
                  to="/wallets"
                  onClick={onClose}
                  className="mt-3 inline-flex items-center rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800"
                >
                  Create Wallet
                </Link>
              </div>
            ) : (
              <form onSubmit={handleConfirm} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800"
                  >
                    {error}
                  </div>
                )}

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

                <div>
                  <label htmlFor="review-amount" className="mb-1.5 block text-sm font-medium text-stone-700">
                    Amount ({config.currency})
                  </label>
                  <input
                    id="review-amount"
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

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="review-wallet" className="mb-1.5 block text-sm font-medium text-stone-700">
                      Wallet
                    </label>
                    <select
                      id="review-wallet"
                      required
                      value={walletId}
                      onChange={(e) => setWalletId(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                    >
                      {wallets.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="review-date" className="mb-1.5 block text-sm font-medium text-stone-700">
                      Date
                    </label>
                    <input
                      id="review-date"
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                    />
                  </div>
                </div>

                <CategoryField
                  id="review-category"
                  value={category}
                  onChange={setCategory}
                  categories={categories}
                />

                <div>
                  <label htmlFor="review-note" className="mb-1.5 block text-sm font-medium text-stone-700">
                    Note <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <textarea
                    id="review-note"
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Merchant or receipt summary"
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-2 border-t border-stone-100 pt-4">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Check className="h-4 w-4" />
                    {submitting ? 'Confirming…' : 'Confirm & Save Transaction'}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
                    >
                      Leave in Backlog
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleDiscard}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      <Trash2 className="h-4 w-4" />
                      Discard Photo
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
