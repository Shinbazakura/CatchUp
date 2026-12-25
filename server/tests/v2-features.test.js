import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import Database from 'better-sqlite3'
import { createApp } from '../app.js'
import { closeDB, getDB, initDB } from '../config/db.js'
import { resetWorkerQueue, waitForIdle } from '../services/backlogWorker.js'
import { checkAndSendBacklogNudges } from '../services/nudgeService.js'
import { computeNextRunDate, processDueRecurringRules } from '../services/schedulerService.js'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

let tmpDir
let server
let baseUrl

async function jsonReq(route, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { ...headers }
  if (token) reqHeaders.Authorization = `Bearer ${token}`
  if (body !== undefined && !(body instanceof FormData)) {
    reqHeaders['Content-Type'] = 'application/json'
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers: reqHeaders,
    body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let data = null
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  return { status: res.status, headers: res.headers, data, rawText: text }
}

async function mcpRpc(token, payload) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(payload),
  })
  const raw = await res.text()
  const contentType = res.headers.get('content-type') || ''

  if (contentType.includes('text/event-stream')) {
    const dataLines = raw
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter(Boolean)
    const parsed = dataLines.map((line) => JSON.parse(line))
    return { status: res.status, data: parsed[parsed.length - 1] }
  }

  return { status: res.status, data: raw ? JSON.parse(raw) : null }
}

