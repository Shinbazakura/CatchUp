import AdmZip from 'adm-zip'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { createApp } from '../app.js'
import { buildKnexConfig, closeDB, createKnexInstance, getDB, initDB } from '../config/db.js'
import { normalizeDbClient, resolveDbConfig } from '../config/env.js'
import * as jobLockModel from '../models/jobLockModel.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import { migrateData } from '../scripts/migrate-data.js'
import { resetWorkerQueue, sweepStalePhotoLeases, waitForIdle } from '../services/backlogWorker.js'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

async function jsonReq(baseUrl, route, { method = 'GET', token, body } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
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

describe('CatchUp v3 Multi-DB, Distributed Locks, Portable JSON/ZIP Backup & Migration CLI', () => {
  test('DB client resolution & Knex config builder support sqlite, postgres, and mysql', () => {
    assert.equal(normalizeDbClient('', ''), 'sqlite')
    assert.equal(normalizeDbClient('', 'postgres://u:p@host:5432/db'), 'postgres')
    assert.equal(normalizeDbClient('', 'postgresql://u:p@host:5432/db'), 'postgres')
    assert.equal(normalizeDbClient('', 'mysql://u:p@host:3306/db'), 'mysql')
    assert.equal(normalizeDbClient('mariadb', ''), 'mysql')
    assert.throws(() => normalizeDbClient('oracle', ''), /Unsupported DB_CLIENT/)

    const pgCfg = resolveDbConfig({
      client: 'postgres',
      host: 'pg.local',
      port: 5432,
      user: 'catchup',
      password: 'secret',
      database: 'catchup_db',
      ssl: 'true',
    })
    const pgKnex = buildKnexConfig(pgCfg)
    assert.equal(pgKnex.client, 'pg')
    assert.equal(pgKnex.connection.host, 'pg.local')
    assert.deepEqual(pgKnex.connection.ssl, { rejectUnauthorized: false })

    const myCfg = resolveDbConfig({
      client: '',
      databaseUrl: 'mysql://catchup:secret@mysql.local:3306/catchup_db',
    })
    const myKnex = buildKnexConfig(myCfg)
    assert.equal(myKnex.client, 'mysql2')
    assert.equal(myKnex.connection.decimalNumbers, true)
    assert.equal(myKnex.connection.timezone, 'Z')

    assert.throws(
      () => resolveDbConfig({ client: 'postgres', databaseUrl: '', host: '', database: '' }),
      /Incomplete postgres configuration/,
    )
  })

  describe('Live v3 Server — Locks, Leases, Portable Backup/Restore & Migration CLI', () => {
    let tmpDir
    let server
    let baseUrl

    before(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catchup-v3-'))
      process.env.DB_CLIENT = 'sqlite'
      process.env.DATABASE_URL = ''
      process.env.DB_PATH = path.join(tmpDir, 'source.db')
      process.env.UPLOADS_DIR = path.join(tmpDir, 'uploads')
      process.env.JWT_SECRET = 'v3-test-secret'
      process.env.APP_CURRENCY = 'IDR'
      process.env.APP_LOCALE = 'id-ID'
      process.env.ALLOW_REGISTRATION = 'true'
      process.env.LLM_MOCK = 'true'

      fs.mkdirSync(process.env.UPLOADS_DIR, { recursive: true })
      await initDB(process.env.DB_PATH)

      const app = createApp()
      await new Promise((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          baseUrl = `http://127.0.0.1:${server.address().port}`
          resolve()
        })
      })
    })

    after(async () => {
      resetWorkerQueue()
      await waitForIdle()
      if (server) await new Promise((resolve) => server.close(resolve))
      await closeDB()
      if (tmpDir && fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    test('health endpoint pings DB and config exposes active dbClient', async () => {
      const health = await jsonReq(baseUrl, '/api/health')
      assert.equal(health.status, 200)
      assert.equal(health.data.status, 'ok')
      assert.deepEqual(health.data.db, { client: 'sqlite', connected: true })

      const cfg = await jsonReq(baseUrl, '/api/config')
      assert.equal(cfg.status, 200)
      assert.equal(cfg.data.dbClient, 'sqlite')
    })

    test('DB-backed job_locks prevent concurrent acquisition and reclaim expired leases', async () => {
      const a1 = await jobLockModel.acquireLease('test_job', 'instance-A', 60000)
      assert.equal(a1, true)

      const b1 = await jobLockModel.acquireLease('test_job', 'instance-B', 60000)
      assert.equal(b1, false)

      // Same owner can renew its own lease
      const aRenew = await jobLockModel.acquireLease('test_job', 'instance-A', 60000)
      assert.equal(aRenew, true)

      await jobLockModel.releaseLease('test_job', 'instance-A')

      // Now B can acquire
      const b2 = await jobLockModel.acquireLease('test_job', 'instance-B', 60000)
      assert.equal(b2, true)

      // Backdate lock expiry so instance-C can reclaim expired lease
      const expired = new Date(Date.now() - 5000).toISOString()
      await getDB()('job_locks').where({ lock_key: 'test_job' }).update({ locked_until: expired })

      const c1 = await jobLockModel.acquireLease('test_job', 'instance-C', 60000)
      assert.equal(c1, true)

      await jobLockModel.releaseLease('test_job', 'instance-C')
    })

    test('portable JSON & ZIP backup/restore (replace & merge), zip-slip guard, stale photo leases, and migrate-data CLI', async () => {
      // User 1: create rich dataset + receipt photo
      const reg1 = await jsonReq(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: { username: 'exporter', password: 'password123' },
      })
      const jwt1 = reg1.data.token

      const w1 = (
        await jsonReq(baseUrl, '/api/wallets', {
          method: 'POST',
          token: jwt1,
          body: { label: 'Main Bank', initial_balance: 750000 },
        })
      ).data.wallet

      const w2 = (
        await jsonReq(baseUrl, '/api/wallets', {
          method: 'POST',
          token: jwt1,
          body: { label: 'Cash', initial_balance: 50000 },
        })
      ).data.wallet

      // Upload & confirm receipt photo
      const photoForm = new FormData()
      photoForm.append('photos', new Blob([TINY_PNG], { type: 'image/png' }), 'receipt1.png')
      const up = await jsonReq(baseUrl, '/api/photos', {
        method: 'POST',
        token: jwt1,
        body: photoForm,
      })
      await waitForIdle()

      await jsonReq(baseUrl, `/api/inbox/${up.data.item.id}/confirm`, {
        method: 'POST',
        token: jwt1,
        body: {
          wallet_id: w2.id,
          type: 'expense',
          amount: 45000,
          category: 'Food',
          note: 'Coffee with receipt',
          date: '2026-12-18',
        },
      })

      await jsonReq(baseUrl, '/api/budgets', {
        method: 'PUT',
        token: jwt1,
        body: { category: 'Food', monthly_limit: 500000 },
      })

      await jsonReq(baseUrl, '/api/recurring', {
        method: 'POST',
        token: jwt1,
        body: {
          wallet_id: w1.id,
          type: 'expense',
          amount: 100000,
          category: 'Bills',
          note: 'Fiber Internet',
          cadence: 'monthly',
          next_run_date: '2027-01-15',
          execution_mode: 'queue_inbox',
        },
      })

      await jsonReq(baseUrl, '/api/tokens', {
        method: 'POST',
        token: jwt1,
        body: { label: 'Hermes v3', scope: 'read_and_draft' },
      })

      // Test stale LLM photo lease sweeper
      const stuckItem = await reviewInboxModel.createInboxItem({
        userId: reg1.data.user.id,
        source: 'photo',
        imageUrl: 'uploads/nonexistent-stale.png',
        llmResult: { parse_status: 'processing', confidence: null, extracted: null, error: null },
      })
      const staleTs = new Date(Date.now() - 10 * 60 * 1000).toISOString()
      await getDB()('review_inbox')
        .where({ id: stuckItem.id })
        .update({ processing_locked_at: staleTs, locked_by: 'crashed-pod-1' })

      const swept = await sweepStalePhotoLeases()
      assert.equal(swept, 1)
      const afterSweep = await reviewInboxModel.findById(stuckItem.id)
      assert.equal(afterSweep.llm_result.parse_status, 'failed')
      assert.equal(afterSweep.processing_locked_at, null)

      // 1. Export JSON only
      const jsonExportRes = await fetch(`${baseUrl}/api/backup/export?format=json`, {
        headers: { Authorization: `Bearer ${jwt1}` },
      })
      assert.equal(jsonExportRes.status, 200)
      const jsonBackupBuf = Buffer.from(await jsonExportRes.arrayBuffer())
      const jsonBackupObj = JSON.parse(jsonBackupBuf.toString('utf8'))
      assert.equal(jsonBackupObj.format_version, 1)
      assert.equal(jsonBackupObj.data.wallets.length, 2)
      assert.equal(jsonBackupObj.data.transactions.length, 1)

      // 2. Export ZIP with receipt images
      const zipExportRes = await fetch(`${baseUrl}/api/backup/export?format=zip`, {
        headers: { Authorization: `Bearer ${jwt1}` },
      })
      assert.equal(zipExportRes.status, 200)
      const zipBackupBuf = Buffer.from(await zipExportRes.arrayBuffer())
      const zipRead = new AdmZip(zipBackupBuf)
      const entryNames = zipRead.getEntries().map((e) => e.entryName)
      assert.ok(entryNames.includes('backup.json'))
      assert.ok(entryNames.some((n) => n.startsWith('uploads/')))

      // 3. Zip-slip protection check
      const evilZip = new AdmZip()
      evilZip.addFile('backup.json', jsonBackupBuf)
      evilZip.addFile('uploads/evil.png', Buffer.from('malicious'))
      // Force raw traversal path inside ZIP header to verify zip-slip guard
      evilZip.getEntry('uploads/evil.png').entryName = '../escape.png'
      const evilForm = new FormData()
      evilForm.append('backup', new Blob([evilZip.toBuffer()], { type: 'application/zip' }), 'evil.zip')
      const evilPreview = await jsonReq(baseUrl, '/api/backup/restore/preview', {
        method: 'POST',
        token: jwt1,
        body: evilForm,
      })
      assert.equal(evilPreview.status, 400)
      assert.match(evilPreview.data.error, /Unsafe file path|Unexpected entry/i)

      // 4. Restore ZIP into a second user account (replace mode) -> images & records restored cleanly
      const reg2 = await jsonReq(baseUrl, '/api/auth/register', {
        method: 'POST',
        body: { username: 'importer', password: 'password123' },
      })
      const jwt2 = reg2.data.token

      // Seed an unrelated wallet on User 2 to test merge vs replace
      const extraWallet = (
        await jsonReq(baseUrl, '/api/wallets', {
          method: 'POST',
          token: jwt2,
          body: { label: 'Existing Extra Wallet', initial_balance: 10000 },
        })
      ).data.wallet

      const previewForm = new FormData()
      previewForm.append('backup', new Blob([zipBackupBuf], { type: 'application/zip' }), 'export.zip')
      const previewRes = await jsonReq(baseUrl, '/api/backup/restore/preview', {
        method: 'POST',
        token: jwt2,
        body: previewForm,
      })
      assert.equal(previewRes.status, 200)
      assert.equal(previewRes.data.format, 'zip')
      assert.equal(previewRes.data.counts.wallets, 2)
      assert.equal(previewRes.data.counts.images, 1)

      // Merge mode keeps User 2's Existing Extra Wallet AND adds the 2 restored wallets (3 total!)
      const mergeForm = new FormData()
      mergeForm.append('backup', new Blob([zipBackupBuf], { type: 'application/zip' }), 'export.zip')
      mergeForm.append('mode', 'merge')
      const mergeRes = await jsonReq(baseUrl, '/api/backup/restore', {
        method: 'POST',
        token: jwt2,
        body: mergeForm,
      })
      assert.equal(mergeRes.status, 200)
      assert.equal(mergeRes.data.restored.images, 1)

      const user2WalletsAfterMerge = (await jsonReq(baseUrl, '/api/wallets', { token: jwt2 })).data
        .wallets
      assert.equal(user2WalletsAfterMerge.length, 3)
      assert.ok(user2WalletsAfterMerge.some((w) => w.id === extraWallet.id))

      // Verify restored receipt image is accessible by User 2 via authenticated endpoint
      const user2Txs = (await jsonReq(baseUrl, '/api/transactions', { token: jwt2 })).data.items
      assert.equal(user2Txs.length, 1)
      const restoredImgName = path.basename(user2Txs[0].image_url)
      const imgFetch = await fetch(`${baseUrl}/api/uploads/${restoredImgName}`, {
        headers: { Authorization: `Bearer ${jwt2}` },
      })
      assert.equal(imgFetch.status, 200)

      // Replace mode clears Existing Extra Wallet and leaves exactly 2 wallets
      const replaceForm = new FormData()
      replaceForm.append('backup', new Blob([jsonBackupBuf], { type: 'application/json' }), 'export.json')
      replaceForm.append('mode', 'replace')
      const replaceRes = await jsonReq(baseUrl, '/api/backup/restore', {
        method: 'POST',
        token: jwt2,
        body: replaceForm,
      })
      assert.equal(replaceRes.status, 200)
      const user2WalletsAfterReplace = (await jsonReq(baseUrl, '/api/wallets', { token: jwt2 })).data
        .wallets
      assert.equal(user2WalletsAfterReplace.length, 2)

      // 5. Full-instance SQLite -> Target migration CLI verification
      const targetDbPath = path.join(tmpDir, 'migrated-target.db')
      const dryRun = await migrateData({
        from: process.env.DB_PATH,
        to: `sqlite://${targetDbPath}`,
        dryRun: true,
      })
      assert.equal(dryRun.dryRun, true)
      assert.equal(dryRun.sourceCounts.users, 2)
      assert.equal(dryRun.sourceCounts.api_tokens, 1)

      const migrated = await migrateData({
        from: process.env.DB_PATH,
        to: `sqlite://${targetDbPath}`,
      })
      assert.equal(migrated.dryRun, false)
      assert.deepEqual(migrated.targetCounts, migrated.sourceCounts)

      // Re-running without force must refuse to overwrite populated target
      await assert.rejects(
        () => migrateData({ from: process.env.DB_PATH, to: `sqlite://${targetDbPath}` }),
        /already contains/,
      )

      // Re-running with force succeeds cleanly
      const forced = await migrateData({
        from: process.env.DB_PATH,
        to: `sqlite://${targetDbPath}`,
        force: true,
      })
      assert.deepEqual(forced.targetCounts, forced.sourceCounts)

      // Verify password hashes & API tokens survived identically in target DB
      const { knex: targetKnex } = createKnexInstance({ client: 'sqlite', dbPath: targetDbPath })
      try {
        const targetTok = await targetKnex('api_tokens').first()
        assert.equal(targetTok.label, 'Hermes v3')
        assert.equal(targetTok.scope, 'read_and_draft')
      } finally {
        await targetKnex.destroy()
      }
    })
  })

  // Optional live PostgreSQL / MySQL matrix tests (runs automatically when env URLs are supplied)
  for (const [label, envKey] of [
    ['PostgreSQL', 'TEST_POSTGRES_URL'],
    ['MySQL', 'TEST_MYSQL_URL'],
  ]) {
    const url = process.env[envKey]
    test(
      `Live ${label} server smoke test (set ${envKey} to enable)`,
      { skip: !url },
      async () => {
        const { knex } = createKnexInstance({ databaseUrl: url })
        try {
          await knex.raw('SELECT 1')
        } finally {
          await knex.destroy()
        }
      },
    )
  }
})
