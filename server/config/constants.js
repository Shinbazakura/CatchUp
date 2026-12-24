export const PRESET_CATEGORIES = [
  'Food',
  'Transport',
  'Groceries',
  'Bills',
  'Shopping',
  'Health',
  'Entertainment',
  'Salary',
  'Other',
]

export const TRANSACTION_TYPES = ['expense', 'income', 'transfer']

export const INBOX_STATUSES = ['pending', 'confirmed', 'discarded']

export const INBOX_SOURCES = ['photo', 'mcp_agent', 'recurring']

export const TOKEN_SCOPES = ['read_only', 'read_and_draft']

export const RECURRING_CADENCES = ['daily', 'weekly', 'monthly', 'yearly']

export const RECURRING_EXECUTION_MODES = ['auto_log', 'queue_inbox']

// Backwards-compatible alias
export const BACKLOG_STATUSES = INBOX_STATUSES
