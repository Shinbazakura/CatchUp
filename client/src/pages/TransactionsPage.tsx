import {
  Camera,
  Filter,
  Loader2,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Wallet as WalletIcon,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import { TransactionModal } from '../components/TransactionModal'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatCurrency, formatDate } from '../lib/format'
import type { Transaction, TransactionType } from '../types'

const PAGE_SIZE = 25

export function TransactionsPage() {
  const { config } = useAuth()
  const { wallets, categories, dataVersion, setManualModalOpen } = useAppData()
  const { addToast } = useToast()

  const [walletId, setWalletId] = useState('')
  const [type, setType] = useState<TransactionType | ''>('')
  const [category, setCategory] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [search, setSearch] = useState('')
  const [showFilters, setShowFilters] = useState(false)

  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null)

  const hasActiveFilters = Boolean(walletId || type || category || dateFrom || dateTo || search.trim())

  const [reloadTick, setReloadTick] = useState(0)

  const fetchTransactions = useCallback(
    async (offset = 0, append = false) => {
      if (append) {
        setLoadingMore(true)
      } else {
        setLoading(true)
      }

      try {
        const res = await api.listTransactions({
          wallet_id: walletId || undefined,
          type: type || undefined,
          category: category || undefined,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          search: search.trim() || undefined,
          limit: PAGE_SIZE,
          offset,
        })
        setTransactions((prev) => (append ? [...prev, ...res.items] : res.items))
        setTotal(res.total)
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Failed to load transactions', {
          variant: 'error',
          action: {
            label: 'Retry',
            onClick: () => setReloadTick((n) => n + 1),
          },
        })
      } finally {
        setLoading(false)
        setLoadingMore(false)
      }
    },
    [walletId, type, category, dateFrom, dateTo, search, addToast],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchTransactions(0, false)
    }, search ? 220 : 0)
    return () => window.clearTimeout(timer)
  }, [fetchTransactions, dataVersion, reloadTick, search])

  const resetFilters = () => {
    setWalletId('')
    setType('')
    setCategory('')
    setDateFrom('')
    setDateTo('')
    setSearch('')
  }

  const totalNetBalance = wallets.reduce((sum, w) => sum + Number(w.balance || 0), 0)

  return (
    <div className="space-y-5">
      {/* Wallet Balance Strip or First-Wallet Callout */}
      {wallets.length === 0 ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-6 text-center">
          <WalletIcon className="mx-auto mb-2.5 h-8 w-8 text-indigo-600" />
          <h2 className="text-base font-semibold text-stone-900">Create your first wallet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-stone-600">
            Add your physical wallet, bank account, or e-wallet so you can start logging expenses
            and confirming receipts.
          </p>
          <Link
            to="/wallets"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            Create Wallet
          </Link>
        </div>
      ) : (
        <section aria-label="Wallet balances" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-medium tracking-wide text-stone-500 uppercase">
                Combined Net Balance
              </p>
              <p
                className={`text-2xl font-bold tracking-tight sm:text-3xl ${
                  totalNetBalance < 0 ? 'text-rose-600' : 'text-stone-900'
                }`}
              >
                {formatCurrency(totalNetBalance, config.currency, config.locale)}
              </p>
            </div>
            <Link
              to="/wallets"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Manage wallets ({wallets.length}) →
            </Link>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setWalletId('')}
              className={`shrink-0 rounded-xl border px-3.5 py-2 text-left text-xs font-semibold transition ${
                walletId === ''
                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                  : 'border-stone-200 bg-white text-stone-700 hover:border-stone-300'
              }`}
            >
              All Wallets
            </button>
            {wallets.map((w) => {
              const active = walletId === w.id
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setWalletId(active ? '' : w.id)}
                  className={`shrink-0 rounded-xl border px-3.5 py-2 text-left transition ${
                    active
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900 ring-1 ring-indigo-600'
                      : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300'
                  }`}
                >
                  <div className="text-xs font-semibold">{w.label}</div>
                  <div
                    className={`mt-0.5 text-xs font-medium ${
                      w.balance < 0 ? 'text-rose-600' : 'text-stone-500'
                    }`}
                  >
                    {formatCurrency(w.balance, config.currency, config.locale)}
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* Search & Filters */}
      <section
        aria-label="Filter transactions"
        className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs sm:p-4"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notes or categories…"
              aria-label="Search transactions"
              className="w-full rounded-xl border border-stone-200 bg-stone-50 py-2 pr-3 pl-9 text-sm text-stone-900 placeholder:text-stone-400 focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
              showFilters || hasActiveFilters
                ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Filter className="h-4 w-4" />
            Filters
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold text-stone-500 hover:bg-stone-100 hover:text-stone-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {showFilters && (
          <div className="mt-3 grid grid-cols-1 gap-3 border-t border-stone-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="filter-type" className="mb-1 block text-xs font-medium text-stone-500">
                Type
              </label>
              <select
                id="filter-type"
                value={type}
                onChange={(e) => setType(e.target.value as TransactionType | '')}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900"
              >
                <option value="">All types</option>
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </div>

            <div>
              <label htmlFor="filter-cat" className="mb-1 block text-xs font-medium text-stone-500">
                Category
              </label>
              <select
                id="filter-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900"
              >
                <option value="">All categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-from" className="mb-1 block text-xs font-medium text-stone-500">
                From date
              </label>
              <input
                id="filter-from"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900"
              />
            </div>

            <div>
              <label htmlFor="filter-to" className="mb-1 block text-xs font-medium text-stone-500">
                To date
              </label>
              <input
                id="filter-to"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900"
              />
            </div>
          </div>
        )}
      </section>

      {/* Transactions List */}
      <section aria-label="Transaction history">
        {loading ? (
          <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-white py-16 text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
            Loading transactions…
          </div>
        ) : transactions.length === 0 ? (
          <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center">
            <ReceiptText className="mx-auto mb-3 h-10 w-10 text-stone-300" />
            <h3 className="text-base font-semibold text-stone-900">No transactions found</h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-stone-500">
              {hasActiveFilters
                ? 'No entries match your active filters. Try clearing or widening them.'
                : 'Snap a receipt or add a manual entry to start tracking your spending.'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
              >
                Reset Filters
              </button>
            ) : wallets.length > 0 ? (
              <button
                type="button"
                onClick={() => setManualModalOpen(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <Plus className="h-4 w-4" />
                Add First Entry
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="space-y-2.5 md:hidden">
              {transactions.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => setSelectedTx(tx)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs active:bg-stone-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-stone-900">
                        {tx.note || tx.category}
                      </span>
                      {tx.image_url && (
                        <Camera
                          className="h-3.5 w-3.5 shrink-0 text-indigo-500"
                          aria-label="Has receipt photo"
                        />
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
                      <span className="rounded-md bg-stone-100 px-2 py-0.5 font-medium text-stone-700">
                        {tx.category}
                      </span>
                      <span>·</span>
                      <span>{tx.wallet_label}</span>
                      <span>·</span>
                      <span>{formatDate(tx.date, config.locale)}</span>
                    </div>
                  </div>
                  <div
                    className={`shrink-0 text-right text-sm font-bold tabular-nums ${
                      tx.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {tx.type === 'income' ? '+' : '−'}
                    {formatCurrency(tx.amount, config.currency, config.locale)}
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop Data Table */}
            <div className="hidden overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xs md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50/80 text-xs font-semibold tracking-wide text-stone-500 uppercase">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Note</th>
                    <th className="px-4 py-3">Wallet</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {transactions.map((tx) => (
                    <tr
                      key={tx.id}
                      tabIndex={0}
                      onClick={() => setSelectedTx(tx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setSelectedTx(tx)
                        }
                      }}
                      className="cursor-pointer transition hover:bg-stone-50/90 focus:bg-indigo-50/50 focus:outline-none"
                    >
                      <td className="whitespace-nowrap px-4 py-3.5 text-stone-600">
                        {formatDate(tx.date, config.locale)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span className="inline-flex rounded-lg bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-700">
                          {tx.category}
                        </span>
                      </td>
                      <td className="max-w-xs truncate px-4 py-3.5 text-stone-800">
                        <span className="inline-flex items-center gap-1.5">
                          {tx.image_url && (
                            <Camera
                              className="h-3.5 w-3.5 shrink-0 text-indigo-500"
                              aria-label="Receipt photo attached"
                            />
                          )}
                          <span className="truncate">{tx.note || '—'}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-stone-600">
                        {tx.wallet_label}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums ${
                          tx.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '−'}
                        {formatCurrency(tx.amount, config.currency, config.locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="mt-4 flex items-center justify-between text-xs text-stone-500">
              <span>
                Showing {transactions.length} of {total} transaction{total === 1 ? '' : 's'}
              </span>
              {transactions.length < total && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void fetchTransactions(transactions.length, true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                >
                  {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Load more
                </button>
              )}
            </div>
          </>
        )}
      </section>

      <TransactionModal
        open={Boolean(selectedTx)}
        transaction={selectedTx}
        onClose={() => setSelectedTx(null)}
      />
    </div>
  )
}
