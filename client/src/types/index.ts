export interface User {
  id: string
  username: string
  created_at: string
}

export interface AppConfig {
  currency: string
  locale: string
  allowRegistration: boolean
  llmConfigured: boolean
  presetCategories: string[]
}

export interface Wallet {
  id: string
  user_id: string
  label: string
  created_at: string
  transaction_count: number
  balance: number
}

export type TransactionType = 'expense' | 'income'

export interface Transaction {
  id: string
  user_id: string
  wallet_id: string
  wallet_label: string
  type: TransactionType
  amount: number
  category: string
  note: string | null
  image_url: string | null
  date: string
  created_at: string
  updated_at: string
}

export interface TransactionFilters {
  wallet_id?: string
  category?: string
  type?: TransactionType | ''
  date_from?: string
  date_to?: string
  search?: string
  limit?: number
  offset?: number
}

export interface ExtractedReceipt {
  amount: number
  type: TransactionType
  category: string
  note: string | null
  date: string
}

export interface LlmResult {
  parse_status: 'processing' | 'ready' | 'failed'
  confidence: 'high' | 'medium' | 'low' | null
  extracted: ExtractedReceipt | null
  error: string | null
}

export type BacklogStatus = 'pending' | 'confirmed' | 'discarded'

export interface PhotoBacklogItem {
  id: string
  user_id: string
  image_url: string
  llm_result: LlmResult | null
  status: BacklogStatus
  confirmed_transaction_id: string | null
  created_at: string
}

export interface ApiToken {
  id: string
  label: string
  token_prefix: string
  created_at: string
  last_used_at: string | null
}

export interface TransactionPayload {
  wallet_id: string
  type: TransactionType
  amount: number
  category: string
  note?: string | null
  date?: string
}
