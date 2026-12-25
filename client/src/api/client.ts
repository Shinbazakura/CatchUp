import { getFilenameFromImageUrl } from '../lib/format'
import type {
  AnalyticsOverview,
  ApiToken,
  AppConfig,
  BackupPreviewResponse,
  BackupRestoreResponse,
  BudgetStatusResponse,
  InboxItem,
  InboxSource,
  InboxStatus,
  RecurringRule,
  RecurringRulePayload,
  RestoreMode,
  TokenScope,
  Transaction,
  TransactionFilters,
  TransactionPayload,
  TrendPoint,
  User,
  Wallet,
} from '../types'

const TOKEN_STORAGE_KEY = 'catchup_auth_token'
const LAST_WALLET_KEY = 'catchup_last_wallet_id'

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
  }
}

export function getLastUsedWalletId(): string | null {
  return localStorage.getItem(LAST_WALLET_KEY)
}

export function setLastUsedWalletId(walletId: string): void {
  localStorage.setItem(LAST_WALLET_KEY, walletId)
}

export class ApiError extends Error {
  status: number
  data: Record<string, unknown> | null

  constructor(message: string, status: number, data: Record<string, unknown> | null = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

let unauthorizedHandler: (() => void) | null = null

export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn
}

async function request<T>(path: string, options: RequestInit = {}, skipAuthRedirect = false): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(options.headers)

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(path, { ...options, headers })
  } catch {
    throw new ApiError('Network error — could not reach the CatchUp server', 0)
  }

  const text = await response.text()
  let parsed: Record<string, unknown> | null = null
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = null
    }
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
      unauthorizedHandler()
    }
    const message =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      `Request failed (${response.status})`
    throw new ApiError(message, response.status, parsed)
  }

  return parsed as T
}

async function downloadBlob(path: string, fallbackFilename: string): Promise<void> {
  const token = getStoredToken()
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const res = await fetch(path, { headers })
  if (!res.ok) {
    let msg = `Download failed (${res.status})`
    try {
      const json = (await res.json()) as { error?: string }
      if (json.error) msg = json.error
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status)
  }

  const disposition = res.headers.get('content-disposition') || ''
  const match = disposition.match(/filename="([^"]+)"/)
  const filename = match?.[1] || fallbackFilename

  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function buildTransactionParams(filters: TransactionFilters = {}): string {
  const params = new URLSearchParams()
  if (filters.wallet_id) params.set('wallet_id', filters.wallet_id)
  if (filters.category) params.set('category', filters.category)
  if (filters.type) params.set('type', filters.type)
  if (filters.date_from) params.set('date_from', filters.date_from)
  if (filters.date_to) params.set('date_to', filters.date_to)
  if (filters.search) params.set('search', filters.search)
  if (filters.include_adjustments === false) params.set('include_adjustments', 'false')
  if (filters.limit !== undefined) params.set('limit', String(filters.limit))
  if (filters.offset !== undefined) params.set('offset', String(filters.offset))
  return params.toString()
}

