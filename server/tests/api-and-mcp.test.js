import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { createApp } from '../app.js'
import { closeDB, initDB } from '../config/db.js'
import * as photoBacklogModel from '../models/photoBacklogModel.js'
import { resetWorkerQueue, waitForIdle } from '../services/backlogWorker.js'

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
  return { status: res.status, headers: res.headers, data }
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

describe('CatchUp v1 API & MCP Integration Suite', () => {
  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catchup-test-'))
    process.env.DB_PATH = path.join(tmpDir, 'test.db')
    process.env.UPLOADS_DIR = path.join(tmpDir, 'uploads')
    process.env.JWT_SECRET = 'test-secret-key'
    process.env.APP_CURRENCY = 'IDR'
    process.env.APP_LOCALE = 'id-ID'
    process.env.ALLOW_REGISTRATION = 'true'
    process.env.LLM_MOCK = 'true'
    process.env.LLM_API_KEY = ''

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

  test('health and public runtime config endpoints work', async () => {
    const health = await jsonReq('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.data.status, 'ok')

    const cfg = await jsonReq('/api/config')
    assert.equal(cfg.status, 200)
    assert.equal(cfg.data.currency, 'IDR')
    assert.equal(cfg.data.locale, 'id-ID')
    assert.equal(cfg.data.allowRegistration, true)
    assert.equal(cfg.data.llmConfigured, true)
    assert.ok(Array.isArray(cfg.data.presetCategories))
  })

  test('full end-to-end flow: auth, wallets, transactions, photo backlog, privacy, and MCP', async () => {
    // 1. Auth: register, duplicate rejection, login, me, registration lock
    const regA = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: { username: 'alice', password: 'password123' },
    })
    assert.equal(regA.status, 201)
    assert.ok(regA.data.token)
    assert.equal(regA.data.user.username, 'alice')
    const tokenA = regA.data.token

    const dupReg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: { username: 'ALICE', password: 'password123' },
    })
    assert.equal(dupReg.status, 409)

    const badLogin = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: { username: 'alice', password: 'wrong' },
    })
    assert.equal(badLogin.status, 401)

    const loginA = await jsonReq('/api/auth/login', {
      method: 'POST',
      body: { username: 'alice', password: 'password123' },
    })
    assert.equal(loginA.status, 200)

    const meA = await jsonReq('/api/auth/me', { token: tokenA })
    assert.equal(meA.status, 200)
    assert.equal(meA.data.user.username, 'alice')

    // Register second user for cross-user isolation checks
    const regB = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: { username: 'bob', password: 'password123' },
    })
    assert.equal(regB.status, 201)
    const tokenB = regB.data.token

    // Registration lock check
    process.env.ALLOW_REGISTRATION = 'false'
    const lockedReg = await jsonReq('/api/auth/register', {
      method: 'POST',
      body: { username: 'charlie', password: 'password123' },
    })
    assert.equal(lockedReg.status, 403)
    process.env.ALLOW_REGISTRATION = 'true'

    // 2. Wallets & transaction precondition
    const noWalletTx = await jsonReq('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: { wallet_id: 'missing', type: 'expense', amount: 10000, category: 'Food' },
    })
    assert.equal(noWalletTx.status, 400)

    const wCash = await jsonReq('/api/wallets', {
      method: 'POST',
      token: tokenA,
      body: { label: 'Cash' },
    })
    assert.equal(wCash.status, 201)
    const cashId = wCash.data.wallet.id

    const wBank = await jsonReq('/api/wallets', {
      method: 'POST',
      token: tokenA,
      body: { label: 'Main Bank' },
    })
    assert.equal(wBank.status, 201)
    const bankId = wBank.data.wallet.id

    const dupWallet = await jsonReq('/api/wallets', {
      method: 'POST',
      token: tokenA,
      body: { label: 'cash' },
    })
    assert.equal(dupWallet.status, 409)

    const renamed = await jsonReq(`/api/wallets/${bankId}`, {
      method: 'PATCH',
      token: tokenA,
      body: { label: 'BCA Bank' },
    })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.data.wallet.label, 'BCA Bank')

    // 3. Manual Transactions + Validation + Filters + Balances
    const badAmount = await jsonReq('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: { wallet_id: cashId, type: 'expense', amount: 0, category: 'Food' },
    })
    assert.equal(badAmount.status, 400)

    const txIncome = await jsonReq('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: {
        wallet_id: bankId,
        type: 'income',
        amount: 500000,
        category: 'Salary',
        note: 'Freelance payout',
        date: '2026-12-01',
      },
    })
    assert.equal(txIncome.status, 201)

    const txExpense = await jsonReq('/api/transactions', {
      method: 'POST',
      token: tokenA,
      body: {
        wallet_id: cashId,
        type: 'expense',
        amount: 25000,
        category: 'Transport',
        note: 'Gojek ride',
        date: '2026-12-10',
      },
    })
    assert.equal(txExpense.status, 201)

    // Delete wallet with transactions must be blocked with 409 & count
    const blockedDelete = await jsonReq(`/api/wallets/${cashId}`, {
      method: 'DELETE',
      token: tokenA,
    })
    assert.equal(blockedDelete.status, 409)
    assert.equal(blockedDelete.data.transaction_count, 1)

    // Create and delete an empty wallet succeeds
    const tempWallet = await jsonReq('/api/wallets', {
      method: 'POST',
      token: tokenA,
      body: { label: 'Temp E-Wallet' },
    })
    const delEmpty = await jsonReq(`/api/wallets/${tempWallet.data.wallet.id}`, {
      method: 'DELETE',
      token: tokenA,
    })
    assert.equal(delEmpty.status, 200)

    // Filter transactions by search & wallet
    const filtered = await jsonReq(`/api/transactions?wallet_id=${cashId}&search=gojek`, {
      token: tokenA,
    })
    assert.equal(filtered.status, 200)
    assert.equal(filtered.data.total, 1)
    assert.equal(filtered.data.items[0].id, txExpense.data.transaction.id)

    // Bob cannot see Alice's transaction
    const bobRead = await jsonReq(`/api/transactions/${txExpense.data.transaction.id}`, {
      token: tokenB,
    })
    assert.equal(bobRead.status, 404)

    // 4. Photo Upload, Backlog Queue, LLM Mock, Privacy & Disk Cleanup
    const form = new FormData()
    form.append('photos', new Blob([TINY_PNG], { type: 'image/png' }), 'coffee.png')
    form.append('photos', new Blob([TINY_PNG], { type: 'image/png' }), 'mock-low.png')
    form.append('photos', new Blob([TINY_PNG], { type: 'image/png' }), 'mock-fail.png')

    const uploadRes = await jsonReq('/api/photos', {
      method: 'POST',
      token: tokenA,
      body: form,
    })
    assert.equal(uploadRes.status, 201)
    assert.equal(uploadRes.data.items.length, 3)

    await waitForIdle()

    const backlogRes = await jsonReq('/api/photos/backlog?status=pending', { token: tokenA })
    assert.equal(backlogRes.status, 200)
    assert.equal(backlogRes.data.pending_count, 3)

    const readyItem = backlogRes.data.items.find((i) => i.image_url.includes('coffee'))
    const lowItem = backlogRes.data.items.find((i) => i.image_url.includes('mock-low'))
    const failItem = backlogRes.data.items.find((i) => i.image_url.includes('mock-fail'))

    assert.equal(readyItem.llm_result.parse_status, 'ready')
    assert.equal(readyItem.llm_result.confidence, 'high')
    assert.equal(readyItem.llm_result.extracted.amount, 45000)

    assert.equal(lowItem.llm_result.parse_status, 'ready')
    assert.equal(lowItem.llm_result.confidence, 'low')
    assert.equal(lowItem.llm_result.extracted, null)

    assert.equal(failItem.llm_result.parse_status, 'failed')
    assert.ok(failItem.llm_result.error)

    // Authenticated receipt image serving
    const readyFilename = path.basename(readyItem.image_url)
    const imgUnauth = await fetch(`${baseUrl}/api/uploads/${readyFilename}`)
    assert.equal(imgUnauth.status, 401)

    const imgBob = await fetch(`${baseUrl}/api/uploads/${readyFilename}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    })
    assert.equal(imgBob.status, 404)

    const imgAlice = await fetch(`${baseUrl}/api/uploads/${readyFilename}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    })
    assert.equal(imgAlice.status, 200)

    // Retry failed item
    const retryRes = await jsonReq(`/api/photos/backlog/${failItem.id}/retry`, {
      method: 'POST',
      token: tokenA,
    })
    assert.equal(retryRes.status, 200)
    await waitForIdle()

    // Confirm ready item into a transaction
    const confirmRes = await jsonReq(`/api/photos/backlog/${readyItem.id}/confirm`, {
      method: 'POST',
      token: tokenA,
      body: {
        wallet_id: cashId,
        type: 'expense',
        amount: 45000,
        category: 'Food',
        note: 'Coffee & Pastry Receipt',
        date: '2026-12-15',
      },
    })
    assert.equal(confirmRes.status, 201)
    assert.equal(confirmRes.data.backlog_item.status, 'confirmed')
    assert.equal(
      confirmRes.data.backlog_item.confirmed_transaction_id,
      confirmRes.data.transaction.id,
    )
    assert.equal(confirmRes.data.transaction.image_url, readyItem.image_url)

    // Discard lowItem & verify file removed from disk
    const lowDiskPath = path.join(process.env.UPLOADS_DIR, path.basename(lowItem.image_url))
    assert.equal(fs.existsSync(lowDiskPath), true)
    const discardRes = await jsonReq(`/api/photos/backlog/${lowItem.id}/discard`, {
      method: 'POST',
      token: tokenA,
    })
    assert.equal(discardRes.status, 200)
    assert.equal(discardRes.data.backlog_item.status, 'discarded')
    assert.equal(fs.existsSync(lowDiskPath), false)

    // Startup recovery check on stuck processing item
    await photoBacklogModel.updateLlmResult(failItem.id, {
      parse_status: 'processing',
      confidence: null,
      extracted: null,
      error: null,
    })
    const recoveredCount = await photoBacklogModel.recoverStuckProcessing()
    assert.equal(recoveredCount, 1)
    const afterRecover = await photoBacklogModel.findById(failItem.id)
    assert.equal(afterRecover.llm_result.parse_status, 'failed')

    // 5. MCP Read-Only Server (/mcp) + Personal Access Tokens
    const tokRes = await jsonReq('/api/tokens', {
      method: 'POST',
      token: tokenA,
      body: { label: 'Hermes Test Agent' },
    })
    assert.equal(tokRes.status, 201)
    const pat = tokRes.data.raw_token
    const tokenId = tokRes.data.token.id
    assert.ok(pat.startsWith('cu_'))

    // Unauthorized MCP request rejected
    const mcpUnauth = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    })
    assert.equal(mcpUnauth.status, 401)

    // GET /mcp returns 405
    const mcpGet = await fetch(`${baseUrl}/mcp`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${pat}` },
    })
    assert.equal(mcpGet.status, 405)

    // List MCP tools
    const toolsList = await mcpRpc(pat, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {},
    })
    assert.equal(toolsList.status, 200)
    const toolNames = toolsList.data.result.tools.map((t) => t.name).sort()
    assert.deepEqual(toolNames, [
      'get_budget_status',
      'get_summary',
      'get_transaction',
      'list_recurring_rules',
      'list_review_inbox',
      'list_transactions',
      'list_wallets',
      'submit_receipt_photo_draft',
      'submit_transaction_draft',
    ])

    // Call list_wallets via MCP
    const mcpWallets = await mcpRpc(pat, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'list_wallets', arguments: {} },
    })
    assert.equal(mcpWallets.status, 200)
    const walletsPayload = JSON.parse(mcpWallets.data.result.content[0].text)
    assert.equal(walletsPayload.currency, 'IDR')
    assert.equal(walletsPayload.total_balance, 500000 - 25000 - 45000)
    assert.equal(walletsPayload.wallets.length, 2)

    // Call get_summary via MCP
    const mcpSummary = await mcpRpc(pat, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'get_summary',
        arguments: { date_from: '2026-12-01', date_to: '2026-12-31' },
      },
    })
    assert.equal(mcpSummary.status, 200)
    const summaryPayload = JSON.parse(mcpSummary.data.result.content[0].text)
    assert.equal(summaryPayload.total_income, 500000)
    assert.equal(summaryPayload.total_expense, 70000)
    assert.equal(summaryPayload.net, 430000)

    // Call get_transaction via MCP
    const confirmedTxId = confirmRes.data.transaction.id
    const mcpTx = await mcpRpc(pat, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'get_transaction', arguments: { id: confirmedTxId } },
    })
    assert.equal(mcpTx.status, 200)
    const txPayload = JSON.parse(mcpTx.data.result.content[0].text)
    assert.equal(txPayload.transaction.id, confirmedTxId)

    // Revoke token & confirm immediate rejection
    const revokeRes = await jsonReq(`/api/tokens/${tokenId}`, {
      method: 'DELETE',
      token: tokenA,
    })
    assert.equal(revokeRes.status, 200)

    const mcpRevoked = await mcpRpc(pat, {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/list',
      params: {},
    })
    assert.equal(mcpRevoked.status, 401)

    // 6. Deleting photo-backed transaction deletes the receipt image from disk
    const readyDiskPath = path.join(process.env.UPLOADS_DIR, path.basename(readyItem.image_url))
    assert.equal(fs.existsSync(readyDiskPath), true)
    const delTx = await jsonReq(`/api/transactions/${confirmedTxId}`, {
      method: 'DELETE',
      token: tokenA,
    })
    assert.equal(delTx.status, 200)
    assert.equal(fs.existsSync(readyDiskPath), false)
  })
})
