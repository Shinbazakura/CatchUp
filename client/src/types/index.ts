export type ThemeMode = 'light' | 'dark' | 'system'
export type DbClient = 'sqlite' | 'postgres' | 'mysql'
export type RestoreMode = 'replace' | 'merge'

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
  nudgeStaleHours?: number
  webhookConfigured?: boolean
  dbClient?: DbClient
}

export interface BackupPreviewResponse {
  format: 'json' | 'zip'
  format_version: number
  exported_at: string | null
  counts: {
    wallets: number
    recurring_rules: number
    transactions: number
    review_inbox: number
    budgets: number
    images: number
  }
  existing_conflicts: {
    wallets: number
    recurring_rules: number
    transactions: number
    review_inbox: number
    budgets: number
  }
}

export interface BackupRestoreResponse {
  mode: RestoreMode
  restored: {
    wallets: number
    recurring_rules: number
    transactions: number
    review_inbox: number
    budgets: number
    images: number
  }
}

export interface Wallet {
  id: string
  user_id: string
  label: string
  initial_balance: number
  created_at: string
  transaction_count: number
  recurring_count?: number
  balance: number
}

export type TransactionType = 'expense' | 'income' | 'transfer'

export interface Transaction {
  id: string
  user_id: string
  wallet_id: string
  wallet_label: string
  to_wallet_id: string | null
  to_wallet_label: string | null
  type: TransactionType
  amount: number
  transfer_fee: number
  category: string
  note: string | null
  image_url: string | null
  date: string
  is_adjustment: boolean
  recurring_rule_id: string | null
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
  include_adjustments?: boolean
  limit?: number
  offset?: number
}

export interface ExtractedReceipt {
  amount: number
  type: TransactionType
  transfer_fee?: number
  category: string
  note: string | null
  date: string
  source_wallet_hint?: string | null
  destination_wallet_hint?: string | null
}

export interface LlmResult {
  parse_status: 'processing' | 'ready' | 'failed'
  confidence: 'high' | 'medium' | 'low' | null
  extracted: ExtractedReceipt | null
  error: string | null
}

export type InboxStatus = 'pending' | 'confirmed' | 'discarded'
export type BacklogStatus = InboxStatus
export type InboxSource = 'photo' | 'mcp_agent' | 'recurring'

export interface DraftPayload {
  wallet_id?: string | null
  to_wallet_id?: string | null
  type: TransactionType
  amount: number
  transfer_fee?: number
  category?: string
  note?: string | null
  date?: string
}

export interface InboxItem {
  id: string
  user_id: string
  source: InboxSource
  image_url: string | null
  llm_result: LlmResult | null
  draft_payload: DraftPayload | null
  source_metadata: Record<string, unknown> | null
  recurring_rule_id: string | null
  status: InboxStatus
  confirmed_transaction_id: string | null
  created_at: string
}

export type PhotoBacklogItem = InboxItem

export type TokenScope = 'read_only' | 'read_and_draft'

export interface ApiToken {
  id: string
  label: string
  token_prefix: string
  scope: TokenScope
  created_at: string
  last_used_at: string | null
}

export interface TransactionPayload {
  wallet_id: string
  to_wallet_id?: string | null
  type: TransactionType
  amount: number
  transfer_fee?: number
  category?: string
  note?: string | null
  date?: string
}

export type BudgetHealth = 'ok' | 'warning' | 'over'

export interface BudgetEntry {
  id: string
  category: string | null
  spent: number
  monthly_limit: number
  remaining: number
  percent: number
  status: BudgetHealth
}

export interface BudgetStatusResponse {
  month: string
  total_expense: number
  overall: BudgetEntry | null
  categories: BudgetEntry[]
}

export interface AnalyticsOverview {
  month: string
  date_from: string
  date_to: string
  include_adjustments: boolean
  kpis: {
    total_income: number
    total_expense: number
    net: number
    savings_rate: number | null
    transfer_volume: number
    total_transfer_fees: number
    transaction_count: number
  }
  top_expense_categories: Array<{
    category: string
    total_amount: number
    transaction_count: number
    share_percent: number
    budget: BudgetEntry | null
  }>
  budgets: BudgetStatusResponse
  wallets: Wallet[]
}

export interface TrendPoint {
  month: string
  total_income: number
  total_expense: number
  net: number
  transfer_volume: number
}

export type RecurringCadence = 'daily' | 'weekly' | 'monthly' | 'yearly'
export type RecurringExecutionMode = 'auto_log' | 'queue_inbox'

export interface RecurringRule {
  id: string
  user_id: string
  wallet_id: string
  wallet_label: string
  to_wallet_id: string | null
  to_wallet_label: string | null
  type: TransactionType
  amount: number
  transfer_fee: number
  category: string
  note: string | null
  cadence: RecurringCadence
  anchor_day: number
  next_run_date: string
  end_date: string | null
  execution_mode: RecurringExecutionMode
  is_active: boolean
  last_run_at: string | null
  created_at: string
  updated_at: string
}

export interface RecurringRulePayload {
  wallet_id: string
  to_wallet_id?: string | null
  type: TransactionType
  amount: number
  transfer_fee?: number
  category?: string
  note?: string | null
  cadence: RecurringCadence
  next_run_date: string
  end_date?: string | null
  execution_mode: RecurringExecutionMode
  is_active?: boolean
}