export const api = {
  getConfig: () => request<AppConfig>('/api/config', {}, true),

  register: (username: string, password: string) =>
    request<{ token: string; user: User }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify({ username, password }) },
      true,
    ),

  login: (username: string, password: string) =>
    request<{ token: string; user: User }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ username, password }) },
      true,
    ),

  me: () => request<{ user: User }>('/api/auth/me', {}, true),

  listWallets: () => request<{ wallets: Wallet[] }>('/api/wallets'),

  createWallet: (label: string, initial_balance = 0) =>
    request<{ wallet: Wallet }>('/api/wallets', {
      method: 'POST',
      body: JSON.stringify({ label, initial_balance }),
    }),

  updateWallet: (id: string, payload: { label?: string; initial_balance?: number }) =>
    request<{ wallet: Wallet }>(`/api/wallets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  reconcileWallet: (
    id: string,
    payload: { actual_balance: number; date?: string; note?: string },
  ) =>
    request<{ wallet: Wallet; adjustment_transaction: Transaction | null; difference: number }>(
      `/api/wallets/${encodeURIComponent(id)}/reconcile`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  deleteWallet: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/wallets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listTransactions: (filters: TransactionFilters = {}) => {
    const query = buildTransactionParams(filters)
    return request<{ items: Transaction[]; total: number; limit: number; offset: number }>(
      `/api/transactions${query ? `?${query}` : ''}`,
    )
  },

  exportTransactionsCsv: (filters: TransactionFilters = {}) => {
    const query = buildTransactionParams({ ...filters, limit: undefined, offset: undefined })
    return downloadBlob(
      `/api/transactions/export${query ? `?${query}` : ''}`,
      'catchup-transactions.csv',
    )
  },

  listCategories: () =>
    request<{ categories: string[]; presets: string[]; used: string[] }>(
      '/api/transactions/categories',
    ),

  createTransaction: (payload: TransactionPayload) =>
    request<{ transaction: Transaction }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTransaction: (id: string, payload: Partial<TransactionPayload>) =>
    request<{ transaction: Transaction }>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteTransaction: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  uploadPhotos: (files: File[]) => {
    const formData = new FormData()
    for (const file of files) {
      formData.append('photos', file)
    }
    return request<{ items: InboxItem[]; item: InboxItem }>('/api/photos', {
      method: 'POST',
      body: formData,
    })
  },

  listInbox: (status: InboxStatus | 'all' = 'pending', source: InboxSource | 'all' = 'all') =>
    request<{
      items: InboxItem[]
      pending_count: number
      oldest_pending_created_at: string | null
    }>(
      `/api/inbox?status=${encodeURIComponent(status)}&source=${encodeURIComponent(source)}`,
    ),

  confirmInboxItem: (id: string, payload: TransactionPayload) =>
    request<{ transaction: Transaction; inbox_item: InboxItem }>(
      `/api/inbox/${encodeURIComponent(id)}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  discardInboxItem: (id: string) =>
    request<{ inbox_item: InboxItem }>(`/api/inbox/${encodeURIComponent(id)}/discard`, {
      method: 'POST',
    }),

  retryInboxItem: (id: string) =>
    request<{ inbox_item: InboxItem }>(`/api/inbox/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),

  fetchReceiptImageBlob: async (imageUrl: string, signal?: AbortSignal): Promise<string> => {
    const filename = getFilenameFromImageUrl(imageUrl)
    if (!filename) {
      throw new ApiError('Invalid image URL', 400)
    }
    const token = getStoredToken()
    const headers = new Headers()
    if (token) {
      headers.set('Authorization', `Bearer ${token}`)
    }
    const res = await fetch(`/api/uploads/${encodeURIComponent(filename)}`, { headers, signal })
    if (!res.ok) {
      throw new ApiError(`Failed to load receipt image (${res.status})`, res.status)
    }
    const blob = await res.blob()
    return URL.createObjectURL(blob)
  },

  getAnalyticsOverview: (params: {
    month: string
    wallet_id?: string
    include_adjustments?: boolean
  }) => {
    const qs = new URLSearchParams({ month: params.month })
    if (params.wallet_id) qs.set('wallet_id', params.wallet_id)
    if (params.include_adjustments === false) qs.set('include_adjustments', 'false')
    return request<AnalyticsOverview>(`/api/analytics/overview?${qs.toString()}`)
  },

  getAnalyticsTrend: (params: {
    months?: number
    wallet_id?: string
    include_adjustments?: boolean
    end_month?: string
  }) => {
    const qs = new URLSearchParams()
    if (params.months) qs.set('months', String(params.months))
    if (params.wallet_id) qs.set('wallet_id', params.wallet_id)
    if (params.end_month) qs.set('end_month', params.end_month)
    if (params.include_adjustments === false) qs.set('include_adjustments', 'false')
    return request<{ months: number; series: TrendPoint[] }>(
      `/api/analytics/trend?${qs.toString()}`,
    )
  },

  listBudgets: (params: { month?: string; wallet_id?: string; include_adjustments?: boolean }) => {
    const qs = new URLSearchParams()
    if (params.month) qs.set('month', params.month)
    if (params.wallet_id) qs.set('wallet_id', params.wallet_id)
    if (params.include_adjustments === false) qs.set('include_adjustments', 'false')
    return request<BudgetStatusResponse>(`/api/budgets?${qs.toString()}`)
  },

  upsertBudget: (category: string | null, monthly_limit: number) =>
    request<{ budget: { id: string; category: string | null; monthly_limit: number } }>(
      '/api/budgets',
      {
        method: 'PUT',
        body: JSON.stringify({ category, monthly_limit }),
      },
    ),

  deleteBudget: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/budgets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listRecurringRules: () => request<{ rules: RecurringRule[] }>('/api/recurring'),

  createRecurringRule: (payload: RecurringRulePayload) =>
    request<{ rule: RecurringRule }>('/api/recurring', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRecurringRule: (id: string, payload: Partial<RecurringRulePayload>) =>
    request<{ rule: RecurringRule }>(`/api/recurring/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRecurringRule: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/recurring/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  runRecurringRuleNow: (id: string) =>
    request<{
      rule: RecurringRule
      transaction: Transaction | null
      inbox_item: InboxItem | null
    }>(`/api/recurring/${encodeURIComponent(id)}/run-now`, { method: 'POST' }),

  listTokens: () => request<{ tokens: ApiToken[] }>('/api/tokens'),

  createToken: (label: string, scope: TokenScope = 'read_only') =>
    request<{ token: ApiToken; raw_token: string }>('/api/tokens', {
      method: 'POST',
      body: JSON.stringify({ label, scope }),
    }),

  revokeToken: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  downloadDbBackup: () => downloadBlob('/api/backup/db', 'catchup-backup.db'),

  exportPortableBackup: (format: 'json' | 'zip') =>
    downloadBlob(
      `/api/backup/export?format=${format}`,
      format === 'zip' ? 'catchup-export.zip' : 'catchup-export.json',
    ),

  previewBackupRestore: (file: File) => {
    const formData = new FormData()
    formData.append('backup', file)
    return request<BackupPreviewResponse>('/api/backup/restore/preview', {
      method: 'POST',
      body: formData,
    })
  },

  applyBackupRestore: (file: File, mode: RestoreMode) => {
    const formData = new FormData()
    formData.append('backup', file)
    formData.append('mode', mode)
    return request<BackupRestoreResponse>('/api/backup/restore', {
      method: 'POST',
      body: formData,
    })
  },
}
