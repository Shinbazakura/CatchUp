import {
  AlertTriangle,
  ArrowRightLeft,
  Bot,
  Camera,
  CheckCircle2,
  ImagePlus,
  Inbox,
  Loader2,
  RefreshCw,
  Repeat,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { api } from '../api/client'
import { AuthImage } from '../components/AuthImage'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatCurrency, formatTimestamp } from '../lib/format'
import type { InboxItem, InboxSource, InboxStatus } from '../types'

export function BacklogPage() {
  const { config } = useAuth()
  const {
    pendingBacklog,
    pendingCount,
    uploading,
    uploadReceipts,
    refreshBacklog,
    retryBacklogItem,
    setReviewItem,
  } = useAppData()
  const { addToast } = useToast()

  const [tab, setTab] = useState<InboxStatus>('pending')
  const [sourceFilter, setSourceFilter] = useState<InboxSource | 'all'>('all')
  const [historyItems, setHistoryItems] = useState<InboxItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)

  const loadHistory = useCallback(
    async (status: InboxStatus, source: InboxSource | 'all') => {
      if (status === 'pending') return
      setLoadingHistory(true)
      try {
        const res = await api.listInbox(status, source)
        setHistoryItems(res.items)
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Failed to load inbox history', {
          variant: 'error',
        })
      } finally {
        setLoadingHistory(false)
      }
    },
    [addToast],
  )

  useEffect(() => {
    if (tab === 'pending') {
      void refreshBacklog().catch(() => {})
    } else {
      void loadHistory(tab, sourceFilter)
    }
  }, [tab, sourceFilter, refreshBacklog, loadHistory])

  const handleFiles = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return
    setTab('pending')
    setSourceFilter('all')
    await uploadReceipts(files)
  }

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleFiles(e.target.files)
    e.target.value = ''
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    void handleFiles(e.dataTransfer.files)
  }

  const handleDiscard = async (id: string) => {
    setBusyId(id)
    try {
      await api.discardInboxItem(id)
      addToast('Item discarded from Inbox', { variant: 'info' })
      await refreshBacklog()
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to discard item', {
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const items =
    tab === 'pending'
      ? sourceFilter === 'all'
        ? pendingBacklog
        : pendingBacklog.filter((i) => i.source === sourceFilter)
      : historyItems

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
          Review Inbox
        </h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          Receipts, bank transfer screenshots, MCP agent drafts, and due recurring bills wait here
          until you confirm them.
        </p>
      </div>

      {/* Hidden inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleInputChange}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleInputChange}
        className="hidden"
      />

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${
          dragging
            ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
            : 'border-stone-300 bg-white hover:border-stone-400 dark:border-stone-700 dark:bg-stone-900 dark:hover:border-stone-600'
        }`}
      >
        <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
          {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
        </div>
        <p className="text-sm font-semibold text-stone-900 dark:text-stone-100">
          {uploading
            ? 'Uploading photos…'
            : 'Drop receipts or bank-transfer screenshots here'}
        </p>
        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
          JPEG, PNG, WebP, or HEIC · Up to 10 photos at once (10 MB each)
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            disabled={uploading}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60 sm:hidden"
          >
            <Camera className="h-4 w-4" />
            Take Photo
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 shadow-2xs hover:bg-stone-50 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          >
            <ImagePlus className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Choose Photos
          </button>
        </div>
      </div>

      {/* Status Tabs & Source Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl bg-stone-200/70 p-1 dark:bg-stone-800">
          {(['pending', 'confirmed', 'discarded'] as InboxStatus[]).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setTab(status)}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium capitalize transition ${
                tab === status
                  ? 'bg-white text-stone-900 shadow-2xs dark:bg-stone-900 dark:text-stone-100'
                  : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
              }`}
            >
              {status}
              {status === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'All Sources' },
              { key: 'photo', label: 'Photos' },
              { key: 'mcp_agent', label: 'Agent' },
              { key: 'recurring', label: 'Recurring' },
            ] as const
          ).map((src) => (
            <button
              key={src.key}
              type="button"
              onClick={() => setSourceFilter(src.key)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                sourceFilter === src.key
                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                  : 'border-stone-200 bg-white text-stone-600 hover:border-stone-300 dark:border-stone-800 dark:bg-stone-900 dark:text-stone-400'
              }`}
            >
              {src.label}
            </button>
          ))}
        </div>
      </div>

      {/* Inbox Cards */}
      {loadingHistory && tab !== 'pending' ? (
        <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-white py-14 text-stone-500 dark:border-stone-800 dark:bg-stone-900">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center dark:border-stone-800 dark:bg-stone-900">
          <Inbox className="mx-auto mb-3 h-10 w-10 text-stone-300 dark:text-stone-700" />
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            {tab === 'pending' ? 'Your Review Inbox is clear' : `No ${tab} items`}
          </h2>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            {tab === 'pending'
              ? 'Receipts, agent-submitted drafts, and queued recurring bills will appear here.'
              : `Items you mark as ${tab} will appear here.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const hasPhoto = Boolean(item.image_url)
            const parseStatus = item.llm_result?.parse_status ?? (hasPhoto ? 'ready' : null)
            const confidence = item.llm_result?.confidence
            const extracted = item.llm_result?.extracted
            const draft = item.draft_payload
            const preview = draft || extracted
            const agentNote =
              typeof item.source_metadata?.agent_note === 'string'
                ? item.source_metadata.agent_note
                : null

            return (
              <article
                key={item.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xs dark:border-stone-800 dark:bg-stone-900"
              >
                {hasPhoto ? (
                  <div className="relative h-44 bg-stone-100 dark:bg-stone-950">
                    {item.status === 'discarded' ? (
                      <div className="flex h-full items-center justify-center text-xs text-stone-400">
                        Image removed on discard
                      </div>
                    ) : (
                      <AuthImage
                        imageUrl={item.image_url}
                        alt="Receipt thumbnail"
                        className="h-44 w-full object-cover"
                      />
                    )}
                    <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                      {item.status === 'confirmed' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Confirmed
                        </span>
                      ) : item.status === 'discarded' ? (
                        <span className="inline-flex items-center rounded-full bg-stone-600 px-2.5 py-1 text-xs font-semibold text-white">
                          Discarded
                        </span>
                      ) : parseStatus === 'processing' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Parsing…
                        </span>
                      ) : parseStatus === 'failed' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Failed
                        </span>
                      ) : confidence === 'low' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Low confidence
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Ready
                        </span>
                      )}

                      {item.source === 'mcp_agent' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-600 px-2 py-1 text-[11px] font-semibold text-white">
                          <Bot className="h-3 w-3" />
                          Agent
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between border-b border-stone-100 bg-stone-50/80 px-4 py-3 dark:border-stone-800 dark:bg-stone-950/60">
                    {item.source === 'mcp_agent' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-100 px-2.5 py-1 text-xs font-semibold text-purple-800 dark:bg-purple-950 dark:text-purple-300">
                        <Bot className="h-3.5 w-3.5" />
                        Agent Draft
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-300">
                        <Repeat className="h-3.5 w-3.5" />
                        Recurring Due
                      </span>
                    )}
                    <span className="text-xs font-medium capitalize text-stone-500 dark:text-stone-400">
                      {item.status}
                    </span>
                  </div>
                )}

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div className="space-y-1.5">
                    {preview ? (
                      <>
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className={`text-base font-bold tabular-nums ${
                              preview.type === 'transfer'
                                ? 'text-indigo-600 dark:text-indigo-400'
                                : preview.type === 'income'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-stone-900 dark:text-stone-100'
                            }`}
                          >
                            {formatCurrency(preview.amount, config.currency, config.locale)}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700 dark:bg-stone-800 dark:text-stone-300">
                            {preview.type === 'transfer' && (
                              <ArrowRightLeft className="h-3 w-3 text-indigo-500" />
                            )}
                            {preview.category || (preview.type === 'transfer' ? 'Transfer' : 'Other')}
                          </span>
                        </div>
                        {preview.note && (
                          <p className="line-clamp-2 text-sm text-stone-600 dark:text-stone-300">
                            {preview.note}
                          </p>
                        )}
                        {agentNote && (
                          <p className="line-clamp-2 text-xs text-purple-700 dark:text-purple-300">
                            {agentNote}
                          </p>
                        )}
                      </>
                    ) : parseStatus === 'processing' ? (
                      <p className="text-sm text-stone-500 dark:text-stone-400">
                        Extracting amount, category, or transfer details…
                      </p>
                    ) : parseStatus === 'failed' ? (
                      <p className="line-clamp-2 text-xs text-rose-700 dark:text-rose-400">
                        {item.llm_result?.error || 'Could not extract automatically.'}
                      </p>
                    ) : (
                      <p className="text-xs text-amber-800 dark:text-amber-300">
                        Enter amount and category manually during review.
                      </p>
                    )}
                    <p className="text-[11px] text-stone-400">
                      Added {formatTimestamp(item.created_at, config.locale)}
                    </p>
                  </div>

                  {item.status === 'pending' && (
                    <div className="mt-4 flex items-center gap-2 border-t border-stone-100 pt-3 dark:border-stone-800">
                      <button
                        type="button"
                        onClick={() => setReviewItem(item)}
                        className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        Review & Confirm
                      </button>
                      {hasPhoto && (parseStatus === 'failed' || confidence === 'low') && (
                        <button
                          type="button"
                          onClick={() => void retryBacklogItem(item.id)}
                          aria-label="Retry LLM extraction"
                          title="Retry parsing"
                          className="rounded-xl border border-stone-200 p-2 text-stone-600 hover:bg-stone-50 dark:border-stone-700 dark:text-stone-300 dark:hover:bg-stone-800"
                        >
                          <RefreshCw className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleDiscard(item.id)}
                        aria-label="Discard inbox item"
                        title="Discard"
                        className="rounded-xl border border-stone-200 p-2 text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50 dark:border-stone-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
