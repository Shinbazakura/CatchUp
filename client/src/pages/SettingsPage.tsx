import {
  AlertTriangle,
  Archive,
  Bot,
  Check,
  Copy,
  Database,
  Download,
  FileJson,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { api } from '../api/client'
import { useAppData } from '../context/AppDataContext'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { formatTimestamp } from '../lib/format'
import type { ApiToken, BackupPreviewResponse, RestoreMode, ThemeMode, TokenScope } from '../types'

const DB_ENGINE_LABELS: Record<string, string> = {
  sqlite: 'SQLite',
  postgres: 'PostgreSQL',
  mysql: 'MySQL / MariaDB',
}

export function SettingsPage() {
  const { user, config, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const { refreshWallets, refreshCategories, refreshBacklog, bumpDataVersion } = useAppData()
  const { addToast } = useToast()

  const [tokens, setTokens] = useState<ApiToken[]>([])
  const [loadingTokens, setLoadingTokens] = useState(true)
  const [label, setLabel] = useState('')
  const [scope, setScope] = useState<TokenScope>('read_and_draft')
  const [creating, setCreating] = useState(false)
  const [newRawToken, setNewRawToken] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const [exportingKey, setExportingKey] = useState<string | null>(null)
  const [restoreFile, setRestoreFile] = useState<File | null>(null)
  const [restorePreview, setRestorePreview] = useState<BackupPreviewResponse | null>(null)
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('replace')
  const [previewingRestore, setPreviewingRestore] = useState(false)
  const [applyingRestore, setApplyingRestore] = useState(false)
  const restoreInputRef = useRef<HTMLInputElement | null>(null)

  const mcpEndpoint = `${window.location.origin}/mcp`
  const dbClient = config.dbClient || 'sqlite'

  const loadTokens = useCallback(async () => {
    setLoadingTokens(true)
    try {
      const res = await api.listTokens()
      setTokens(res.tokens)
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to load API tokens', {
        variant: 'error',
      })
    } finally {
      setLoadingTokens(false)
    }
  }, [addToast])

  useEffect(() => {
    void loadTokens()
  }, [loadTokens])

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      window.setTimeout(() => setCopiedKey(null), 2000)
    } catch {
      addToast('Could not access clipboard — please copy manually', { variant: 'error' })
    }
  }

  const handleCreateToken = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = label.trim()
    if (!trimmed) return

    setCreating(true)
    try {
      const res = await api.createToken(trimmed, scope)
      setNewRawToken(res.raw_token)
      setLabel('')
      await loadTokens()
      addToast('MCP API token created', { variant: 'success' })
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to create token', {
        variant: 'error',
      })
    } finally {
      setCreating(false)
    }
  }

  const handleRevoke = async (id: string, tokenLabel: string) => {
    try {
      await api.revokeToken(id)
      await loadTokens()
      addToast(`Revoked token "${tokenLabel}"`, { variant: 'info' })
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to revoke token', {
        variant: 'error',
      })
    }
  }

  const handleExport = async (kind: 'json' | 'zip' | 'db') => {
    setExportingKey(kind)
    try {
      if (kind === 'db') {
        await api.downloadDbBackup()
        addToast('SQLite database backup downloaded', { variant: 'success' })
      } else {
        await api.exportPortableBackup(kind)
        addToast(
          kind === 'zip'
            ? 'Portable ZIP backup (JSON + receipts) downloaded'
            : 'Portable JSON backup downloaded',
          { variant: 'success' },
        )
      }
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to export backup', {
        variant: 'error',
      })
    } finally {
      setExportingKey(null)
    }
  }

  const handleRestoreFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setPreviewingRestore(true)
    try {
      const preview = await api.previewBackupRestore(file)
      setRestoreFile(file)
      setRestorePreview(preview)
      setRestoreMode('replace')
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Invalid backup file', { variant: 'error' })
    } finally {
      setPreviewingRestore(false)
    }
  }

  const handleConfirmRestore = async () => {
    if (!restoreFile) return
    setApplyingRestore(true)
    try {
      const res = await api.applyBackupRestore(restoreFile, restoreMode)
      await Promise.all([refreshWallets(), refreshCategories(), refreshBacklog()])
      bumpDataVersion()
      addToast(
        `Restored ${res.restored.wallets} wallet(s), ${res.restored.transactions} transaction(s), and ${res.restored.images} image(s).`,
        { variant: 'success' },
      )
      setRestoreFile(null)
      setRestorePreview(null)
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to restore backup', {
        variant: 'error',
      })
    } finally {
      setApplyingRestore(false)
    }
  }

  const totalConflicts = restorePreview
    ? restorePreview.existing_conflicts.wallets +
      restorePreview.existing_conflicts.transactions +
      restorePreview.existing_conflicts.budgets +
      restorePreview.existing_conflicts.recurring_rules +
      restorePreview.existing_conflicts.review_inbox
    : 0

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
          Settings
        </h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          Appearance, portable backup & restore, database engine info, and scoped MCP access.
        </p>
      </div>

      {/* Account & Runtime Config */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Account</h2>
            <p className="mt-0.5 text-sm text-stone-600 dark:text-stone-400">
              Signed in as{' '}
              <span className="font-semibold text-stone-900 dark:text-stone-100">
                {user?.username}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-stone-100 pt-4 dark:border-stone-800 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
            <div className="text-xs text-stone-500 dark:text-stone-400">Database Engine</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-stone-900 dark:text-stone-100">
              <Database className="h-3.5 w-3.5 text-indigo-500" />
              {DB_ENGINE_LABELS[dbClient] || dbClient}
            </div>
          </div>
          <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
            <div className="text-xs text-stone-500 dark:text-stone-400">Currency & Locale</div>
            <div className="mt-0.5 text-sm font-semibold text-stone-900 dark:text-stone-100">
              {config.currency} ({config.locale})
            </div>
          </div>
          <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
            <div className="text-xs text-stone-500 dark:text-stone-400">
              Vision LLM Receipt Parser
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${
                  config.llmConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="text-stone-900 dark:text-stone-100">
                {config.llmConfigured ? 'Configured' : 'Manual fallback'}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-stone-50 p-3 dark:bg-stone-950">
            <div className="text-xs text-stone-500 dark:text-stone-400">Inbox Webhook Nudge</div>
            <div className="mt-0.5 text-sm font-semibold text-stone-900 dark:text-stone-100">
              {config.webhookConfigured ? 'Active' : 'Not configured'}
            </div>
          </div>
        </div>
      </section>

      {/* Appearance & Portable Backup/Restore */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Appearance</h2>
          <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
            Choose Light, Dark, or follow your OS theme automatically.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-stone-100 p-1 dark:bg-stone-800">
            {(
              [
                { value: 'light', label: 'Light', Icon: Sun },
                { value: 'dark', label: 'Dark', Icon: Moon },
                { value: 'system', label: 'System', Icon: Monitor },
              ] as Array<{ value: ThemeMode; label: string; Icon: typeof Sun }>
            ).map(({ value, label: lbl, Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setTheme(value)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  theme === value
                    ? 'bg-white text-indigo-600 shadow-xs dark:bg-stone-900 dark:text-indigo-400'
                    : 'text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {lbl}
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Portable Backup & Restore
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                Export or restore across SQLite, PostgreSQL, and MySQL — choose lightweight JSON or
                a ZIP bundle with receipt photos.
              </p>
            </div>
          </div>

          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={handleRestoreFileChange}
            className="hidden"
          />

          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={exportingKey !== null}
              onClick={() => void handleExport('json')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100 dark:hover:bg-stone-700"
            >
              {exportingKey === 'json' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileJson className="h-4 w-4 text-indigo-500" />
              )}
              Export JSON Only
            </button>

            <button
              type="button"
              disabled={exportingKey !== null}
              onClick={() => void handleExport('zip')}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100 dark:hover:bg-stone-700"
            >
              {exportingKey === 'zip' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Archive className="h-4 w-4 text-emerald-500" />
              )}
              Export ZIP + Receipts
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={previewingRestore}
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-stone-900 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-stone-700 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              {previewingRestore ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              Restore from JSON / ZIP
            </button>

            {dbClient === 'sqlite' && (
              <button
                type="button"
                disabled={exportingKey !== null}
                onClick={() => void handleExport('db')}
                title="Download raw SQLite .db file snapshot"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300"
              >
                {exportingKey === 'db' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                .db
              </button>
            )}
          </div>
        </section>
      </div>

      {/* MCP Agent Access */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              MCP Agent Access
            </h2>
            <p className="mt-0.5 text-sm text-stone-500 dark:text-stone-400">
              Connect personal agents like Hermes via stateless Streamable HTTP. Agents can read
              finances and (with <code>read_and_draft</code> scope) submit text drafts or forwarded
              receipt photos into your Review Inbox for human confirmation.
            </p>
          </div>
        </div>

        {/* Endpoint Box */}
        <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3.5 dark:border-stone-800 dark:bg-stone-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                MCP Endpoint URL
              </div>
              <code className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                {mcpEndpoint}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void copyText(mcpEndpoint, 'endpoint')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
            >
              {copiedKey === 'endpoint' ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy URL
                </>
              )}
            </button>
          </div>
          <p className="mt-2 text-xs text-stone-500 dark:text-stone-400">
            Read tools: <code>list_wallets</code>, <code>list_transactions</code>,{' '}
            <code>get_transaction</code>, <code>get_summary</code>, <code>get_budget_status</code>,{' '}
            <code>list_recurring_rules</code>, <code>list_review_inbox</code>. Draft tools (
            <code>read_and_draft</code>): <code>submit_transaction_draft</code>,{' '}
            <code>submit_receipt_photo_draft</code>.
          </p>
        </div>

        {/* Newly Created Token One-Time Reveal */}
        {newRawToken && (
          <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-950/50">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold tracking-wide text-emerald-900 uppercase dark:text-emerald-200">
                  Copy your new API token now — it will not be shown again
                </p>
                <code className="mt-1.5 block break-all rounded-lg bg-white px-3 py-2 text-xs font-semibold text-stone-900 ring-1 ring-emerald-200 dark:bg-stone-900 dark:text-stone-100 dark:ring-emerald-800">
                  {newRawToken}
                </code>
              </div>
              <button
                type="button"
                onClick={() => void copyText(newRawToken, 'raw-token')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                {copiedKey === 'raw-token' ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Create Token Form */}
        <form
          onSubmit={handleCreateToken}
          className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_210px_auto]"
        >
          <input
            type="text"
            maxLength={60}
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Token label (e.g. Hermes Personal Agent)"
            aria-label="New API token label"
            className="rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          />
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value as TokenScope)}
            aria-label="Token permission scope"
            className="rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900 shadow-2xs dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
          >
            <option value="read_and_draft">Read + Submit Drafts</option>
            <option value="read_only">Read-only</option>
          </select>
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Generating…' : 'Generate Token'}
          </button>
        </form>

        {/* Active Tokens List */}
        <div className="mt-5 border-t border-stone-100 pt-4 dark:border-stone-800">
          <h3 className="mb-3 text-xs font-semibold tracking-wide text-stone-500 uppercase dark:text-stone-400">
            Active Tokens
          </h3>
          {loadingTokens ? (
            <p className="text-sm text-stone-500">Loading tokens…</p>
          ) : tokens.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-stone-50 px-4 py-3 text-sm text-stone-500 dark:bg-stone-950 dark:text-stone-400">
              <KeyRound className="h-4 w-4 text-stone-400" />
              No MCP tokens created yet.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100 dark:divide-stone-800">
              {tokens.map((tok) => (
                <li key={tok.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
                        {tok.label}
                      </span>
                      <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
                        {tok.token_prefix}…
                      </code>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          tok.scope === 'read_and_draft'
                            ? 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300'
                            : 'bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-300'
                        }`}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        {tok.scope === 'read_and_draft' ? 'Read + Drafts' : 'Read-only'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                      Created {formatTimestamp(tok.created_at, config.locale)} · Last used:{' '}
                      {formatTimestamp(tok.last_used_at, config.locale)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevoke(tok.id, tok.label)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Restore Preview Modal */}
      {restorePreview && restoreFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Preview backup restore"
          onClick={() => {
            if (!applyingRestore) {
              setRestorePreview(null)
              setRestoreFile(null)
            }
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-stone-950/55 backdrop-blur-[2px] sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl dark:bg-stone-900 sm:rounded-2xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                  Confirm Backup Restore
                </h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {restoreFile.name} ({restorePreview.format.toUpperCase()})
                </p>
              </div>
              <button
                type="button"
                disabled={applyingRestore}
                onClick={() => {
                  setRestorePreview(null)
                  setRestoreFile(null)
                }}
                className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-3 text-center dark:bg-stone-950">
              <div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {restorePreview.counts.wallets}
                </div>
                <div className="text-[11px] text-stone-500">Wallets</div>
              </div>
              <div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {restorePreview.counts.transactions}
                </div>
                <div className="text-[11px] text-stone-500">Transactions</div>
              </div>
              <div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {restorePreview.counts.budgets}
                </div>
                <div className="text-[11px] text-stone-500">Budgets</div>
              </div>
              <div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {restorePreview.counts.recurring_rules}
                </div>
                <div className="text-[11px] text-stone-500">Recurring</div>
              </div>
              <div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {restorePreview.counts.review_inbox}
                </div>
                <div className="text-[11px] text-stone-500">Inbox</div>
              </div>
              <div>
                <div className="text-lg font-bold text-stone-900 dark:text-stone-100">
                  {restorePreview.counts.images}
                </div>
                <div className="text-[11px] text-stone-500">Images</div>
              </div>
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                Restore Mode (your login & MCP tokens stay intact)
              </p>
              <button
                type="button"
                onClick={() => setRestoreMode('replace')}
                className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                  restoreMode === 'replace'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-950 dark:bg-indigo-950/50 dark:text-indigo-100'
                    : 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300'
                }`}
              >
                <div className="font-semibold">Replace all my data</div>
                <div className="mt-0.5 opacity-80">
                  Clears your existing wallets, transactions, budgets, recurring rules, and inbox,
                  then loads this backup cleanly.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setRestoreMode('merge')}
                className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                  restoreMode === 'merge'
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-950 dark:bg-indigo-950/50 dark:text-indigo-100'
                    : 'border-stone-200 bg-white text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300'
                }`}
              >
                <div className="font-semibold">Merge by ID</div>
                <div className="mt-0.5 opacity-80">
                  Inserts missing records and updates {totalConflicts} matching record(s) without
                  deleting unrelated entries.
                </div>
              </button>
            </div>

            {restoreMode === 'replace' && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>Replace mode permanently overwrites your current financial records.</span>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={applyingRestore}
                onClick={() => {
                  setRestorePreview(null)
                  setRestoreFile(null)
                }}
                className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={applyingRestore}
                onClick={() => void handleConfirmRestore()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {applyingRestore && <Loader2 className="h-4 w-4 animate-spin" />}
                {applyingRestore ? 'Restoring…' : 'Restore Now'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