describe('CatchUp v2 Migration, Transfers, Analytics, Recurring, MCP v2 & Export Suite', () => {
  test('in-place v1 -> v3 SQLite migration preserves all data and passes foreign_key_check', async () => {
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catchup-mig-'))
    const v1DbPath = path.join(migDir, 'v1.db')

    try {
      // Seed an authentic v1 schema database
      const rawDb = new Database(v1DbPath)
      rawDb.pragma('foreign_keys = ON')
      rawDb.exec(`
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE wallets (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE transactions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          wallet_id TEXT NOT NULL REFERENCES wallets(id),
          type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
          amount REAL NOT NULL CHECK (amount > 0),
          category TEXT NOT NULL,
          note TEXT,
          image_url TEXT,
          date TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE photo_backlog (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          image_url TEXT NOT NULL,
          llm_result TEXT,
          status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'discarded')),
          confirmed_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE api_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          label TEXT NOT NULL,
          token_hash TEXT UNIQUE NOT NULL,
          token_prefix TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          last_used_at TEXT
        );

        INSERT INTO users (id, username, password_hash) VALUES ('u1', 'legacy_user', 'hash');
        INSERT INTO wallets (id, user_id, label) VALUES ('w1', 'u1', 'Cash');
        INSERT INTO transactions (id, user_id, wallet_id, type, amount, category, note, date)
          VALUES ('t1', 'u1', 'w1', 'expense', 35000, 'Food', 'Nasi Goreng', '2026-11-20');
        INSERT INTO photo_backlog (id, user_id, image_url, status)
          VALUES ('p1', 'u1', 'uploads/old-receipt.jpg', 'pending');
        INSERT INTO api_tokens (id, user_id, label, token_hash, token_prefix)
          VALUES ('tok1', 'u1', 'Legacy Hermes', 'abc123hash', 'cu_legacy01');
      `)
      rawDb.close()

      // Run v3 initDB -> triggers cross-dialect Knex upgrade from v1 SQLite
      const upgraded = await initDB(v1DbPath)

      const wallet = await upgraded('wallets').where({ id: 'w1' }).first()
      assert.equal(Number(wallet.initial_balance), 0)

      const user = await upgraded('users').where({ id: 'u1' }).first()
      assert.equal(user.username_lower, 'legacy_user')

      const tx = await upgraded('transactions').where({ id: 't1' }).first()
      assert.equal(Number(tx.amount), 35000)
      assert.equal(tx.to_wallet_id, null)
      assert.equal(Number(tx.transfer_fee), 0)
      assert.equal(Boolean(tx.is_adjustment), false)

      const inbox = await upgraded('review_inbox').where({ id: 'p1' }).first()
      assert.equal(inbox.source, 'photo')
      assert.equal(inbox.image_url, 'uploads/old-receipt.jpg')

      const tok = await upgraded('api_tokens').where({ id: 'tok1' }).first()
      assert.equal(tok.scope, 'read_only')

      const fkErrors = await upgraded.raw('PRAGMA foreign_key_check')
      assert.equal(fkErrors.length, 0)

      await closeDB()
    } finally {
      fs.rmSync(migDir, { recursive: true, force: true })
    }
  })

  test('computeNextRunDate clamps monthly anchor days (Jan 31 -> Feb 28 -> Mar 31)', () => {
    assert.equal(computeNextRunDate('2026-01-31', 'monthly', 31), '2026-02-28')
    assert.equal(computeNextRunDate('2026-02-28', 'monthly', 31), '2026-03-31')
    assert.equal(computeNextRunDate('2026-03-31', 'monthly', 31), '2026-04-30')
    assert.equal(computeNextRunDate('2026-04-30', 'monthly', 31), '2026-05-31')
    assert.equal(computeNextRunDate('2026-12-25', 'weekly', 25), '2027-01-01')
    assert.equal(computeNextRunDate('2024-02-29', 'yearly', 29), '2025-02-28')
  })

  describe('Live v2 Server End-to-End', () => {
    before(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catchup-v2-'))
      process.env.DB_PATH = path.join(tmpDir, 'v2.db')
      process.env.UPLOADS_DIR = path.join(tmpDir, 'uploads')
      process.env.JWT_SECRET = 'v2-test-secret'
      process.env.APP_CURRENCY = 'IDR'
      process.env.APP_LOCALE = 'id-ID'
      process.env.ALLOW_REGISTRATION = 'true'
      process.env.LLM_MOCK = 'true'
      process.env.BACKLOG_NUDGE_WEBHOOK_URL = ''

      fs.mkdirSync(process.env.UPLOADS_DIR, { recursive: true })
      await initDB(process.env.DB_PATH)

      const app = createApp()
      await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server.address()
          baseUrl = `http://127.0.0.1:${addr.port}`
          resolve()
        })
      })
    })

    after(async () => {
      resetWorkerQueue()
      await waitForIdle()
      if (server) {
        await new Promise((resolve) => server.close(resolve))
      }
      await closeDB()
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    test('transfers, reconciliation, analytics, budgets, recurring, scoped MCP v2, CSV export, backup & webhook nudges', async () => {
      // Register user
      const reg = await jsonReq('/api/auth/register', {
        method: 'POST',
        body: { username: 'v2user', password: 'password123' },
      })
      assert.equal(reg.status, 201)
      const jwt = reg.data.token

      // 1. Wallets with opening balances
      const wBank = await jsonReq('/api/wallets', {
        method: 'POST',
        token: jwt,
        body: { label: 'BCA', initial_balance: 1000000 },
      })
      const wCash = await jsonReq('/api/wallets', {
        method: 'POST',
        token: jwt,
        body: { label: 'Cash', initial_balance: 50000 },
      })
      assert.equal(wBank.status, 201)
      assert.equal(wCash.status, 201)
      const bankId = wBank.data.wallet.id
      const cashId = wCash.data.wallet.id

      // 2. First-class transfer with fee
      const sameWalletTransfer = await jsonReq('/api/transactions', {
        method: 'POST',
        token: jwt,
        body: {
          type: 'transfer',
          wallet_id: bankId,
          to_wallet_id: bankId,
          amount: 100000,
          date: '2026-12-05',
        },
      })
      assert.equal(sameWalletTransfer.status, 400)

      const transfer = await jsonReq('/api/transactions', {
        method: 'POST',
        token: jwt,
        body: {
          type: 'transfer',
          wallet_id: bankId,
          to_wallet_id: cashId,
          amount: 200000,
          transfer_fee: 2500,
          note: 'ATM withdrawal',
          date: '2026-12-05',
        },
      })
      assert.equal(transfer.status, 201)
      assert.equal(transfer.data.transaction.to_wallet_label, 'Cash')

      // Check accurate dual-wallet balances
      const walletsAfterTransfer = await jsonReq('/api/wallets', { token: jwt })
      const bca = walletsAfterTransfer.data.wallets.find((w) => w.id === bankId)
      const cash = walletsAfterTransfer.data.wallets.find((w) => w.id === cashId)
      assert.equal(bca.balance, 1000000 - 200000 - 2500) // 797500
      assert.equal(cash.balance, 50000 + 200000) // 250000

      // Deleting destination wallet must be blocked (409)
      const blockedCashDelete = await jsonReq(`/api/wallets/${cashId}`, {
        method: 'DELETE',
        token: jwt,
      })
      assert.equal(blockedCashDelete.status, 409)

      // Filtering transactions by destination wallet finds the transfer
      const cashTxs = await jsonReq(`/api/transactions?wallet_id=${cashId}`, { token: jwt })
      assert.equal(cashTxs.data.total, 1)
      assert.equal(cashTxs.data.items[0].type, 'transfer')

      // 3. Reconcile Cash balance: actual is 210000 -> logs 40000 adjustment expense
      const reconcile = await jsonReq(`/api/wallets/${cashId}/reconcile`, {
        method: 'POST',
        token: jwt,
        body: { actual_balance: 210000, date: '2026-12-10', note: 'Missing small cash spend' },
      })
      assert.equal(reconcile.status, 201)
      assert.equal(reconcile.data.difference, -40000)
      assert.equal(reconcile.data.adjustment_transaction.is_adjustment, true)
      assert.equal(reconcile.data.wallet.balance, 210000)

      // Add regular income & food expense + formula-injection note for CSV safety check
      await jsonReq('/api/transactions', {
        method: 'POST',
        token: jwt,
        body: {
          wallet_id: bankId,
          type: 'income',
          amount: 500000,
          category: 'Salary',
          note: 'Bonus',
          date: '2026-12-02',
        },
      })
      await jsonReq('/api/transactions', {
        method: 'POST',
        token: jwt,
        body: {
          wallet_id: cashId,
          type: 'expense',
          amount: 90000,
          category: 'Food',
          note: '=SUM(A1:A2) lunch',
          date: '2026-12-12',
        },
      })

      // 4. Budgets & Analytics
      await jsonReq('/api/budgets', {
        method: 'PUT',
        token: jwt,
        body: { category: 'Food', monthly_limit: 100000 },
      })
      await jsonReq('/api/budgets', {
        method: 'PUT',
        token: jwt,
        body: { category: null, monthly_limit: 120000 },
      })

      // Overview WITH adjustments: expense = 90000 (Food) + 40000 (Adjustment) + 2500 (Transfer Fee) = 132500
      const ovInc = await jsonReq('/api/analytics/overview?month=2026-12&include_adjustments=true', {
        token: jwt,
      })
      assert.equal(ovInc.status, 200)
      assert.equal(ovInc.data.kpis.total_income, 500000)
      assert.equal(ovInc.data.kpis.total_expense, 132500)
      assert.equal(ovInc.data.kpis.transfer_volume, 200000)
      assert.equal(ovInc.data.budgets.overall.status, 'over')
      const foodBudget = ovInc.data.budgets.categories.find((b) => b.category === 'Food')
      assert.equal(foodBudget.status, 'warning') // 90% >= 80%

      // Overview WITHOUT adjustments: expense = 90000 + 2500 = 92500
      const ovExc = await jsonReq('/api/analytics/overview?month=2026-12&include_adjustments=false', {
        token: jwt,
      })
      assert.equal(ovExc.data.kpis.total_expense, 92500)
      assert.equal(ovExc.data.budgets.overall.status, 'ok')

      // 6-month trend returns 6 points
      const trendRes = await jsonReq('/api/analytics/trend?months=6&end_month=2026-12', {
        token: jwt,
      })
      assert.equal(trendRes.status, 200)
      assert.equal(trendRes.data.series.length, 6)
      assert.equal(trendRes.data.series[5].month, '2026-12')

      // 5. Transfer screenshot upload with LLM mock
      const form = new FormData()
      form.append('photos', new Blob([TINY_PNG], { type: 'image/png' }), 'mock-transfer.png')
      const uploadTransfer = await jsonReq('/api/photos', {
        method: 'POST',
        token: jwt,
        body: form,
      })
      assert.equal(uploadTransfer.status, 201)
      await waitForIdle()
      const inboxAfterPhoto = await jsonReq('/api/inbox?status=pending&source=photo', {
        token: jwt,
      })
      assert.equal(inboxAfterPhoto.data.items[0].llm_result.extracted.type, 'transfer')
      assert.equal(inboxAfterPhoto.data.items[0].llm_result.extracted.transfer_fee, 2500)

      // 6. Recurring rules (auto_log + queue_inbox)
      const ruleAuto = await jsonReq('/api/recurring', {
        method: 'POST',
        token: jwt,
        body: {
          wallet_id: bankId,
          type: 'expense',
          amount: 55000,
          category: 'Bills',
          note: 'Spotify',
          cadence: 'monthly',
          next_run_date: '2026-12-20',
          execution_mode: 'auto_log',
        },
      })
      assert.equal(ruleAuto.status, 201)
      // Since 2026-12-20 <= today (2026-12-25), auto_log fired immediately and advanced to 2027-01-20
      assert.equal(ruleAuto.data.rule.next_run_date, '2027-01-20')

      const ruleQueue = await jsonReq('/api/recurring', {
        method: 'POST',
        token: jwt,
        body: {
          wallet_id: bankId,
          type: 'expense',
          amount: 300000,
          category: 'Bills',
          note: 'Electricity Bill',
          cadence: 'monthly',
          next_run_date: '2026-12-22',
          execution_mode: 'queue_inbox',
        },
      })
      assert.equal(ruleQueue.status, 201)
      const recurringInbox = await jsonReq('/api/inbox?status=pending&source=recurring', {
        token: jwt,
      })
      assert.equal(recurringInbox.data.items.length, 1)
      assert.equal(recurringInbox.data.items[0].draft_payload.note, 'Electricity Bill')

      // Idempotent re-run produces 0 duplicates
      const extraRuns = await processDueRecurringRules({ today: '2026-12-25' })
      assert.equal(extraRuns, 0)

      // 7. Scoped MCP v2 tokens (read_only vs read_and_draft)
      const roTok = await jsonReq('/api/tokens', {
        method: 'POST',
        token: jwt,
        body: { label: 'ReadOnly Bot', scope: 'read_only' },
      })
      const rwTok = await jsonReq('/api/tokens', {
        method: 'POST',
        token: jwt,
        body: { label: 'Hermes Draft Bot', scope: 'read_and_draft' },
      })
      assert.equal(roTok.data.token.scope, 'read_only')
      assert.equal(rwTok.data.token.scope, 'read_and_draft')

      // Read-only token can call get_budget_status
      const mcpBudgets = await mcpRpc(roTok.data.raw_token, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_budget_status', arguments: { month: '2026-12' } },
      })
      assert.equal(mcpBudgets.status, 200)
      assert.ok(!mcpBudgets.data.result.isError)

      // Read-only token is blocked from submit_transaction_draft
      const roDenied = await mcpRpc(roTok.data.raw_token, {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'submit_transaction_draft',
          arguments: { type: 'expense', amount: 15000, note: 'Snack' },
        },
      })
      assert.equal(roDenied.status, 200)
      assert.equal(roDenied.data.result.isError, true)

      // read_and_draft token can submit text draft AND base64 receipt photo draft
      const balanceBeforeDraft = (await jsonReq('/api/wallets', { token: jwt })).data.wallets.find(
        (w) => w.id === cashId,
      ).balance

      const draftRes = await mcpRpc(rwTok.data.raw_token, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'submit_transaction_draft',
          arguments: {
            type: 'expense',
            amount: 33000,
            wallet_id: cashId,
            category: 'Food',
            note: 'Bakso from Hermes chat',
            agent_note: 'Logged via Telegram message',
          },
        },
      })
      assert.equal(draftRes.status, 200)
      assert.ok(!draftRes.data.result.isError)

      // Balance must NOT change until human confirms
      const balanceAfterDraft = (await jsonReq('/api/wallets', { token: jwt })).data.wallets.find(
        (w) => w.id === cashId,
      ).balance
      assert.equal(balanceAfterDraft, balanceBeforeDraft)

      const photoDraftRes = await mcpRpc(rwTok.data.raw_token, {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'submit_receipt_photo_draft',
          arguments: {
            image_base64: TINY_PNG.toString('base64'),
            mime_type: 'image/png',
            filename: 'telegram-coffee.png',
            agent_note: 'Forwarded photo from WhatsApp',
          },
        },
      })
      assert.equal(photoDraftRes.status, 200)
      assert.ok(!photoDraftRes.data.result.isError)
      await waitForIdle()

      const mcpInbox = await mcpRpc(rwTok.data.raw_token, {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'list_review_inbox', arguments: { source: 'mcp_agent' } },
      })
      const mcpInboxPayload = JSON.parse(mcpInbox.data.result.content[0].text)
      assert.equal(mcpInboxPayload.items.length, 2)

      // 8. CSV export with BOM & formula-injection escaping
      const csvRes = await fetch(`${baseUrl}/api/transactions/export`, {
        headers: { Authorization: `Bearer ${jwt}` },
      })
      assert.equal(csvRes.status, 200)
      const csvBuf = Buffer.from(await csvRes.arrayBuffer())
      assert.equal(csvBuf[0], 0xef)
      assert.equal(csvBuf[1], 0xbb)
      assert.equal(csvBuf[2], 0xbf)
      const csvText = csvBuf.subarray(3).toString('utf8')
      assert.ok(csvText.startsWith('date,type,wallet,to_wallet,category,amount,transfer_fee,is_adjustment,note'))
      assert.ok(csvText.includes("'=SUM(A1:A2) lunch"))

      // 9. Online SQLite database backup download
      const backupRes = await fetch(`${baseUrl}/api/backup/db`, {
        headers: { Authorization: `Bearer ${jwt}` },
      })
      assert.equal(backupRes.status, 200)
      const backupBuf = Buffer.from(await backupRes.arrayBuffer())
      assert.equal(backupBuf.subarray(0, 15).toString('ascii'), 'SQLite format 3')

      // 10. Webhook stale-backlog nudge & cooldown
      process.env.BACKLOG_NUDGE_WEBHOOK_URL = 'https://nudge.example.test/hook'
      process.env.BACKLOG_NUDGE_STALE_HOURS = '24'
      process.env.BACKLOG_NUDGE_COOLDOWN_HOURS = '24'

      // Backdate an inbox item so it's 48h old
      const oldIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString()
      await getDB()('review_inbox')
        .where({ status: 'pending' })
        .update({ created_at: oldIso })

      const webhookCalls = []
      const fakeFetch = async (url, init) => {
        webhookCalls.push({ url, body: JSON.parse(init.body) })
        return { ok: true, status: 200 }
      }

      const firstPass = await checkAndSendBacklogNudges({ fetchImpl: fakeFetch })
      assert.equal(firstPass.sent, 1)
      assert.equal(webhookCalls.length, 1)
      assert.equal(webhookCalls[0].body.event, 'catchup.inbox_stale')

      // Immediate second pass must be suppressed by cooldown
      const secondPass = await checkAndSendBacklogNudges({ fetchImpl: fakeFetch })
      assert.equal(secondPass.sent, 0)
      assert.equal(webhookCalls.length, 1)
    })
  })
})
