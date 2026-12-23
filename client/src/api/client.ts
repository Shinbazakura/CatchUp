import { getFilenameFromImageUrl } from '../lib/format'
import type {
  ApiToken,
  AppConfig,
  BacklogStatus,
  PhotoBacklogItem,
  Transaction,
  TransactionFilters,
  TransactionPayload,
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

  createWallet: (label: string) =>
    request<{ wallet: Wallet }>('/api/wallets', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  renameWallet: (id: string, label: string) =>
    request<{ wallet: Wallet }>(`/api/wallets/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ label }),
    }),

  deleteWallet: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/wallets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listTransactions: (filters: TransactionFilters = {}) => {
    const params = new URLSearchParams()
    if (filters.wallet_id) params.set('wallet_id', filters.wallet_id)
    if (filters.category) params.set('category', filters.category)
    if (filters.type) params.set('type', filters.type)
    if (filters.date_from) params.set('date_from', filters.date_from)
    if (filters.date_to) params.set('date_to', filters.date_to)
    if (filters.search) params.set('search', filters.search)
    if (filters.limit !== undefined) params.set('limit', String(filters.limit))
    if (filters.offset !== undefined) params.set('offset', String(filters.offset))
    const query = params.toString()
    return request<{ items: Transaction[]; total: number; limit: number; offset: number }>(
      `/api/transactions${query ? `?${query}` : ''}`,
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
    return request<{ items: PhotoBacklogItem[]; item: PhotoBacklogItem }>('/api/photos', {
      method: 'POST',
      body: formData,
    })
  },

  listBacklog: (status: BacklogStatus | 'all' = 'pending') =>
    request<{ items: PhotoBacklogItem[]; pending_count: number }>(
      `/api/photos/backlog?status=${encodeURIComponent(status)}`,
    ),

  confirmBacklogItem: (id: string, payload: TransactionPayload) =>
    request<{ transaction: Transaction; backlog_item: PhotoBacklogItem }>(
      `/api/photos/backlog/${encodeURIComponent(id)}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  discardBacklogItem: (id: string) =>
    request<{ backlog_item: PhotoBacklogItem }>(
      `/api/photos/backlog/${encodeURIComponent(id)}/discard`,
      { method: 'POST' },
    ),

  retryBacklogItem: (id: string) =>
    request<{ backlog_item: PhotoBacklogItem }>(
      `/api/photos/backlog/${encodeURIComponent(id)}/retry`,
      { method: 'POST' },
    ),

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

  listTokens: () => request<{ tokens: ApiToken[] }>('/api/tokens'),

  createToken: (label: string) =>
    request<{ token: ApiToken; raw_token: string }>('/api/tokens', {
      method: 'POST',
      body: JSON.stringify({ label }),
    }),

  revokeToken: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/tokens/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
}
