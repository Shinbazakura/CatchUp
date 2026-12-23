import { Bot, Check, Copy, KeyRound, LogOut, Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { api } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { formatTimestamp } from '../lib/format'
import type { ApiToken } from '../types'

export function SettingsPage() {
  const { user, config, logout } = useAuth()
  const { addToast } = useToast()

  const [tokens, setTokens] = useState<ApiToken[]>([])
  const [loadingTokens, setLoadingTokens] = useState(true)
  const [label, setLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [newRawToken, setNewRawToken] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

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
      const res = await api.createToken(trimmed)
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

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-stone-900">Settings</h1>
        <p className="mt-1 text-sm text-stone-500">
          Account info, runtime configuration, and read-only MCP access for external agents.
        </p>
      </div>

      {/* Account & Runtime Config */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">Account</h2>
            <p className="mt-0.5 text-sm text-stone-600">
              Signed in as <span className="font-semibold text-stone-900">{user?.username}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-stone-100 pt-4 sm:grid-cols-3">
          <div className="rounded-xl bg-stone-50 p-3">
            <div className="text-xs text-stone-500">Currency & Locale</div>
            <div className="mt-0.5 text-sm font-semibold text-stone-900">
              {config.currency} ({config.locale})
            </div>
          </div>
          <div className="rounded-xl bg-stone-50 p-3">
            <div className="text-xs text-stone-500">Vision LLM Receipt Parser</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${
                  config.llmConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="text-stone-900">
                {config.llmConfigured ? 'Configured' : 'Not configured (manual fallback)'}
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-stone-50 p-3">
            <div className="text-xs text-stone-500">New Sign-ups</div>
            <div className="mt-0.5 text-sm font-semibold text-stone-900">
              {config.allowRegistration ? 'Open' : 'Locked'}
            </div>
          </div>
        </div>
      </section>

      {/* MCP Server & API Tokens */}
      <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-2xs">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <Bot className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-stone-900">MCP Agent Access (Read-Only)</h2>
            <p className="mt-0.5 text-sm text-stone-500">
              Connect personal agents like Hermes via stateless Streamable HTTP to query your
              wallets, transactions, and spending summaries.
            </p>
          </div>
        </div>

        {/* Endpoint Box */}
        <div className="mt-4 rounded-xl border border-stone-200 bg-stone-50 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-stone-500">MCP Endpoint URL</div>
              <code className="text-sm font-semibold text-stone-900">{mcpEndpoint}</code>
            </div>
            <button
              type="button"
              onClick={() => void copyText(mcpEndpoint, 'endpoint')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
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
          <p className="mt-2 text-xs text-stone-500">
            Send <code className="rounded bg-stone-200/70 px-1 py-0.5">Authorization: Bearer &lt;token&gt;</code>.
            Available tools: <code>list_wallets</code>, <code>list_transactions</code>,{' '}
            <code>get_transaction</code>, <code>get_summary</code>.
          </p>
        </div>

        {/* Newly Created Token One-Time Reveal */}
        {newRawToken && (
          <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold tracking-wide text-emerald-900 uppercase">
                  Copy your new API token now — it will not be shown again
                </p>
                <code className="mt-1.5 block break-all rounded-lg bg-white px-3 py-2 text-xs font-semibold text-stone-900 ring-1 ring-emerald-200">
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
        <form onSubmit={handleCreateToken} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            type="text"
            maxLength={60}
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Token label (e.g. Hermes Personal Agent)"
            aria-label="New API token label"
            className="flex-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-sm text-stone-900 shadow-2xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 focus:outline-none"
          />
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
        <div className="mt-5 border-t border-stone-100 pt-4">
          <h3 className="mb-3 text-xs font-semibold tracking-wide text-stone-500 uppercase">
            Active Tokens
          </h3>
          {loadingTokens ? (
            <p className="text-sm text-stone-500">Loading tokens…</p>
          ) : tokens.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl bg-stone-50 px-4 py-3 text-sm text-stone-500">
              <KeyRound className="h-4 w-4 text-stone-400" />
              No MCP tokens created yet.
            </div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {tokens.map((tok) => (
                <li key={tok.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-stone-900">
                        {tok.label}
                      </span>
                      <code className="rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
                        {tok.token_prefix}…
                      </code>
                    </div>
                    <p className="mt-0.5 text-xs text-stone-500">
                      Created {formatTimestamp(tok.created_at, config.locale)} · Last used:{' '}
                      {formatTimestamp(tok.last_used_at, config.locale)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRevoke(tok.id, tok.label)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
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
