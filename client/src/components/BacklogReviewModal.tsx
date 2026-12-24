import {
  AlertTriangle,
  ArrowRightLeft,
  Bot,
  Camera,
  Check,
  Loader2,
  RefreshCw,
  Repeat,
  Trash2,
  Wallet as WalletIcon,
  X,
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, getLastUsedWalletId, setLastUsedWalletId } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { getTodayDateString } from '../lib/format'
import type { InboxItem, TransactionType, Wallet } from '../types'
import { AuthImage } from './AuthImage'
import { CategoryField } from './CategoryField'

interface BacklogReviewModalProps {
  item: InboxItem | null
  onClose: () => void
}

function matchWalletByHint(wallets: Wallet[], hint: string | null | undefined, excludeId = ''): string {
  if (!hint) return ''
  const clean = hint.trim().toLowerCase()
  if (!clean) return ''
  const exact = wallets.find((w) => w.id !== excludeId && w.label.toLowerCase() === clean)
  if (exact) return exact.id
  const partial = wallets.find(
    (w) =>
      w.id !== excludeId &&
      (w.label.toLowerCase().includes(clean) || clean.includes(w.label.toLowerCase())),
  )
  return partial?.id || ''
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
  const [transferFee, setTransferFee] = useState('')
  const [walletId, setWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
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
    const fallbackSecond = wallets.find((w) => w.id !== defaultWallet)?.id || ''

    // Priority 1: Pre-filled draft_payload (MCP agent text draft or recurring rule)
    if (item.draft_payload) {
      const d = item.draft_payload
      const src = d.wallet_id && wallets.some((w) => w.id === d.wallet_id) ? d.wallet_id : defaultWallet
      const dst =
        d.to_wallet_id && wallets.some((w) => w.id === d.to_wallet_id && w.id !== src)
          ? d.to_wallet_id
          : wallets.find((w) => w.id !== src)?.id || ''
      setType(d.type || 'expense')
      setAmount(d.amount ? String(d.amount) : '')
      setTransferFee(d.transfer_fee ? String(d.transfer_fee) : '')
      setWalletId(src)
      setToWalletId(dst)
      setCategory(d.category || (d.type === 'transfer' ? 'Transfer' : 'Other'))
      setDate(d.date || getTodayDateString())
      setNote(d.note || '')
      return
    }

    // Priority 2: Photo LLM extraction result
    const extracted = item.llm_result?.extracted
    if (item.llm_result?.parse_status === 'ready' && extracted && item.llm_result.confidence !== 'low') {
      const matchedSrc =
        matchWalletByHint(wallets, extracted.source_wallet_hint) || defaultWallet
      const matchedDst =
        matchWalletByHint(wallets, extracted.destination_wallet_hint, matchedSrc) ||
        wallets.find((w) => w.id !== matchedSrc)?.id ||
        ''
      setType(extracted.type || 'expense')
      setAmount(extracted.amount ? String(extracted.amount) : '')
      setTransferFee(extracted.transfer_fee ? String(extracted.transfer_fee) : '')
      setWalletId(matchedSrc)
      setToWalletId(matchedDst)
      setCategory(extracted.category || 'Other')
      setDate(extracted.date || getTodayDateString())
      setNote(extracted.note || '')
    } else if (!hydratedSignature.startsWith(`${item.id}:`)) {
      setType('expense')
      setAmount('')
      setTransferFee('')
      setWalletId(defaultWallet)
      setToWalletId(fallbackSecond)
      setCategory('Other')
      setDate(getTodayDateString())
      setNote('')
    }
  }, [item, wallets, hydratedSignature])

  if (!item) return null

  const hasPhoto = Boolean(item.image_url)
  const parseStatus = item.llm_result?.parse_status ?? (hasPhoto ? 'ready' : null)
  const confidence = item.llm_result?.confidence
  const parseError = item.llm_result?.error
  const isTransfer = type === 'transfer'
  const agentNote =
    typeof item.source_metadata?.agent_note === 'string' ? item.source_metadata.agent_note : null
  const tokenLabel =
    typeof item.source_metadata?.token_label === 'string' ? item.source_metadata.token_label : null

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

    let numericFee = 0
    if (isTransfer) {
      if (!toWalletId || toWalletId === walletId) {
        setError('Please select a different destination wallet.')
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
      await api.confirmInboxItem(item.id, {
        wallet_id: walletId,
        to_wallet_id: isTransfer ? toWalletId : null,
        type,
        amount: numericAmount,
        transfer_fee: isTransfer ? numericFee : 0,
        category: isTransfer ? 'Transfer' : category.trim() || 'Other',
        date: date || getTodayDateString(),
        note: note.trim() || null,
      })
      setLastUsedWalletId(walletId)
      addToast('Entry confirmed and saved to history', { variant: 'success' })
      await Promise.all([refreshWallets(), refreshCategories(), refreshBacklog()])
      bumpDataVersion()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm entry')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDiscard = async () => {
    setSubmitting(true)
    try {
      await api.discardInboxItem(item.id)
      addToast('Inbox item discarded', { variant: 'info' })
      await refreshBacklog()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discard item')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Review inbox item"
      className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`max-h-[94vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl dark:bg-stone-900 sm:rounded-2xl ${
          hasPhoto ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4 dark:border-stone-800 dark:bg-stone-900">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Review & Confirm
              </h2>
              {item.source === 'mcp_agent' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-semibold text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                  <Bot className="h-3 w-3" />
                  {tokenLabel || 'MCP Agent'}
                </span>
              ) : item.source === 'recurring' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                  <Repeat className="h-3 w-3" />
                  Recurring
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                  <Camera className="h-3 w-3" />
                  Photo
                </span>
              )}
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              Review details, adjust anything, or leave in Inbox for later.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800 dark:hover:bg-stone-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className={`grid grid-cols-1 gap-6 p-5 ${hasPhoto ? 'md:grid-cols-2' : ''}`}>
          {/* Photo Preview Column (only when image_url exists) */}
          {hasPhoto && (
            <div className="flex flex-col gap-3">
              <div className="overflow-hidden rounded-xl border border-stone-200 bg-stone-100 dark:border-stone-800 dark:bg-stone-950">
                <AuthImage
                  imageUrl={item.image_url}
                  alt="Uploaded receipt"
                  zoomable
                  className="max-h-[420px] w-full object-contain"
                />
              </div>

              {parseStatus === 'processing' && (
                <div className="flex items-center gap-2.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-900 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-200">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600 dark:text-indigo-400" />
                  <span>
                    Parsing receipt with LLM… You can wait, fill manually, or close to review later.
                  </span>
                </div>
              )}

              {parseStatus === 'failed' && (
                <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      {parseError || 'Could not extract receipt details.'} Fill manually or retry.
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
                <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <span>
                      Low extraction confidence — fields left blank so you can enter them accurately.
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
          )}

          {/* Confirmation Form */}
          <div>
            {agentNote && (
              <div className="mb-4 rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-2.5 text-xs text-purple-900 dark:border-purple-900 dark:bg-purple-950/50 dark:text-purple-200">
                <span className="font-semibold">Agent note:</span> {agentNote}
              </div>
            )}

            {wallets.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center dark:border-amber-900 dark:bg-amber-950/40">
                <WalletIcon className="mx-auto mb-2 h-8 w-8 text-amber-600" />
                <p className="text-sm font-medium text-amber-950 dark:text-amber-100">
                  Create a wallet first to confirm this entry. It stays safely in your Inbox.
                </p>
                <Link
                  to="/wallets"
                  onClick={onClose}
                  className="mt-3 inline-flex items-center rounded-xl bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 dark:bg-indigo-600"
                >
                  Create Wallet
                </Link>
              </div>
            ) : (
              <form onSubmit={handleConfirm} className="space-y-4">
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
                  >
                    {error}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-stone-100 p-1 dark:bg-stone-800">
                  <button
                    type="button"
                    onClick={() => setType('expense')}
                    className={`rounded-lg py-2 text-sm font-semibold transition ${
                      type === 'expense'
                        ? 'bg-white text-rose-600 shadow-xs dark:bg-stone-900 dark:text-rose-400'
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400'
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
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400'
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
                        : 'text-stone-600 hover:text-stone-900 dark:text-stone-400'
                    }`}
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Transfer
                  </button>
                </div>

                <div className={isTransfer ? 'grid grid-cols-1 gap-3 sm:grid-cols-2' : ''}>
                  <div>
                    <label
                      htmlFor="review-amount"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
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
                      className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>
                  {isTransfer && (
                    <div>
                      <label
                        htmlFor="review-fee"
                        className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                      >
                        Transfer Fee
                      </label>
                      <input
                        id="review-fee"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        value={transferFee}
                        onChange={(e) => setTransferFee(e.target.value)}
                        placeholder="0"
                        className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-lg font-semibold text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                      />
                    </div>
                  )}
                </div>

                {isTransfer ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="review-wallet"
                        className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                      >
                        From Wallet
                      </label>
                      <select
                        id="review-wallet"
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
                    <div>
                      <label
                        htmlFor="review-to-wallet"
                        className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                      >
                        To Wallet
                      </label>
                      <select
                        id="review-to-wallet"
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
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="review-wallet"
                        className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                      >
                        Wallet
                      </label>
                      <select
                        id="review-wallet"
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

                    <div>
                      <label
                        htmlFor="review-date"
                        className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                      >
                        Date
                      </label>
                      <input
                        id="review-date"
                        type="date"
                        required
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                      />
                    </div>
                  </div>
                )}

                {isTransfer && (
                  <div>
                    <label
                      htmlFor="review-date-t"
                      className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      Date
                    </label>
                    <input
                      id="review-date-t"
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                    />
                  </div>
                )}

                {!isTransfer && (
                  <CategoryField
                    id="review-category"
                    value={category}
                    onChange={setCategory}
                    categories={categories}
                  />
                )}

                <div>
                  <label
                    htmlFor="review-note"
                    className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300"
                  >
                    Note <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <textarea
                    id="review-note"
                    rows={2}
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Merchant or receipt summary"
                    className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  />
                </div>

                <div className="flex flex-col gap-2 border-t border-stone-100 pt-4 dark:border-stone-800">
                  <button
                    type="submit"
                    disabled={submitting || (isTransfer && wallets.length < 2)}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
                  >
                    <Check className="h-4 w-4" />
                    {submitting ? 'Confirming…' : 'Confirm & Save'}
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
                    >
                      Leave in Inbox
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleDiscard}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
                    >
                      <Trash2 className="h-4 w-4" />
                      Discard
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
