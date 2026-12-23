import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Inbox,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { api } from '../api/client'
import { AuthImage } from '../components/AuthImage'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatCurrency, formatTimestamp } from '../lib/format'
import type { BacklogStatus, PhotoBacklogItem } from '../types'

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

  const [tab, setTab] = useState<BacklogStatus>('pending')
  const [historyItems, setHistoryItems] = useState<PhotoBacklogItem[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)

  const loadHistory = useCallback(
    async (status: BacklogStatus) => {
      if (status === 'pending') return
      setLoadingHistory(true)
      try {
        const res = await api.listBacklog(status)
        setHistoryItems(res.items)
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Failed to load backlog history', {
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
      void loadHistory(tab)
    }
  }, [tab, refreshBacklog, loadHistory])

  const handleFiles = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return
    setTab('pending')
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
      await api.discardBacklogItem(id)
      addToast('Photo discarded from backlog', { variant: 'info' })
      await refreshBacklog()
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to discard photo', {
        variant: 'error',
      })
    } finally {
      setBusyId(null)
    }
  }

  const items = tab === 'pending' ? pendingBacklog : historyItems

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-stone-900">Receipt Backlog</h1>
          <p className="mt-1 text-sm text-stone-500">
            Snap or batch-upload receipts anytime. LLM parses them in the background so you can
            confirm at your convenience.
          </p>
        </div>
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
            ? 'border-indigo-500 bg-indigo-50/70'
            : 'border-stone-300 bg-white hover:border-stone-400'
        }`}
      >
        <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
          {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
        </div>
        <p className="text-sm font-semibold text-stone-900">
          {uploading ? 'Uploading receipts…' : 'Drop receipt photos here, or upload from your device'}
        </p>
        <p className="mt-1 text-xs text-stone-500">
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
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-800 shadow-2xs hover:bg-stone-50 disabled:opacity-60"
          >
            <ImagePlus className="h-4 w-4 text-indigo-600" />
            Choose Receipt Photos
          </button>
        </div>
      </div>

      {/* Status Tabs */}
      <div className="flex items-center gap-1 rounded-xl bg-stone-200/70 p-1 sm:w-fit">
        {(['pending', 'confirmed', 'discarded'] as BacklogStatus[]).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setTab(status)}
            className={`flex-1 rounded-lg px-4 py-1.5 text-sm font-medium capitalize transition sm:flex-none ${
              tab === status
                ? 'bg-white text-stone-900 shadow-2xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            {status}
            {status === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
          </button>
        ))}
      </div>

      {/* Backlog Cards */}
      {loadingHistory && tab !== 'pending' ? (
        <div className="flex items-center justify-center rounded-2xl border border-stone-200 bg-white py-14 text-stone-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-stone-200 bg-white px-6 py-14 text-center">
          <Inbox className="mx-auto mb-3 h-10 w-10 text-stone-300" />
          <h2 className="text-base font-semibold text-stone-900">
            {tab === 'pending' ? 'Your receipt backlog is clear' : `No ${tab} receipts`}
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            {tab === 'pending'
              ? 'Upload receipt photos above whenever you get home — they will wait right here.'
              : `Receipts you mark as ${tab} will appear here.`}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const parseStatus = item.llm_result?.parse_status ?? 'ready'
            const confidence = item.llm_result?.confidence
            const extracted = item.llm_result?.extracted

            return (
              <article
                key={item.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xs"
              >
                <div className="relative h-44 bg-stone-100">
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

                  {/* Status badge */}
                  <div className="absolute top-2.5 left-2.5">
                    {item.status === 'confirmed' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow-xs">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Confirmed
                      </span>
                    ) : item.status === 'discarded' ? (
                      <span className="inline-flex items-center rounded-full bg-stone-600 px-2.5 py-1 text-xs font-semibold text-white">
                        Discarded
                      </span>
                    ) : parseStatus === 'processing' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white shadow-xs">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Parsing…
                      </span>
                    ) : parseStatus === 'failed' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white shadow-xs">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Parse failed
                      </span>
                    ) : confidence === 'low' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-xs font-semibold text-white shadow-xs">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Low confidence
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white shadow-xs">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Ready
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div className="space-y-1.5">
                    {extracted ? (
                      <>
                        <div className="flex items-baseline justify-between gap-2">
                          <span
                            className={`text-base font-bold tabular-nums ${
                              extracted.type === 'income' ? 'text-emerald-600' : 'text-stone-900'
                            }`}
                          >
                            {formatCurrency(extracted.amount, config.currency, config.locale)}
                          </span>
                          <span className="rounded-md bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                            {extracted.category}
                          </span>
                        </div>
                        {extracted.note && (
                          <p className="line-clamp-2 text-sm text-stone-600">{extracted.note}</p>
                        )}
                      </>
                    ) : parseStatus === 'processing' ? (
                      <p className="text-sm text-stone-500">
                        Extracting amount, category, and merchant…
                      </p>
                    ) : parseStatus === 'failed' ? (
                      <p className="line-clamp-2 text-xs text-rose-700">
                        {item.llm_result?.error || 'Could not extract receipt automatically.'}
                      </p>
                    ) : (
                      <p className="text-xs text-amber-800">
                        Enter amount and category manually during review.
                      </p>
                    )}
                    <p className="text-[11px] text-stone-400">
                      Uploaded {formatTimestamp(item.created_at, config.locale)}
                    </p>
                  </div>

                  {item.status === 'pending' && (
                    <div className="mt-4 flex items-center gap-2 border-t border-stone-100 pt-3">
                      <button
                        type="button"
                        onClick={() => setReviewItem(item)}
                        className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        Review & Confirm
                      </button>
                      {(parseStatus === 'failed' || confidence === 'low') && (
                        <button
                          type="button"
                          onClick={() => void retryBacklogItem(item.id)}
                          aria-label="Retry LLM extraction"
                          title="Retry parsing"
                          className="rounded-xl border border-stone-200 p-2 text-stone-600 hover:bg-stone-50 hover:text-stone-900"
                        >
                          <RefreshCw className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleDiscard(item.id)}
                        aria-label="Discard receipt photo"
                        title="Discard"
                        className="rounded-xl border border-stone-200 p-2 text-rose-600 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50"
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
