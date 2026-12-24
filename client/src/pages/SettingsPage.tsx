import {
  Bot,
  Check,
  Copy,
  Database,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useTheme } from '../context/ThemeContext'
import { useToast } from '../context/ToastContext'
import { formatTimestamp } from '../lib/format'
import type { ApiToken, ThemeMode, TokenScope } from '../types'

export function SettingsPage() {
  const { user, config, logout } = useAuth()
  const { theme, setTheme } = useTheme()
  const { addToast } = useToast()

  const [tokens, setTokens] = useState<ApiToken[]>([])
  const [loadingTokens, setLoadingTokens] = useState(true)
  const [label, setLabel] = useState('')
  const [scope, setScope] = useState<TokenScope>('read_and_draft')
  const [creating, setCreating] = useState(false)
  const [newRawToken, setNewRawToken] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [downloadingDb, setDownloadingDb] = useState(false)

  const mcpEndpoint = `${window.location.origin}/mcp`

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

  const handleBackupDownload = async () => {
    setDownloadingDb(true)
    try {
      await api.downloadDbBackup()
      addToast('SQLite database backup downloaded', { variant: 'success' })
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to download backup', {
        variant: 'error',
      })
    } finally {
      setDownloadingDb(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
          Settings
        </h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          Appearance, database backup, runtime configuration, and scoped MCP v2 access.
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

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-stone-100 pt-4 dark:border-stone-800 sm:grid-cols-3">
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

      {/* Appearance (Theme) & Data Backup */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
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
                Database Backup
              </h2>
              <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                Download a consistent live snapshot of your SQLite database (`.db`) for safe
                off-device storage.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={downloadingDb}
            onClick={() => void handleBackupDownload()}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-60 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100 dark:hover:bg-stone-700"
          >
            {downloadingDb ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
            {downloadingDb ? 'Creating Snapshot…' : 'Download SQLite Backup (.db)'}
          </button>
        </section>
      </div>

      {/* MCP v2 Server & Scoped API Tokens */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
              MCP v2 Agent Access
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
    </div>
  )
}
