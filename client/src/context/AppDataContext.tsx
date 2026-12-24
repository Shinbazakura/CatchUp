import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api/client'
import type { InboxItem, Wallet } from '../types'
import { useAuth } from './AuthContext'
import { useToast } from './ToastContext'

interface AppDataContextValue {
  wallets: Wallet[]
  categories: string[]
  pendingBacklog: InboxItem[]
  pendingCount: number
  oldestPendingCreatedAt: string | null
  uploading: boolean
  dataVersion: number
  reviewItem: InboxItem | null
  setReviewItem: (item: InboxItem | null) => void
  manualModalOpen: boolean
  setManualModalOpen: (open: boolean) => void
  refreshWallets: () => Promise<void>
  refreshCategories: () => Promise<void>
  refreshBacklog: () => Promise<InboxItem[]>
  bumpDataVersion: () => void
  uploadReceipts: (files: File[]) => Promise<InboxItem[]>
  retryBacklogItem: (id: string) => Promise<void>
}

const AppDataContext = createContext<AppDataContextValue | null>(null)

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { user, config } = useAuth()
  const { addToast } = useToast()

  const [wallets, setWallets] = useState<Wallet[]>([])
  const [categories, setCategories] = useState<string[]>(config.presetCategories)
  const [pendingBacklog, setPendingBacklog] = useState<InboxItem[]>([])
  const [pendingCount, setPendingCount] = useState(0)
  const [oldestPendingCreatedAt, setOldestPendingCreatedAt] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [dataVersion, setDataVersion] = useState(0)
  const [reviewItem, setReviewItem] = useState<InboxItem | null>(null)
  const [manualModalOpen, setManualModalOpen] = useState(false)

  const prevStatusMapRef = useRef<Map<string, string>>(new Map())

  const bumpDataVersion = useCallback(() => {
    setDataVersion((v) => v + 1)
  }, [])

  const refreshWallets = useCallback(async () => {
    if (!user) return
    const { wallets: list } = await api.listWallets()
    setWallets(list)
  }, [user])

  const refreshCategories = useCallback(async () => {
    if (!user) return
    const { categories: list } = await api.listCategories()
    setCategories(list)
  }, [user])

  const retryBacklogItem = useCallback(
    async (id: string) => {
      try {
        const { inbox_item } = await api.retryInboxItem(id)
        setPendingBacklog((prev) => prev.map((it) => (it.id === id ? inbox_item : it)))
        setReviewItem((curr) => (curr && curr.id === id ? inbox_item : curr))
        prevStatusMapRef.current.set(id, 'processing')
        addToast('Retrying receipt parsing…', { variant: 'info' })
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Failed to retry receipt parsing', {
          variant: 'error',
        })
      }
    },
    [addToast],
  )

  const refreshBacklog = useCallback(async () => {
    if (!user) return []
    const { items, pending_count, oldest_pending_created_at } = await api.listInbox('pending', 'all')
    setPendingBacklog(items)
    setPendingCount(pending_count)
    setOldestPendingCreatedAt(oldest_pending_created_at)

    setReviewItem((curr) => {
      if (!curr) return null
      return items.find((i) => i.id === curr.id) ?? null
    })

    const nextMap = new Map<string, string>()
    for (const item of items) {
      const status = item.llm_result?.parse_status ?? 'ready'
      nextMap.set(item.id, status)
      const prev = prevStatusMapRef.current.get(item.id)
      if (prev === 'processing' && status === 'ready') {
        const isLow = item.llm_result?.confidence === 'low'
        addToast(
          isLow
            ? 'Receipt parsed with low confidence — review manually in Inbox.'
            : 'Receipt parsed and ready to confirm!',
          {
            variant: isLow ? 'info' : 'success',
            action: {
              label: 'Review now',
              onClick: () => setReviewItem(item),
            },
          },
        )
      } else if (prev === 'processing' && status === 'failed') {
        addToast(
          item.llm_result?.error || 'Could not parse receipt — photo saved in Inbox.',
          {
            variant: 'error',
            action: {
              label: 'Retry',
              onClick: () => {
                void retryBacklogItem(item.id)
              },
            },
          },
        )
      }
    }
    prevStatusMapRef.current = nextMap

    return items
  }, [user, addToast, retryBacklogItem])

  useEffect(() => {
    if (!user) {
      setWallets([])
      setCategories(config.presetCategories)
      setPendingBacklog([])
      setPendingCount(0)
      setOldestPendingCreatedAt(null)
      setReviewItem(null)
      setManualModalOpen(false)
      prevStatusMapRef.current.clear()
      return
    }

    void Promise.all([refreshWallets(), refreshCategories(), refreshBacklog()]).catch(() => {})
  }, [user, config.presetCategories, refreshWallets, refreshCategories, refreshBacklog])

  const hasProcessing = pendingBacklog.some(
    (item) => item.llm_result?.parse_status === 'processing',
  )

  useEffect(() => {
    if (!user || !hasProcessing) return
    const timer = window.setInterval(() => {
      void refreshBacklog().catch(() => {})
    }, 2000)
    return () => window.clearInterval(timer)
  }, [user, hasProcessing, refreshBacklog])

  const uploadReceipts = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return []
      setUploading(true)
      try {
        const { items } = await api.uploadPhotos(files)
        for (const item of items) {
          prevStatusMapRef.current.set(item.id, 'processing')
        }
        await refreshBacklog()
        const count = items.length
        addToast(
          count === 1
            ? 'Receipt uploaded — parsing in background.'
            : `${count} receipts uploaded — parsing in background.`,
          {
            variant: 'info',
            action:
              count === 1
                ? {
                    label: 'Open',
                    onClick: () => setReviewItem(items[0]),
                  }
                : undefined,
          },
        )
        return items
      } catch (err) {
        addToast(err instanceof Error ? err.message : 'Receipt upload failed', {
          variant: 'error',
        })
        return []
      } finally {
        setUploading(false)
      }
    },
    [addToast, refreshBacklog],
  )

  return (
    <AppDataContext.Provider
      value={{
        wallets,
        categories,
        pendingBacklog,
        pendingCount,
        oldestPendingCreatedAt,
        uploading,
        dataVersion,
        reviewItem,
        setReviewItem,
        manualModalOpen,
        setManualModalOpen,
        refreshWallets,
        refreshCategories,
        refreshBacklog,
        bumpDataVersion,
        uploadReceipts,
        retryBacklogItem,
      }}
    >
      {children}
    </AppDataContext.Provider>
  )
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext)
  if (!ctx) throw new Error('useAppData must be used within AppDataProvider')
  return ctx
}
