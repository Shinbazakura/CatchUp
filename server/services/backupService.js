import AdmZip from 'adm-zip'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { getDB, nowIso } from '../config/db.js'
import { getConfig } from '../config/env.js'
import {
  ALLOWED_IMAGE_EXTS,
  deleteUploadIfUnused,
  extractFilename,
  getSafeUploadPath,
  toImageUrl,
} from './fileService.js'

const SUPPORTED_FORMAT_VERSION = 1
const MAX_UNCOMPRESSED_ZIP_BYTES = 150 * 1024 * 1024 // 150 MB zip-bomb guard

function safeJsonStringify(val) {
  if (val === null || val === undefined) return null
  if (typeof val === 'string') return val
  return JSON.stringify(val)
}

function safeJsonParse(val) {
  if (val === null || val === undefined) return null
  if (typeof val === 'object') return val
  try {
    return JSON.parse(val)
  } catch {
    return null
  }
}

export async function buildUserBackupPayload(user, db = getDB()) {
  const [wallets, recurringRules, transactions, reviewInbox, budgets, userSettings] =
    await Promise.all([
      db('wallets').where({ user_id: user.id }).orderBy('created_at', 'asc'),
      db('recurring_rules').where({ user_id: user.id }).orderBy('created_at', 'asc'),
      db('transactions').where({ user_id: user.id }).orderBy('date', 'asc'),
      db('review_inbox').where({ user_id: user.id }).orderBy('created_at', 'asc'),
      db('budgets').where({ user_id: user.id }).orderBy('category_key', 'asc'),
      db('user_settings').where({ user_id: user.id }).first(),
    ])

  const imageFilenames = new Set()
  for (const tx of transactions) {
    const fn = extractFilename(tx.image_url)
    if (fn) imageFilenames.add(fn)
  }
  for (const item of reviewInbox) {
    const fn = extractFilename(item.image_url)
    if (fn) imageFilenames.add(fn)
  }

  const existingImages = []
  for (const filename of imageFilenames) {
    const fullPath = getSafeUploadPath(filename)
    if (fullPath && fs.existsSync(fullPath)) {
      existingImages.push({ filename, fullPath })
    }
  }

  const payload = {
    format_version: SUPPORTED_FORMAT_VERSION,
    app: 'CatchUp',
    exported_at: nowIso(),
    user: {
      username: user.username,
    },
    data: {
      wallets: wallets.map((w) => ({
        id: w.id,
        label: w.label,
        initial_balance: Number(w.initial_balance || 0),
        created_at: w.created_at,
      })),
      recurring_rules: recurringRules.map((r) => ({
        id: r.id,
        wallet_id: r.wallet_id,
        to_wallet_id: r.to_wallet_id ?? null,
        type: r.type,
        amount: Number(r.amount || 0),
        transfer_fee: Number(r.transfer_fee || 0),
        category: r.category,
        note: r.note ?? null,
        cadence: r.cadence,
        anchor_day: Number(r.anchor_day || 1),
        next_run_date: r.next_run_date,
        end_date: r.end_date ?? null,
        execution_mode: r.execution_mode,
        is_active: Boolean(r.is_active),
        last_run_at: r.last_run_at ?? null,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
      transactions: transactions.map((t) => ({
        id: t.id,
        wallet_id: t.wallet_id,
        to_wallet_id: t.to_wallet_id ?? null,
        type: t.type,
        amount: Number(t.amount || 0),
        transfer_fee: Number(t.transfer_fee || 0),
        category: t.category,
        note: t.note ?? null,
        image_url: t.image_url ?? null,
        date: t.date,
        is_adjustment: Boolean(t.is_adjustment),
        recurring_rule_id: t.recurring_rule_id ?? null,
        created_at: t.created_at,
        updated_at: t.updated_at,
      })),
      review_inbox: reviewInbox.map((i) => ({
        id: i.id,
        source: i.source,
        image_url: i.image_url ?? null,
        llm_result: safeJsonParse(i.llm_result),
        draft_payload: safeJsonParse(i.draft_payload),
        source_metadata: safeJsonParse(i.source_metadata),
        recurring_rule_id: i.recurring_rule_id ?? null,
        status: i.status,
        confirmed_transaction_id: i.confirmed_transaction_id ?? null,
        created_at: i.created_at,
      })),
      budgets: budgets.map((b) => ({
        id: b.id,
        category: b.category ?? null,
        monthly_limit: Number(b.monthly_limit || 0),
        created_at: b.created_at,
        updated_at: b.updated_at,
      })),
      user_settings: userSettings
        ? {
            last_nudge_sent_at: userSettings.last_nudge_sent_at ?? null,
            updated_at: userSettings.updated_at,
          }
        : null,
    },
  }

  return { payload, existingImages }
}

function validateBackupStructure(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Backup file must contain a valid JSON object')
  }
  if (payload.format_version !== SUPPORTED_FORMAT_VERSION) {
    throw new Error(
      `Unsupported backup format_version "${payload.format_version}". Expected ${SUPPORTED_FORMAT_VERSION}.`,
    )
  }
  const d = payload.data
  if (!d || typeof d !== 'object') {
    throw new Error('Backup file is missing the "data" section')
  }

  for (const key of ['wallets', 'recurring_rules', 'transactions', 'review_inbox', 'budgets']) {
    if (!Array.isArray(d[key])) {
      throw new Error(`Backup "data.${key}" must be an array`)
    }
  }

  return payload
}

export function parseBackupBuffer(buffer, originalFilename = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Backup file is empty')
  }

  const isZip =
    (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) ||
    String(originalFilename).toLowerCase().endsWith('.zip')

  if (!isZip) {
    let parsed
    try {
      parsed = JSON.parse(buffer.toString('utf8'))
    } catch {
      throw new Error('Invalid JSON backup file')
    }
    return {
      format: 'json',
      payload: validateBackupStructure(parsed),
      images: new Map(),
    }
  }

  let zip
  try {
    zip = new AdmZip(buffer)
  } catch {
    throw new Error('Invalid or corrupted ZIP backup archive')
  }

  const entries = zip.getEntries()
  let totalUncompressed = 0
  let jsonBuffer = null
  const images = new Map()

  for (const entry of entries) {
    if (entry.isDirectory) continue

    const rawName = entry.entryName.replace(/\\/g, '/')
    if (
      rawName.startsWith('/') ||
      rawName.includes('..') ||
      rawName.includes('\0') ||
      /^[a-zA-Z]:/.test(rawName)
    ) {
      throw new Error(`Unsafe file path in ZIP archive: "${entry.entryName}"`)
    }

    const uncompressedSize = Number(entry.header?.size || 0)
    totalUncompressed += uncompressedSize
    if (totalUncompressed > MAX_UNCOMPRESSED_ZIP_BYTES) {
      throw new Error('ZIP archive exceeds maximum allowed uncompressed size (150 MB)')
    }

    if (rawName === 'backup.json') {
      jsonBuffer = entry.getData()
      continue
    }

    if (rawName.startsWith('uploads/')) {
      const rest = rawName.slice('uploads/'.length)
      if (!rest || rest.includes('/')) {
        throw new Error(`Invalid nested path inside uploads/: "${rawName}"`)
      }
      const ext = path.extname(rest).toLowerCase()
      if (!ALLOWED_IMAGE_EXTS.has(ext)) {
        throw new Error(`Disallowed file type in uploads/: "${rest}"`)
      }
      const imgData = entry.getData()
      if (imgData.length > 10 * 1024 * 1024) {
        throw new Error(`Image "${rest}" in ZIP exceeds the 10 MB limit`)
      }
      images.set(rest, imgData)
      continue
    }

    throw new Error(`Unexpected entry in ZIP backup archive: "${rawName}"`)
  }

  if (!jsonBuffer) {
    throw new Error('ZIP backup archive is missing backup.json')
  }

  let parsed
  try {
    parsed = JSON.parse(jsonBuffer.toString('utf8'))
  } catch {
    throw new Error('backup.json inside ZIP archive is not valid JSON')
  }

  return {
    format: 'zip',
    payload: validateBackupStructure(parsed),
    images,
  }
}

export async function previewUserRestore(userId, parsedBackup, db = getDB()) {
  const { payload, images, format } = parsedBackup
  const d = payload.data

  const [existingWallets, existingTxs, existingRules, existingInbox, existingBudgets] =
    await Promise.all([
      db('wallets').select('id').where({ user_id: userId }),
      db('transactions').select('id').where({ user_id: userId }),
      db('recurring_rules').select('id').where({ user_id: userId }),
      db('review_inbox').select('id').where({ user_id: userId }),
      db('budgets').select('id', 'category_key').where({ user_id: userId }),
    ])

  const wSet = new Set(existingWallets.map((r) => r.id))
  const tSet = new Set(existingTxs.map((r) => r.id))
  const rSet = new Set(existingRules.map((r) => r.id))
  const iSet = new Set(existingInbox.map((r) => r.id))
  const bSet = new Set(existingBudgets.map((r) => r.id))
  const bKeySet = new Set(existingBudgets.map((r) => r.category_key))

  const conflicts = {
    wallets: d.wallets.filter((x) => wSet.has(x.id)).length,
    transactions: d.transactions.filter((x) => tSet.has(x.id)).length,
    recurring_rules: d.recurring_rules.filter((x) => rSet.has(x.id)).length,
    review_inbox: d.review_inbox.filter((x) => iSet.has(x.id)).length,
    budgets: d.budgets.filter((x) => {
      const ck = x.category ? String(x.category).trim().toLowerCase() : '__overall__'
      return bSet.has(x.id) || bKeySet.has(ck)
    }).length,
  }

  return {
    format,
    format_version: payload.format_version,
    exported_at: payload.exported_at || null,
    counts: {
      wallets: d.wallets.length,
      recurring_rules: d.recurring_rules.length,
      transactions: d.transactions.length,
      review_inbox: d.review_inbox.length,
      budgets: d.budgets.length,
      images: images.size,
    },
    existing_conflicts: conflicts,
  }
}

export async function executeUserRestore(userId, parsedBackup, mode = 'replace', db = getDB()) {
  if (mode !== 'replace' && mode !== 'merge') {
    throw new Error('Restore mode must be "replace" or "merge"')
  }

  const { payload, images } = parsedBackup
  const d = payload.data
  const now = nowIso()

  // Collect old user image URLs so replace mode can clean orphaned files afterward
  const oldImageUrls = new Set()
  if (mode === 'replace') {
    const [oldTxImgs, oldInboxImgs] = await Promise.all([
      db('transactions').select('image_url').where({ user_id: userId }).whereNotNull('image_url'),
      db('review_inbox').select('image_url').where({ user_id: userId }).whereNotNull('image_url'),
    ])
    for (const r of oldTxImgs) oldImageUrls.add(r.image_url)
    for (const r of oldInboxImgs) oldImageUrls.add(r.image_url)
  }

  const writtenImageNames = new Map() // original filename -> restored filename

  await db.transaction(async (trx) => {
    if (mode === 'replace') {
      await trx('review_inbox').where({ user_id: userId }).del()
      await trx('transactions').where({ user_id: userId }).del()
      await trx('recurring_rules').where({ user_id: userId }).del()
      await trx('budgets').where({ user_id: userId }).del()
      await trx('wallets').where({ user_id: userId }).del()
      await trx('user_settings').where({ user_id: userId }).del()
    }

    // Helper: check if a UUID is already claimed by ANOTHER user (multi-user safety)
    const resolveId = async (table, rawId, idMap) => {
      const candidate = typeof rawId === 'string' && rawId.trim() ? rawId.trim() : crypto.randomUUID()
      const existing = await trx(table).select('id', 'user_id').where({ id: candidate }).first()
      if (existing && existing.user_id !== userId) {
        const fresh = crypto.randomUUID()
        idMap.set(candidate, fresh)
        return { id: fresh, existsForUser: false }
      }
      idMap.set(candidate, candidate)
      return { id: candidate, existsForUser: Boolean(existing) }
    }

    const walletIdMap = new Map()
    const ruleIdMap = new Map()
    const txIdMap = new Map()
    const inboxIdMap = new Map()

    // 1. Wallets
    for (const w of d.wallets) {
      const { id, existsForUser } = await resolveId('wallets', w.id, walletIdMap)
      const row = {
        id,
        user_id: userId,
        label: String(w.label || 'Wallet').trim().slice(0, 60),
        initial_balance: Number(w.initial_balance || 0),
        created_at: w.created_at || now,
      }
      if (existsForUser) {
        await trx('wallets').where({ id, user_id: userId }).update({
          label: row.label,
          initial_balance: row.initial_balance,
        })
      } else {
        await trx('wallets').insert(row)
      }
    }

    // 2. Recurring Rules
    for (const r of d.recurring_rules) {
      const mappedWallet = walletIdMap.get(r.wallet_id) || r.wallet_id
      const mappedToWallet = r.to_wallet_id ? walletIdMap.get(r.to_wallet_id) || r.to_wallet_id : null
      const { id, existsForUser } = await resolveId('recurring_rules', r.id, ruleIdMap)
      const row = {
        id,
        user_id: userId,
        wallet_id: mappedWallet,
        to_wallet_id: r.type === 'transfer' ? mappedToWallet : null,
        type: r.type || 'expense',
        amount: Number(r.amount || 0),
        transfer_fee: r.type === 'transfer' ? Number(r.transfer_fee || 0) : 0,
        category: String(r.category || 'Other').slice(0, 60),
        note: r.note ?? null,
        cadence: r.cadence || 'monthly',
        anchor_day: Number(r.anchor_day || 1),
        next_run_date: r.next_run_date,
        end_date: r.end_date ?? null,
        execution_mode: r.execution_mode || 'queue_inbox',
        is_active: Boolean(r.is_active),
        last_run_at: r.last_run_at ?? null,
        created_at: r.created_at || now,
        updated_at: r.updated_at || now,
      }
      if (existsForUser) {
        await trx('recurring_rules').where({ id, user_id: userId }).update(row)
      } else {
        await trx('recurring_rules').insert(row)
      }
    }

    // Map image filenames safely (avoid overwriting another user's existing file if colliding)
    const mapImageUrl = (rawUrl) => {
      const fn = extractFilename(rawUrl)
      if (!fn) return null
      if (!images.has(fn)) {
        return rawUrl // Keep reference if JSON-only restore on same host
      }
      if (!writtenImageNames.has(fn)) {
        const ext = path.extname(fn).toLowerCase()
        const safeName = `${crypto.randomUUID()}${ext}`
        writtenImageNames.set(fn, safeName)
      }
      return toImageUrl(writtenImageNames.get(fn))
    }

    // 3. Transactions
    for (const t of d.transactions) {
      const mappedWallet = walletIdMap.get(t.wallet_id) || t.wallet_id
      const mappedToWallet = t.to_wallet_id ? walletIdMap.get(t.to_wallet_id) || t.to_wallet_id : null
      const mappedRule = t.recurring_rule_id
        ? ruleIdMap.get(t.recurring_rule_id) || t.recurring_rule_id
        : null
      const { id, existsForUser } = await resolveId('transactions', t.id, txIdMap)

      const row = {
        id,
        user_id: userId,
        wallet_id: mappedWallet,
        to_wallet_id: t.type === 'transfer' ? mappedToWallet : null,
        type: t.type || 'expense',
        amount: Number(t.amount || 0),
        transfer_fee: t.type === 'transfer' ? Number(t.transfer_fee || 0) : 0,
        category: String(t.category || 'Other').slice(0, 60),
        note: t.note ?? null,
        image_url: t.image_url ? mapImageUrl(t.image_url) : null,
        date: t.date,
        is_adjustment: Boolean(t.is_adjustment),
        recurring_rule_id: mappedRule,
        created_at: t.created_at || now,
        updated_at: t.updated_at || now,
      }
      if (existsForUser) {
        await trx('transactions').where({ id, user_id: userId }).update(row)
      } else {
        await trx('transactions').insert(row)
      }
    }

    // 4. Review Inbox
    for (const item of d.review_inbox) {
      const mappedRule = item.recurring_rule_id
        ? ruleIdMap.get(item.recurring_rule_id) || item.recurring_rule_id
        : null
      const mappedTx = item.confirmed_transaction_id
        ? txIdMap.get(item.confirmed_transaction_id) || item.confirmed_transaction_id
        : null
      const { id, existsForUser } = await resolveId('review_inbox', item.id, inboxIdMap)

      const row = {
        id,
        user_id: userId,
        source: item.source || 'photo',
        image_url: item.image_url ? mapImageUrl(item.image_url) : null,
        llm_result: safeJsonStringify(item.llm_result),
        draft_payload: safeJsonStringify(item.draft_payload),
        source_metadata: safeJsonStringify(item.source_metadata),
        recurring_rule_id: mappedRule,
        status: item.status || 'pending',
        confirmed_transaction_id: mappedTx,
        processing_locked_at: null,
        locked_by: null,
        created_at: item.created_at || now,
      }
      if (existsForUser) {
        await trx('review_inbox').where({ id, user_id: userId }).update(row)
      } else {
        await trx('review_inbox').insert(row)
      }
    }

    // 5. Budgets
    for (const b of d.budgets) {
      const cleanCat =
        b.category === null || b.category === undefined || String(b.category).trim() === ''
          ? null
          : String(b.category).trim().slice(0, 60)
      const categoryKey = cleanCat ? cleanCat.toLowerCase() : '__overall__'

      const existingByKey = await trx('budgets')
        .select('id')
        .where({ user_id: userId, category_key: categoryKey })
        .first()

      if (existingByKey) {
        await trx('budgets').where({ id: existingByKey.id, user_id: userId }).update({
          category: cleanCat,
          monthly_limit: Number(b.monthly_limit || 0),
          updated_at: now,
        })
      } else {
        const budgetIdMap = new Map()
        const { id } = await resolveId('budgets', b.id, budgetIdMap)
        await trx('budgets').insert({
          id,
          user_id: userId,
          category: cleanCat,
          category_key: categoryKey,
          monthly_limit: Number(b.monthly_limit || 0),
          created_at: b.created_at || now,
          updated_at: b.updated_at || now,
        })
      }
    }

    // 6. User Settings
    if (d.user_settings) {
      const existingSettings = await trx('user_settings').where({ user_id: userId }).first()
      if (existingSettings) {
        await trx('user_settings').where({ user_id: userId }).update({
          last_nudge_sent_at: d.user_settings.last_nudge_sent_at ?? null,
          updated_at: now,
        })
      } else {
        await trx('user_settings').insert({
          user_id: userId,
          last_nudge_sent_at: d.user_settings.last_nudge_sent_at ?? null,
          updated_at: d.user_settings.updated_at || now,
        })
      }
    }
  })

  // Write restored receipt images to disk after DB commit succeeds
  if (writtenImageNames.size > 0) {
    const { uploadsDir } = getConfig()
    fs.mkdirSync(uploadsDir, { recursive: true })
    for (const [origName, newName] of writtenImageNames.entries()) {
      const imgBuf = images.get(origName)
      const destPath = getSafeUploadPath(newName)
      if (imgBuf && destPath) {
        fs.writeFileSync(destPath, imgBuf)
      }
    }
  }

  // Clean up orphaned images after replace
  for (const oldUrl of oldImageUrls) {
    await deleteUploadIfUnused(oldUrl)
  }

  return {
    mode,
    restored: {
      wallets: d.wallets.length,
      recurring_rules: d.recurring_rules.length,
      transactions: d.transactions.length,
      review_inbox: d.review_inbox.length,
      budgets: d.budgets.length,
      images: writtenImageNames.size,
    },
  }
}
